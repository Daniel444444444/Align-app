import type { Task } from './model'

export interface CheckIn { log_date: string; mood: number; stress: number | null; energy: number | null; notes: string; version: number; timezone: string }
export interface JournalEntry { id: string; log_date: string; title: string; content: string; mood_tag: number | null; version: number }
export interface WellnessSettings { show_today: boolean; share_checkins: boolean; version: number }
export interface WellnessData { checkins: CheckIn[]; settings: WellnessSettings; today: string; revision: number }
export interface JournalPage { entries: JournalEntry[]; has_more: boolean }
export function journalPayload(e: JournalEntry): JournalEntry { return { id: e.id, log_date: e.log_date, title: e.title, content: e.content, mood_tag: e.mood_tag, version: e.version } }
export interface WellnessAIReport { id: string; message_id: string; question: string; reply: string; evidence: { log_date: string; mood: number; stress: number | null; energy: number | null }[]; mode: 'live' | 'demo'; created_at: string }
export interface WellnessAIRequest { operation: 'wellness'; conversation_id: string; request_id: string; question: string; use_ai: boolean; settings_version: number }
export interface WellnessActions {
  refresh(): Promise<void>
  checkin(action: 'save' | 'delete', entry: CheckIn): Promise<void>
  preferences(settings: WellnessSettings): Promise<void>
  journals(query: string, before?: { date: string; id: string }): Promise<JournalPage>
  journal(action: 'save' | 'delete', entry: JournalEntry): Promise<void>
  reports(): Promise<WellnessAIReport[]>
  support(request: WellnessAIRequest, signal: AbortSignal): Promise<WellnessAIReport>
}
export const emptyWellness = (today: string): WellnessData => ({ checkins: [], settings: { show_today: false, share_checkins: false, version: 0 }, today, revision: 0 })
export const wellnessScale = ['Very low', 'Low', 'Okay', 'Good', 'Very good']
export const gratitudePrompts = ['What is one small thing you appreciated today?', 'Who or what helped you feel supported?', 'What felt comforting, even briefly?']
export function mergeWellnessSettings(draft: WellnessSettings, previous: WellnessSettings, next: WellnessSettings) {
  if (next.version < previous.version) return draft
  return { ...next, show_today: draft.show_today !== previous.show_today ? draft.show_today : next.show_today, share_checkins: draft.share_checkins !== previous.share_checkins ? draft.share_checkins : next.share_checkins }
}
export function validateCheckIn(e: CheckIn, today: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.log_date) || new Date(e.log_date + 'T12:00:00Z').toISOString().slice(0, 10) !== e.log_date || e.log_date < '1900-01-01' || e.log_date > today && e.version === 0 || !Number.isInteger(e.mood) || e.mood < 1 || e.mood > 5 || [e.stress, e.energy].some(v => v !== null && (!Number.isInteger(v) || v < 1 || v > 5)) || typeof e.notes !== 'string' || e.notes.length > 2000 || !Number.isInteger(e.version) || e.version < 0) throw Error('Choose a recorded date, a mood from 1–5, and optional stress/energy from 1–5.')
  return e
}
export function validateJournal(e: JournalEntry, today: string) {
  if (!e.id || !/^\d{4}-\d{2}-\d{2}$/.test(e.log_date) || new Date(e.log_date + 'T12:00:00Z').toISOString().slice(0, 10) !== e.log_date || e.log_date < '1900-01-01' || e.log_date > today && e.version === 0 || !e.title.trim() || e.title.length > 160 || !e.content.trim() || e.content.length > 20000 || e.mood_tag !== null && (!Number.isInteger(e.mood_tag) || e.mood_tag < 1 || e.mood_tag > 5) || !Number.isInteger(e.version) || e.version < 0) throw Error('Add a title, journal text and a recorded date. Mood tags are optional (1–5).')
  return e
}
export interface CalmSession { kind: 'breathing' | 'relaxation'; duration: number; inhale: number; exhale: number; started_at: number; paused_at: number | null; paused_ms: number; status: 'running' | 'paused' | 'stopped' }
export function calmProgress(session: CalmSession, now: number) {
  const elapsed = Math.max(0, Math.min(session.duration * 1000, (session.paused_at ?? now) - session.started_at - session.paused_ms)), phase = elapsed / 1000 % (session.inhale + session.exhale)
  return { elapsed, remaining: Math.max(0, Math.ceil(session.duration - elapsed / 1000)), complete: elapsed >= session.duration * 1000, phase: phase < session.inhale ? 'Inhale' : 'Exhale', fraction: phase < session.inhale ? phase / session.inhale : 1 - (phase - session.inhale) / session.exhale }
}
export function changeCalm(s: CalmSession, action: 'pause' | 'resume' | 'stop', now: number): CalmSession {
  if (action === 'stop') return { ...s, status: 'stopped', paused_at: s.paused_at ?? now }
  if (action === 'pause' && s.status === 'running') return { ...s, status: 'paused', paused_at: now }
  if (action === 'resume' && s.status === 'paused' && s.paused_at !== null) return { ...s, status: 'running', paused_at: null, paused_ms: s.paused_ms + Math.max(0, now - s.paused_at) }
  return s
}
export function overwhelmPlan(tasks: Task[], today: string, capacity: number) {
  if (![15, 30, 60, 90].includes(capacity)) throw Error('Choose today’s available capacity.')
  const open = tasks.filter(t => !t.completed_at && !t.archived_at), priority = { High: 0, Medium: 1, Low: 2 }
  const ranked = [...open].sort((a, b) => Number(!(a.due_date && a.due_date <= today)) - Number(!(b.due_date && b.due_date <= today)) || priority[a.priority] - priority[b.priority] || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || a.id.localeCompare(b.id))
  let remaining = capacity
  const count = capacity <= 15 ? 1 : capacity <= 30 ? 2 : 3
  const next = ranked.slice(0, count).map(task => { const estimate = task.estimated_minutes ?? 15, minutes = Math.min(estimate, Math.floor(capacity / count), remaining); remaining -= minutes; return { task, minutes, partial: minutes < estimate, assumed: task.estimated_minutes === null, reason: task.due_date && task.due_date <= today ? 'A saved deadline is today or earlier.' : task.priority === 'High' ? 'You marked this high priority.' : 'A small next action from your saved responsibilities.' } })
  const postpone = open.filter(t => t.priority !== 'High' && (!t.due_date || t.due_date > today)).filter(t => !next.some(n => n.task.id === t.id)).slice(0, 3)
  return { next, postpone }
}
