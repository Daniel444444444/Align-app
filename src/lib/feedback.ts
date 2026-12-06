import { runRequest } from './request'
import { accountAI, aiService, defaultContext } from './ai'
import { supabase, errorMessage } from './supabase'
import { dateKey, type Workspace } from './model'
import { buildAnalytics } from './analytics'
import { habitDay, habitDates, addHabitDays } from './habits'
import { weekStart, summarizeFeedback, defaultFeedbackSettings, rulesFeedback, validateFeedbackRequest, type FeedbackSettings, type FeedbackFacts, type FeedbackReport, type FeedbackRequest } from '../../supabase/functions/_shared/feedback'
export { weekStart, summarizeFeedback, defaultFeedbackSettings, reviewQuestions } from '../../supabase/functions/_shared/feedback'
export { mergeFeedbackPreferences } from './feedback-preferences'
export type { FeedbackSettings, FeedbackFacts, FeedbackReport, FeedbackRequest, FeedbackSummary } from '../../supabase/functions/_shared/feedback'
export interface FeedbackActions {
  preferences(): Promise<FeedbackSettings>
  save(settings: FeedbackSettings): Promise<FeedbackSettings>
  facts(week: string): Promise<FeedbackFacts>
  history(): Promise<FeedbackReport[]>
  generate(request: FeedbackRequest, signal: AbortSignal): Promise<FeedbackReport>
}
async function rpc<T>(name: string, args = {}): Promise<T> {
  if (!supabase) throw Error('Sign in to review your activity.')
  const { data, error } = await runRequest(()=>supabase!.rpc(name,args),undefined,20000)
  if (error) throw Error(errorMessage(error))
  return data as T
}
export const accountFeedback: FeedbackActions = {
  preferences: () => rpc('feedback_preferences'), save: settings => rpc('save_feedback_preferences', { p_settings: settings }),
  facts: week => rpc('feedback_context', { p_week: week }), history: () => rpc('feedback_report_records'),
  generate: async (request, signal) => {
    await accountAI.create(request.conversation_id)
    await accountAI.privacy(request.conversation_id, { ...defaultContext(), history: false })
    return (await (await aiService('POST', request, signal)).json()).report
  },
}
export function demoFeedbackFacts(w: Workspace, from: string, now = new Date()): FeedbackFacts {
  const today = dateKey(now, w.preferences.timezone), to = addHabitDays(from, 6) < today ? addHabitDays(from, 6) : today
  if (from !== weekStart(from) || from > today || from < addHabitDays(today, -91)) throw Error('Choose a current or past week within thirteen weeks.')
  const data = buildAnalytics(w, { from, to }, today)
  const deadlines: FeedbackFacts['deadlines'] = w.tasks.filter(t => !t.completed_at && !t.archived_at && t.due_date && t.due_date >= today && t.due_date <= addHabitDays(today, 7)).map(t => ({ id: t.id, title: t.title, date: t.due_date!, kind: 'task' }))
  for (const g of w.goals.filter(g => !g.completed_at && !g.archived_at && !g.paused_at)) {
    if (g.target_date && g.target_date >= today && g.target_date <= addHabitDays(today, 7)) deadlines.push({ id: g.id, title: g.title, date: g.target_date, kind: 'goal' })
    for (const m of g.milestones) if (!m.completed_at && m.target_date && m.target_date >= today && m.target_date <= addHabitDays(today, 7)) deadlines.push({ id: m.id, title: m.title, date: m.target_date, kind: 'milestone' })
  }
  return {
    today, timezone: w.preferences.timezone, from, to,
    tasks: data.tasks.map(t => ({ id: t.task_id, title: t.title.slice(0, 160), date: t.completed_on, due: t.due_date, known: t.deadline_known })),
    routines: data.routines.occurrences.map(r => ({ id: r.routine_id, title: r.definition.title.slice(0, 160), date: r.occurrence_date, time: r.definition.preferred_time, done: r.steps.filter(s => s.completed_at).length, total: r.steps.length, skipped: Boolean(r.skipped_at), complete: Boolean(r.completed_at) })),
    habits: w.habits.flatMap(h => habitDates(from, addHabitDays(to, 1)).map(date => { const d = habitDay(h, date, w.habitLogs, w.habitRevisions); return { id: h.id, title: h.title.slice(0, 160), date, active: d.active, scheduled: d.scheduled, complete: d.complete, frequency: d.rule?.frequency ?? 'daily', quota: d.rule?.sessions_per_week ?? 0 } })),
    goals: data.goals.map(({ goal: g, summary: s, milestones }) => ({ id: g.id, title: g.title.slice(0, 160), kind: g.kind, current: s.current, target: s.target, achieved: Boolean(g.completed_at), milestones: milestones.map(({ milestone: m, percent }) => ({ id: m.id, title: m.title.slice(0, 160), completed_on: m.completed_at ? dateKey(new Date(m.completed_at), w.preferences.timezone) : null, percent })) })),
    deadlines: deadlines.sort((a, b) => a.date.localeCompare(b.date)),
  }
}
export function demoFeedback(w: Workspace, raw: FeedbackRequest, now = new Date()) {
  const request = validateFeedbackRequest(raw), preferences = w.feedbackSettings ?? defaultFeedbackSettings()
  if (request.settings_version !== preferences.version) throw Error('Feedback settings changed. Reload your preferences.')
  const old = w.feedbackReports?.find(r => r.id === request.request_id)
  if (old) return { workspace: w, report: old }
  const summary = summarizeFeedback(demoFeedbackFacts(w, request.week, now))
  const report: FeedbackReport = { id: request.request_id, message_id: crypto.randomUUID(), created_at: now.toISOString(), mode: 'demo', question: request.question, summary, insights: rulesFeedback(summary, request.question) }
  return { workspace: { ...w, feedbackReports: [report, ...(w.feedbackReports ?? [])].slice(0, 50) }, report }
}
