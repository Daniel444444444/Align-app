import { Temporal } from '@js-temporal/polyfill'
import type { CalendarEvent } from './model'

export interface CalendarOccurrence extends CalendarEvent {
  key: string
  root_id: string
  original_date: string
}
export interface CalendarMutation {
  action: 'save' | 'delete'
  event: CalendarEvent
  scope: 'series' | 'occurrence'
  originalDate: string | null
  allowConflicts: boolean
}
export type CalendarView = 'Day' | 'Week' | 'Month' | 'Agenda'

export function addDays(date: string, days: number) {
  return Temporal.PlainDate.from(date).add({ days }).toString()
}
export function addMonths(date: string, months: number) {
  return Temporal.PlainDate.from(date).add({ months }).toString()
}
export function localParts(instant: string, timezone: string) {
  const value = Temporal.Instant.from(instant).toZonedDateTimeISO(timezone)
  const clock = value.toPlainTime()
  const precise = clock.second || clock.millisecond || clock.microsecond || clock.nanosecond
  return { date: value.toPlainDate().toString(), time: precise ? clock.toString() : clock.toString().slice(0, 5) }
}
export function localInstant(date: string, time: string, timezone: string, rejectGap = false) {
  const plain = Temporal.PlainDateTime.from(date + 'T' + time)
  const zoned = plain.toZonedDateTime(timezone, { disambiguation: 'later' })
  if (rejectGap && !zoned.toPlainDateTime().equals(plain)) {
    throw new Error('That local time is skipped by a daylight-saving change. Choose another time.')
  }
  return zoned.toInstant().toString()
}
export function normalizeEvent(event: Partial<CalendarEvent> & Pick<CalendarEvent, 'id' | 'title' | 'category' | 'starts_at' | 'ends_at'>, timezone = 'UTC'): CalendarEvent {
  return { timezone, location: '', notes: '', all_day: false, start_date: null, end_date: null,
    recurrence_rule: null, recurrence_until: null, reminder_minutes: [], task_id: null, series_id: null,
    occurrence_date: null, cancelled: false, version: 1, source: 'internal', external_id: null, ...event }
}
export function calendarRange(date: string, view: CalendarView) {
  const focus = Temporal.PlainDate.from(date)
  if (view === 'Month') {
    const first = focus.with({ day: 1 })
    const from = first.subtract({ days: first.dayOfWeek - 1 })
    const end = first.add({ months: 1 })
    const days = Math.ceil(from.until(end).days / 7) * 7
    return { from: from.toString(), to: from.add({ days }).toString() }
  }
  if (view === 'Week') {
    const first = focus.subtract({ days: focus.dayOfWeek - 1 })
    return { from: first.toString(), to: first.add({ days: 7 }).toString() }
  }
  return { from: date, to: addDays(date, view === 'Day' ? 1 : 7) }
}
export function dateSpan(from: string, to: string) {
  const result: string[] = []
  for (let date = from; date < to; date = addDays(date, 1)) result.push(date)
  return result
}
export function overlaps(a: Pick<CalendarEvent, 'starts_at' | 'ends_at'>, b: Pick<CalendarEvent, 'starts_at' | 'ends_at'>) {
  return Temporal.Instant.compare(a.starts_at, b.ends_at) < 0 && Temporal.Instant.compare(a.ends_at, b.starts_at) > 0
}
export function expandEvents(records: CalendarEvent[], from: string, to: string, timezone: string): CalendarOccurrence[] {
  const windowStart = localInstant(from, '00:00', timezone)
  const windowEnd = localInstant(to, '00:00', timezone)
  const result: CalendarOccurrence[] = []
  const exceptions = new Set(records.filter((event) => event.series_id).map((event) => event.series_id + '@' + event.occurrence_date))
  function include(event: CalendarEvent, root: string, original: string) {
    const visible = event.all_day
      ? Boolean(event.start_date && event.end_date && event.start_date < to && event.end_date > from)
      : overlaps(event, { starts_at: windowStart, ends_at: windowEnd })
    if (visible && !event.cancelled) result.push({ ...event,
      starts_at: event.all_day ? localInstant(event.start_date!, '00:00', timezone) : event.starts_at,
      ends_at: event.all_day ? localInstant(event.end_date!, '00:00', timezone) : event.ends_at,
      root_id: root, original_date: original, key: root + '@' + original })
  }
  for (const event of records) {
    const start = localParts(event.starts_at, event.timezone)
    const end = localParts(event.ends_at, event.timezone)
    const anchor = event.all_day ? event.start_date! : start.date
    if (event.series_id) {
      include(event, event.series_id, event.occurrence_date!)
      continue
    }
    if (!event.recurrence_rule) {
      include(event, event.id, anchor)
      continue
    }
    const durationDays = Temporal.PlainDate.from(anchor).until(Temporal.PlainDate.from(event.all_day ? event.end_date! : end.date)).days
    const scanStart = event.all_day ? addDays(from, -durationDays)
      : addDays(localParts(windowStart, event.timezone).date, -durationDays - 2)
    const scanEnd = event.all_day ? to : addDays(localParts(windowEnd, event.timezone).date, 2)
    for (const date of dateSpan(scanStart > anchor ? scanStart : anchor, scanEnd)) {
      if (event.recurrence_until && date > event.recurrence_until) break
      const candidate = Temporal.PlainDate.from(date)
      const offset = Temporal.PlainDate.from(anchor).until(candidate).days
      if (event.recurrence_rule === 'weekly' && offset % 7 !== 0) continue
      if (event.recurrence_rule === 'monthly' && candidate.day !== Math.min(Temporal.PlainDate.from(anchor).day, candidate.daysInMonth)) continue
      if (exceptions.has(event.id + '@' + date)) continue
      const endsOn = addDays(date, durationDays)
      const originalInstant = date === anchor && !event.all_day
      const starts_at = originalInstant ? event.starts_at : localInstant(date, event.all_day ? '00:00' : start.time, event.timezone)
      let ends_at = originalInstant ? event.ends_at : localInstant(endsOn, event.all_day ? '00:00' : end.time, event.timezone)
      if (Temporal.Instant.compare(ends_at, starts_at) <= 0) {
        const duration = Temporal.PlainDateTime.from(end.date + 'T' + end.time).toZonedDateTime('UTC').epochNanoseconds
          - Temporal.PlainDateTime.from(start.date + 'T' + start.time).toZonedDateTime('UTC').epochNanoseconds
        ends_at = Temporal.Instant.fromEpochNanoseconds(Temporal.Instant.from(starts_at).epochNanoseconds + duration).toString()
      }
      include({ ...event, starts_at, ends_at, start_date: event.all_day ? date : null, end_date: event.all_day ? endsOn : null }, event.id, date)
    }
  }
  return result.sort((a, b) => Temporal.Instant.compare(a.starts_at, b.starts_at) || a.title.localeCompare(b.title))
}
export function eventsOnDay(events: CalendarOccurrence[], date: string, timezone: string) {
  return events.filter((event) => event.all_day
    ? event.start_date! <= date && event.end_date! > date
    : overlaps(event, { starts_at: localInstant(date, '00:00', timezone), ends_at: localInstant(addDays(date, 1), '00:00', timezone) }))
}
export function eventColor(category: string) {
  let hash = 0
  for (const character of category || 'Uncategorized') hash = (hash * 31 + character.charCodeAt(0)) | 0
  return ['violet', 'mint', 'peach', 'blue', 'rose', 'cyan'][Math.abs(hash) % 6]
}
export function moveOccurrence(occurrence: CalendarOccurrence, date: string, time: string, timezone: string): CalendarEvent {
  const duration = Temporal.Instant.from(occurrence.ends_at).epochNanoseconds - Temporal.Instant.from(occurrence.starts_at).epochNanoseconds
  if (occurrence.all_day) {
    const days = Temporal.PlainDate.from(occurrence.start_date!).until(Temporal.PlainDate.from(occurrence.end_date!)).days
    return { ...occurrence, start_date: date, end_date: addDays(date, days),
      starts_at: localInstant(date, '00:00', occurrence.timezone),
      ends_at: localInstant(addDays(date, days), '00:00', occurrence.timezone) }
  }
  const starts_at = localInstant(date, time, timezone, true)
  return { ...occurrence, starts_at, ends_at: Temporal.Instant.fromEpochNanoseconds(Temporal.Instant.from(starts_at).epochNanoseconds + duration).toString() }
}

export function layoutDay(events: CalendarOccurrence[], date: string, timezone: string) {
  type Positioned = { event: CalendarOccurrence; top: number; bottom: number; lane: number; lanes: number }
  const result: Positioned[] = []
  let cluster: Positioned[] = []
  let laneEnds: number[] = []
  let clusterEnd = 0
  function finishCluster() {
    for (const item of cluster) result.push({ ...item, lanes: laneEnds.length })
    cluster = []; laneEnds = []; clusterEnd = 0
  }
  for (const event of eventsOnDay(events, date, timezone).filter((item) => !item.all_day)) {
    const start = Date.parse(event.starts_at)
    const end = Date.parse(event.ends_at)
    if (cluster.length && start >= clusterEnd) finishCluster()
    let lane = laneEnds.findIndex((value) => value <= start)
    if (lane < 0) lane = laneEnds.length
    laneEnds[lane] = end
    clusterEnd = Math.max(clusterEnd, end)
    const startLocal = localParts(event.starts_at, timezone)
    const endLocal = localParts(event.ends_at, timezone)
    const minutes = (time: string) => {
      const [hour, minute, second = 0] = time.split(':').map(Number)
      return hour * 60 + minute + second / 60
    }
    const top = startLocal.date < date ? 0 : minutes(startLocal.time)
    let bottom = endLocal.date > date ? 1440 : minutes(endLocal.time)
    if (bottom <= top) bottom = Math.min(1440, top + (end - start) / 60000)
    cluster.push({ event, top, bottom, lane, lanes: 1 })
  }
  finishCluster()
  return result
}
