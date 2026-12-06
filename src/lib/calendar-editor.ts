import { Temporal } from '@js-temporal/polyfill'
import { addDays, localInstant, localParts } from './calendar'
import type { CalendarEvent } from './model'

// Native time inputs accept at most millisecond precision. Keep finer stored
// precision when the displayed date and time have not changed.
function inputTime(time: string) { return time.replace(/(\.\d{3})\d+$/, '$1') }

export function eventFields(event: CalendarEvent, displayZone: string) {
  const start = localParts(event.starts_at, displayZone)
  const end = localParts(event.ends_at, displayZone)
  return { event, displayZone, startDate: event.all_day ? event.start_date! : start.date,
    endDate: event.all_day ? addDays(event.end_date!, -1) : end.date, startTime: inputTime(start.time), endTime: inputTime(end.time) }
}
type Fields = ReturnType<typeof eventFields>
export function eventRecord(input: Fields, checkRepeat = true): CalendarEvent {
  const { event, startDate, endDate, startTime, endTime } = input
  const conversionZone = event.all_day ? event.timezone : input.displayZone
  const savedStart = localParts(event.starts_at, input.displayZone)
  const savedEnd = localParts(event.ends_at, input.displayZone)
  const starts_at = !event.all_day && startDate === savedStart.date && startTime === inputTime(savedStart.time)
    ? event.starts_at : localInstant(startDate, event.all_day ? '00:00' : startTime, conversionZone, !event.all_day)
  const ends_at = !event.all_day && endDate === savedEnd.date && endTime === inputTime(savedEnd.time)
    ? event.ends_at : localInstant(event.all_day ? addDays(endDate, 1) : endDate, event.all_day ? '00:00' : endTime, conversionZone, !event.all_day)
  if (!event.title.trim()) throw new Error('Enter an event title.')
  if (Temporal.Instant.compare(ends_at, starts_at) <= 0) throw new Error('The end must be after the start.')
  if (checkRepeat && event.recurrence_until && event.recurrence_until < startDate) throw new Error('The repeat end must be on or after the first date.')
  return { ...event, title: event.title.trim(), category: event.category.trim(), starts_at, ends_at,
    start_date: event.all_day ? startDate : null, end_date: event.all_day ? addDays(endDate, 1) : null }
}
