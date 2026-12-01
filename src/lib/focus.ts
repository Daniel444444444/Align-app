import { Temporal } from '@js-temporal/polyfill'

export type FocusKind = 'focus' | 'short_break' | 'long_break'
export interface FocusSession {
  id: string; task_id: string | null; goal_id: string | null; task_title: string | null; goal_title: string | null
  kind: FocusKind; status: 'running' | 'paused' | 'completed' | 'cancelled'; planned_seconds: number; elapsed_seconds: number; elapsed_ms: number
  started_at: string; resumed_at: string | null; paused_at: string | null; expected_end_at: string | null; ended_at: string | null; completed_at: string | null
  timezone: string; version: number; segments: { start: string; end: string }[]
}
export interface ScreenDay { log_date: string; minutes: number; distracting_minutes: number; version: number }
export interface ScreenPlan { title: string; target_minutes: number | null; version: number }
export interface FocusData { sessions: FocusSession[]; screen_days: ScreenDay[]; screen_plan: ScreenPlan; server_now: string; received_at?: number }
export interface FocusMutation { action: 'start' | 'pause' | 'resume' | 'complete' | 'cancel'; id: string; version: number; kind?: FocusKind; planned_seconds?: number; task_id?: string | null; goal_id?: string | null }
export interface FocusActions { refresh(): Promise<void>; mutate(command: FocusMutation): Promise<void>; saveDay(day: ScreenDay): Promise<void>; savePlan(plan: ScreenPlan): Promise<void> }
export const emptyFocusData = (now = new Date().toISOString()): FocusData => ({ sessions: [], screen_days: [], screen_plan: { title: '', target_minutes: null, version: 0 }, server_now: now })
export const activeFocus = (data?: FocusData) => data?.sessions.find(s => s.status === 'running' || s.status === 'paused') ?? null
export function mergeFocusData(current: FocusData | undefined, next: FocusData): FocusData {
  if (!current) return next
  if (current.sessions.some(s => (next.sessions.find(n => n.id === s.id)?.version ?? -1) < s.version)
    || current.screen_days.some(d => (next.screen_days.find(n => n.log_date === d.log_date)?.version ?? -1) < d.version)
    || next.screen_plan.version < current.screen_plan.version) return current
  if (next.sessions.some(s => s.version > (current.sessions.find(c => c.id === s.id)?.version ?? -1))
    || next.screen_days.some(d => d.version > (current.screen_days.find(c => c.log_date === d.log_date)?.version ?? -1))
    || next.screen_plan.version > current.screen_plan.version) return next
  return Date.parse(next.server_now) >= Date.parse(current.server_now) ? next : current
}
export function elapsedFocusMs(s: FocusSession, now: number) {
  const additional = s.status === 'running' && s.resumed_at ? Math.max(0, now - Date.parse(s.resumed_at)) : 0
  return Math.min(s.planned_seconds * 1000, Math.max(0, s.elapsed_ms + additional))
}
export function remainingFocus(s: FocusSession, now: number) { return Math.max(0, Math.ceil((s.planned_seconds * 1000 - elapsedFocusMs(s, now)) / 1000)) }
export function timerText(seconds: number) { return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${Math.floor(seconds % 60).toString().padStart(2, '0')}` }
export function validateFocusCommand(c: FocusMutation) {
  if (!c || Object.keys(c).some(k => !['action', 'id', 'version', 'kind', 'planned_seconds', 'task_id', 'goal_id'].includes(k)) || !['start', 'pause', 'resume', 'complete', 'cancel'].includes(c.action) || typeof c.id !== 'string' || !c.id || !Number.isInteger(c.version) || c.version < 0) throw Error('Choose a valid focus action.')
  if (c.action === 'start' && (!['focus', 'short_break', 'long_break'].includes(c.kind!) || !Number.isInteger(c.planned_seconds) || c.planned_seconds! < 60 || c.planned_seconds! > 14400 || c.version !== 0)) throw Error('Choose a duration from 1 to 240 minutes.')
  return c
}
export function changeFocus(data: FocusData, command: FocusMutation, now: string, timezone: string, links: { tasks: { id: string; title: string }[]; goals: { id: string; title: string }[] }): FocusData {
  const c = validateFocusCommand(command), next = structuredClone(data), old = next.sessions.find(s => s.id === c.id)
  if (c.action === 'start') {
    if (old) { if (old.kind !== c.kind || old.planned_seconds !== c.planned_seconds || old.task_id !== (c.task_id ?? null) || old.goal_id !== (c.goal_id ?? null)) throw Error('This start request belongs to another session.'); return { ...next, server_now: now } }
    if (activeFocus(next)) throw Error('A session is already active. Resume or end it first.')
    const task = links.tasks.find(t => t.id === c.task_id), goal = links.goals.find(g => g.id === c.goal_id)
    if (c.task_id && !task || c.goal_id && !goal) throw Error('A linked task or goal is unavailable.')
    next.sessions.unshift({ id: c.id, task_id: task?.id ?? null, goal_id: goal?.id ?? null, task_title: task?.title ?? null, goal_title: goal?.title ?? null, kind: c.kind!, status: 'running', planned_seconds: c.planned_seconds!, elapsed_seconds: 0, elapsed_ms: 0, started_at: now, resumed_at: now, paused_at: null, expected_end_at: new Date(Date.parse(now) + c.planned_seconds! * 1000).toISOString(), ended_at: null, completed_at: null, timezone, version: 1, segments: [] })
  } else {
    if (!old) throw Error('This session is unavailable. Refresh focus.')
    const desired = { pause: 'paused', resume: 'running', complete: 'completed', cancel: 'cancelled' }[c.action]
    if (old.status === desired && (old.version === c.version + 1 || old.status === 'completed' || old.status === 'cancelled')) return { ...next, server_now: now }
    if (old.version !== c.version || !['running', 'paused'].includes(old.status)) throw Error('This session changed. Refresh focus and try again.')
    if (c.action === 'resume') {
      if (old.status !== 'paused' || old.elapsed_ms >= old.planned_seconds * 1000) throw Error('The timer has finished. Confirm completion or discard it.')
      old.status = 'running'; old.resumed_at = now; old.paused_at = null; old.expected_end_at = new Date(Date.parse(now) + old.planned_seconds * 1000 - old.elapsed_ms).toISOString()
    } else {
      if (old.status === 'running' && old.resumed_at) {
        const milliseconds = elapsedFocusMs(old, Date.parse(now)) - old.elapsed_ms
        if (milliseconds > 0) old.segments.push({ start: old.resumed_at, end: new Date(Date.parse(old.resumed_at) + milliseconds).toISOString() })
        old.elapsed_ms += milliseconds; old.elapsed_seconds = Math.floor(old.elapsed_ms / 1000)
      }
      if (c.action === 'pause') { old.status = 'paused'; old.paused_at = now }
      else { old.status = c.action === 'complete' ? 'completed' : 'cancelled'; old.ended_at = old.segments.at(-1)?.end ?? now; old.completed_at = c.action === 'complete' ? old.ended_at : null }
      old.resumed_at = null; old.expected_end_at = null
    }
    old.version++
  }
  next.server_now = now; return next
}
export function focusStatistics(sessions: FocusSession[], from: string, to: string, timezone: string) {
  const daily = new Map<string, number>(); let legacy = 0, completed = 0
  for (let date = from; date <= to; date = Temporal.PlainDate.from(date).add({ days: 1 }).toString()) daily.set(date, 0)
  for (const s of sessions) {
    if (s.status !== 'completed' || s.kind !== 'focus' || !s.completed_at) continue
    const completionDate = Temporal.Instant.from(s.completed_at).toZonedDateTimeISO(timezone).toPlainDate().toString()
    if (daily.has(completionDate)) completed++
    if (!s.segments.length) { if (daily.has(completionDate)) { daily.set(completionDate, daily.get(completionDate)! + s.elapsed_seconds * 1000); legacy++ }; continue }
    for (const segment of s.segments) {
      let cursor = Temporal.Instant.from(segment.start), end = Temporal.Instant.from(segment.end)
      while (Temporal.Instant.compare(cursor, end) < 0) {
        const local = cursor.toZonedDateTimeISO(timezone), date = local.toPlainDate().toString(), boundary = local.startOfDay().add({ days: 1 }).toInstant()
        const stop = Temporal.Instant.compare(boundary, end) < 0 ? boundary : end
        if (daily.has(date)) daily.set(date, daily.get(date)! + stop.epochMilliseconds - cursor.epochMilliseconds)
        cursor = stop
      }
    }
  }
  return { seconds: Math.floor([...daily.values()].reduce((n, ms) => n + ms, 0) / 1000), completed, legacy, daily: [...daily].map(([date, ms]) => ({ date, seconds: Math.floor(ms / 1000) })) }
}
