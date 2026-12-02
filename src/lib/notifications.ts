import { Temporal } from '@js-temporal/polyfill'
import type { Workspace } from './model'
import { dateKey } from './model'
import { expandEvents, addDays, localInstant } from './calendar'
import { habitDay, weekProgress } from './habits'
import { scheduled, stepsOnDate } from './routines'

export const notificationCategories = { tasks: 'Task deadlines', calendar: 'Calendar events', routines: 'Routine checklists', habits: 'Habit check-ins', milestones: 'Goal milestones', focus: 'Planned focus blocks', morning: 'Morning summaries', review: 'Weekly reviews' } as const
export type NotificationCategory = keyof typeof notificationCategories
export interface NotificationSettings {
 enabled: boolean; browser_enabled: boolean; quiet_enabled: boolean; quiet_start: number; quiet_end: number; deadline_time: number; routine_time: number; habit_time: number; morning_time: number; review_time: number; review_day: number; snooze_minutes: number
 categories: Record<NotificationCategory, boolean>; leads: Record<NotificationCategory, number>; version: number
}
export const defaultNotificationSettings = (): NotificationSettings => ({ enabled: false, browser_enabled: false, quiet_enabled: true, quiet_start: 1320, quiet_end: 420, deadline_time: 540, routine_time: 540, habit_time: 1140, morning_time: 480, review_time: 1080, review_day: 0, snooze_minutes: 15, categories: { tasks: true, calendar: true, routines: true, habits: true, milestones: true, focus: true, morning: false, review: false }, leads: { tasks: 0, calendar: 15, routines: 0, habits: 0, milestones: 1440, focus: 5, morning: 0, review: 0 }, version: 0 })
export interface NotificationTarget { kind: 'task' | 'event' | 'routine' | 'habit' | 'milestone' | 'today' | 'review'; id?: string; date: string; occurrence?: string; task_id?: string | null; goal_id?: string }
export interface NotificationCandidate { source_key: string; category: NotificationCategory; title: string; target: NotificationTarget; scheduled_at: string; expires_at: string; source_stamp: string }
export interface PlannerNotification extends NotificationCandidate { id: string; deliver_at: string; delivered_at: string | null; read_at: string | null; dismissed_at: string | null; cancelled_at: string | null; snoozed_until: string | null; delivery_cycle: number; version: number; created_at: string; cursor_at?: string }
export interface NotificationData { settings: NotificationSettings; rows: PlannerNotification[]; unread_count: number; has_more: boolean; revision: number; server_now: string }
export type NotificationAction = 'read' | 'unread' | 'dismiss' | 'snooze'
export interface NotificationCursor { created_at: string; id: string }
export interface BrowserReminder { id: string; delivery_cycle: number; target: NotificationTarget }
export const emptyNotifications = (): NotificationData => ({ settings: defaultNotificationSettings(), rows: [], unread_count: 0, has_more: false, revision: 0, server_now: new Date().toISOString() })
const categoryKeys = Object.keys(notificationCategories) as NotificationCategory[]
export function validateNotificationSettings(value: NotificationSettings) {
 const defaults = defaultNotificationSettings(), sameKeys = (a: object, b: object) => Object.keys(a).sort().join(',') === Object.keys(b).sort().join(',')
 if (!value || !sameKeys(value, defaults) || !Number.isInteger(value.version) || value.version < 0 || ['enabled', 'browser_enabled', 'quiet_enabled'].some(k => typeof value[k as keyof NotificationSettings] !== 'boolean') || !value.categories || !sameKeys(value.categories, defaults.categories) || !value.leads || !sameKeys(value.leads, defaults.leads)) throw Error('Check reminder preferences and categories.')
 for (const key of ['quiet_start', 'quiet_end', 'deadline_time', 'routine_time', 'habit_time', 'morning_time', 'review_time', 'review_day', 'snooze_minutes'] as const) if (!Number.isInteger(value[key]) || value[key] < 0 || value[key] > 1439) throw Error('Choose valid local times and snooze minutes.')
 if (value.review_day > 6 || value.snooze_minutes < 1 || value.quiet_enabled && value.quiet_start === value.quiet_end || categoryKeys.some(k => typeof value.categories[k] !== 'boolean' || !Number.isInteger(value.leads[k]) || value.leads[k] < 0 || value.leads[k] > 10080) || value.leads.morning !== 0 || value.leads.review !== 0) throw Error('Quiet hours need different start/end times. Lead times are 0–10,080 minutes; snooze is 1–1,439 minutes.')
 return value
}
export function mergeNotificationSettings(draft: NotificationSettings, previous: NotificationSettings, next: NotificationSettings): NotificationSettings {
 if (next.version < previous.version) return draft
 const result = structuredClone(next)
 for (const k of Object.keys(next) as (keyof NotificationSettings)[]) {
  if (k === 'version') continue
  if (k === 'categories' || k === 'leads') { for (const c of categoryKeys) if (draft[k][c] !== previous[k][c]) Object.assign(result[k], { [c]: draft[k][c] }) }
  else if (draft[k] !== previous[k]) Object.assign(result, { [k]: draft[k] })
 }
 return result
}
export const minuteText = (n: number) => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0')
export function afterQuietHours(at: string, timezone: string, settings: NotificationSettings) {
 const z = Temporal.Instant.from(at).toZonedDateTimeISO(timezone), minutes = z.hour * 60 + z.minute, a = settings.quiet_start, b = settings.quiet_end
 if (!settings.quiet_enabled || !(a < b ? minutes >= a && minutes < b : minutes >= a || minutes < b)) return at
 const date = z.toPlainDate().add({ days: a > b && minutes >= a ? 1 : 0 }).toString()
 return localInstant(date, minuteText(b), timezone)
}
export function notificationHref(target: NotificationTarget): string {
 const id = encodeURIComponent(target.id ?? ''), date = encodeURIComponent(target.date)
 switch (target.kind) {
  case 'task': return `#plan/tasks?view=all&task=${id}`
  case 'event': return `#plan/calendar?date=${date}&event=${id}&occurrence=${encodeURIComponent(target.occurrence ?? target.date)}`
  case 'routine': return `#goals/routines?routine=${id}&date=${date}`
  case 'habit': return `#goals/habits?habit=${id}&date=${date}`
  case 'milestone': return `#goals/detail?goal=${encodeURIComponent(target.goal_id ?? '')}`
  case 'review': return `#ai/review?week=${date}`
  case 'today': return `#today?date=${date}`
 }
}
export function notificationState(n: PlannerNotification) { return n.cancelled_at ? 'Inactive' : n.dismissed_at ? 'Dismissed' : !n.delivered_at ? n.snoozed_until ? 'Snoozed' : 'Scheduled' : n.read_at ? 'Read' : 'Unread' }

// The demo derives reminders from its canonical planner, never from independent sample reminders.
export function notificationCandidates(w: Workspace, s: NotificationSettings, now: Date): NotificationCandidate[] {
 validateNotificationSettings(s); if (!s.enabled) return []
 const today = dateKey(now, w.preferences.timezone), zone = w.preferences.timezone, result: NotificationCandidate[] = []
 if (w.tasks.filter(t => !t.completed_at && !t.archived_at).length > 2000 || w.events.length > 2000 || w.routineDefinitions.filter(r => !r.archived_at).length > 500 || w.habits.filter(h => !h.archived_at).length > 300 || w.goals.flatMap(g => g.milestones).filter(m => !m.completed_at).length > 1000) throw Error('Too many planner records for bounded reminders.')
 function add(category: NotificationCategory, prefix: string, title: string, target: NotificationTarget, anchor: string, expires_at: string, offsets = [s.leads[category]]) {
  if (!s.categories[category]) return
  for (const offset of new Set(offsets)) {
   const scheduled_at = new Date(Date.parse(anchor) - offset * 60000).toISOString()
   if (Date.parse(scheduled_at) > now.getTime() + 8 * 86400000 || Date.parse(expires_at) <= now.getTime()) continue
   const source_key = `${prefix}:${offset}`, source_stamp = JSON.stringify([category, target, scheduled_at, expires_at])
   result.push({ source_key, category, title: title.slice(0, 240), target, scheduled_at, expires_at, source_stamp })
  }
 }
 const dated = (date: string, minutes: number) => localInstant(date, minuteText(minutes), zone)
 for (const t of w.tasks) if (!t.completed_at && !t.archived_at && t.due_date && t.due_date >= addDays(today, -1) && t.due_date <= addDays(today, 15)) add('tasks', `task:${t.id}`, t.title, { kind: 'task', id: t.id, date: t.due_date }, dated(t.due_date, s.deadline_time), dated(addDays(t.due_date, 1), 0))
 const calendar = expandEvents(w.events, addDays(today, -1), addDays(today, 16), zone)
 for (const e of calendar) {
  if (e.task_id && !w.tasks.some(t => t.id === e.task_id && !t.completed_at && !t.archived_at)) continue
  const category = e.category === 'Focus' ? 'focus' : 'calendar'
  add(category, `event:${e.root_id}:${e.original_date}`, e.title, { kind: 'event', id: e.root_id, date: dateKey(new Date(e.starts_at), zone), occurrence: e.original_date, task_id: e.task_id }, e.starts_at, e.ends_at, e.reminder_minutes.length ? e.reminder_minutes : [s.leads[category]])
 }
 for (let date = addDays(today, -1); date <= addDays(today, 15); date = addDays(date, 1)) {
  for (const r of w.routineDefinitions) {
   const occurrence = w.routines.find(o => o.routine_id === r.id && o.occurrence_date === date), def = occurrence?.definition ?? r
   if (r.archived_at || !scheduled(def, date) || !stepsOnDate(def, date).length || occurrence?.completed_at || occurrence?.skipped_at) continue
   add('routines', `routine:${r.id}:${date}`, def.title, { kind: 'routine', id: r.id, date }, def.preferred_time ? localInstant(date, def.preferred_time, zone) : dated(date, s.routine_time), dated(addDays(date, 1), 0), def.reminder_minutes.length ? def.reminder_minutes : [s.leads.routines])
  }
  for (const h of w.habits) {
   const state = habitDay(h, date, w.habitLogs, w.habitRevisions)
   if (h.archived_at || !state.scheduled || state.complete || state.rule?.frequency === 'weekly' && weekProgress(h, date, w.habitLogs, w.habitRevisions, date).complete) continue
   add('habits', `habit:${h.id}:${date}`, state.rule!.title, { kind: 'habit', id: h.id, date }, dated(date, s.habit_time), dated(addDays(date, 1), 0))
  }
  add('morning', `morning:${date}`, `Morning plan · ${w.tasks.filter(t => t.due_date === date && !t.completed_at && !t.archived_at).length} tasks due · ${calendar.filter(e => Date.parse(e.starts_at) < Date.parse(dated(addDays(date, 1), 0)) && Date.parse(e.ends_at) > Date.parse(dated(date, 0)) && (!e.task_id || w.tasks.some(t => t.id === e.task_id && !t.completed_at && !t.archived_at))).length} events`, { kind: 'today', date }, dated(date, s.morning_time), dated(addDays(date, 1), 0), [0])
  if (Temporal.PlainDate.from(date).dayOfWeek % 7 === s.review_day && w.feedbackSettings?.proactive && w.feedbackSettings.weekly) add('review', `review:${date}`, 'Time to reflect on last week', { kind: 'review', date: Temporal.PlainDate.from(date).subtract({ days: Temporal.PlainDate.from(date).dayOfWeek - 1 + 7 }).toString() }, dated(date, s.review_time), dated(addDays(date, 1), 0), [0])
 }
 for (const g of w.goals) if (!g.completed_at && !g.archived_at && !g.paused_at) for (const m of g.milestones) if (!m.completed_at && m.target_date && m.target_date >= addDays(today, -1) && m.target_date <= addDays(today, 15)) add('milestones', `milestone:${m.id}`, m.title, { kind: 'milestone', id: m.id, goal_id: g.id, date: m.target_date }, dated(m.target_date, s.deadline_time), dated(addDays(m.target_date, 1), 0))
 if (result.length > 20000) throw Error('Too many reminders for a bounded refresh.')
 return result
}
export function reconcileNotifications(rows: PlannerNotification[], candidates: NotificationCandidate[], s: NotificationSettings, timezone: string, now: Date): PlannerNotification[] {
 const at = now.toISOString(), existing = new Map(rows.map(n => [n.source_key, n]))
 const eligibleTime = (c: NotificationCandidate) => Math.max(Date.parse(afterQuietHours(c.scheduled_at, timezone, s)), Date.parse(afterQuietHours(at, timezone, s)) > now.getTime() ? Date.parse(afterQuietHours(at, timezone, s)) : 0, existing.get(c.source_key)?.snoozed_until ? Date.parse(afterQuietHours(existing.get(c.source_key)!.snoozed_until!, timezone, s)) : 0)
 const selected = candidates.filter(c => (Date.parse(c.scheduled_at) >= now.getTime() - 86400000 || existing.get(c.source_key)?.snoozed_until) && (existing.get(c.source_key)?.delivered_at || eligibleTime(c) < Date.parse(c.expires_at))), keys = new Set(selected.map(c => c.source_key))
 const next = rows.map(n => !keys.has(n.source_key) && !n.cancelled_at ? { ...n, cancelled_at: at, version: n.version + 1 } : { ...n })
 for (const c of selected) {
  const index = next.findIndex(n => n.source_key === c.source_key), old = next[index], reset = !old || old.source_stamp !== c.source_stamp || Boolean(old.cancelled_at)
  const base = afterQuietHours(c.scheduled_at, timezone, s), quietNow = afterQuietHours(at, timezone, s), deliver = new Date(Math.max(Date.parse(base), Date.parse(quietNow) > now.getTime() ? Date.parse(quietNow) : 0)).toISOString()
  const n: PlannerNotification = reset ? { ...c, id: old?.id ?? crypto.randomUUID(), created_at: old?.created_at ?? at, deliver_at: deliver, delivered_at: null, read_at: null, dismissed_at: null, cancelled_at: null, snoozed_until: null, version: old ? old.version + 1 : 1, delivery_cycle: old ? old.delivery_cycle + 1 : 1 } : { ...old, ...c, deliver_at: old.delivered_at ? old.deliver_at : old.snoozed_until ? new Date(Math.max(Date.parse(afterQuietHours(old.snoozed_until, timezone, s)), Date.parse(deliver))).toISOString() : deliver }
  if (!n.cancelled_at && !n.dismissed_at && !n.delivered_at && Date.parse(n.deliver_at) <= now.getTime() && Date.parse(n.expires_at) > now.getTime()) { n.delivered_at = at; n.read_at = null; n.version++ }
  if (old && !reset && JSON.stringify({ ...n, version: 0 }) !== JSON.stringify({ ...old, version: 0 })) n.version = old.version + 1
  if (index < 0) next.push(n); else next[index] = n
 }
 return next
}
export function changeNotification(rows: PlannerNotification[], id: string, version: number, action: NotificationAction, s: NotificationSettings, timezone: string, now: Date) {
 const old = rows.find(n => n.id === id), at = now.toISOString()
 if (!old || old.version !== version) throw Error('This reminder changed or is unavailable. Refresh notifications.')
 if (!['read', 'unread', 'dismiss', 'snooze'].includes(action) || old.cancelled_at) throw Error('Choose an active reminder action.')
 if (action !== 'dismiss' && (!old.delivered_at || old.dismissed_at)) throw Error('This reminder has not been delivered or is dismissed.')
 const until = afterQuietHours(new Date(now.getTime() + s.snooze_minutes * 60000).toISOString(), timezone, s)
 if (action === 'snooze' && Date.parse(until) >= Date.parse(old.expires_at)) throw Error('This reminder expires before that snooze. Open the activity or dismiss it instead.')
 return rows.map(n => n.id !== id ? n : { ...n, read_at: action === 'read' ? at : action === 'unread' || action === 'snooze' ? null : n.read_at, dismissed_at: action === 'dismiss' ? at : n.dismissed_at, snoozed_until: action === 'snooze' ? until : n.snoozed_until, deliver_at: action === 'snooze' ? until : n.deliver_at, delivered_at: action === 'snooze' ? null : n.delivered_at, delivery_cycle: n.delivery_cycle + (action === 'snooze' ? 1 : 0), version: n.version + 1 })
}
