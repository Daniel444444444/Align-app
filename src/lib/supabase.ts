import { createClient } from '@supabase/supabase-js'
import { dateKey, defaultPreferences, type Onboarding, type Preferences, type Project, type Workspace } from './model'
import { normalizeTask, type TaskMutation } from './tasks'
import { normalizeEvent, type CalendarMutation } from './calendar'
import { summarizeOccurrence, type RoutineData, type RoutineMutation, type RoutineCompletion } from './routines'
import { normalizeHabit, type HabitData, type HabitMutation, type HabitCheck } from './habits'
import { normalizeGoal, type GoalMutation, type GoalData } from './goals'
import type { DashboardData, DashboardMutation } from './dashboard'
import type { TaskCompletionFact } from './analytics'

const url = import.meta.env.VITE_SUPABASE_URL?.trim()
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()

function createBackend() {
  if (!url || !key || !key.startsWith('sb_publishable_')) return null
  try {
    const endpoint = new URL(url)
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)
    if (endpoint.protocol !== 'https:' && !(loopback && endpoint.protocol === 'http:')) return null
    return createClient(url, key)
  } catch {
    return null
  }
}

export const supabase = createBackend()

function backend() {
  if (!supabase) throw new Error('Supabase is not configured.')
  return supabase
}

export function errorMessage(error: unknown) {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    if (error.code === '23505') return 'This record already exists. Refresh to load saved changes before trying again.'
    if (error.code === '23503') return 'A linked record is unavailable. Refresh and choose the linked project again.'
  }
  if (typeof error === 'object' && error !== null && 'code' in error &&
    (error.code === 'PGRST202' || error.code === '42883')) {
    return 'The database needs the latest Align migrations. Run only the missing files in filename order through 202611200001_progress_analytics.sql, then refresh. See README.md for setup.'
  }
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') {
    return error.message
  }
  return 'Something went wrong. Please try again.'
}

export async function loadAccount(userId: string) {
  const client = backend()
  const [profile, settings] = await Promise.all([
    client.from('profiles').select('display_name,lifestyle,priority,challenge,preferred_schedule,onboarded_at').eq('user_id', userId).maybeSingle(),
    client.from('user_settings').select('timezone,theme').eq('user_id', userId).maybeSingle(),
  ])
  if (profile.error) throw profile.error
  if (settings.error) throw settings.error
  const persistedTimezone = settings.data?.timezone ?? defaultPreferences.timezone
  let timezone: string
  try {
    timezone = new Intl.DateTimeFormat('en', { timeZone: persistedTimezone }).resolvedOptions().timeZone
  } catch {
    timezone = defaultPreferences.timezone
  }
  const preferences: Preferences = {
    name: profile.data?.display_name ?? '',
    lifestyle: profile.data?.lifestyle ?? '',
    priority: profile.data?.priority ?? '',
    challenge: profile.data?.challenge ?? '',
    schedule: profile.data?.preferred_schedule ?? '',
    timezone,
    theme: settings.data?.theme ?? 'system',
  }
  return { preferences, onboarded: Boolean(profile.data?.onboarded_at) }
}

export async function loadWorkspace(userId: string, preferences: Preferences, now: Date): Promise<Workspace> {
  const client = backend()
  const today = dateKey(now, preferences.timezone)
  // Query a UTC window wide enough to include any local date, then match the exact local day.
  const utcMidnight = Date.parse(`${today}T00:00:00Z`)
  const earliest = new Date(utcMidnight - 86_400_000).toISOString()
  const latest = new Date(utcMidnight + 2 * 86_400_000).toISOString()
  const [tasks, events, routines, habits, goals, mood, focus, reminders, projects, categories, dashboard, taskFacts] = await Promise.all([
    client.rpc('task_records'),
    client.rpc('calendar_records'),
    client.rpc('routine_records'),
    client.rpc('habit_records'),
    client.rpc('goal_records'),
    client.from('mood_logs').select('mood').eq('user_id', userId).eq('log_date', today).maybeSingle(),
    client.from('focus_sessions').select('elapsed_seconds,completed_at').eq('user_id', userId).gte('completed_at', earliest).lt('completed_at', latest),
    client.from('reminders').select('id,title,remind_at').eq('user_id', userId).is('read_at', null).lte('remind_at', now.toISOString()).order('remind_at', { ascending: false }).limit(20),
    client.from('projects').select('id,title,notes,due_date,version').eq('user_id', userId).order('title'),
    client.from('categories').select('title').eq('user_id', userId).order('title'),
    client.rpc('dashboard_records'),
    client.rpc('analytics_task_records'),
  ])
  for (const result of [tasks, events, routines, habits, goals, mood, focus, reminders, projects, categories, dashboard, taskFacts]) {
    if (result.error) throw result.error
  }
  const habitData = normalizeHabitData(habits.data, today)
  return {
    activityDate: today,
    taskFacts: (taskFacts.data ?? []) as TaskCompletionFact[],
    dashboard: dashboard.data as DashboardData,
    preferences,
    tasks: (tasks.data ?? []).map(normalizeTask),
    projects: projects.data ?? [],
    categories: (categories.data ?? []).map((category) => category.title),
    events: (events.data ?? []).map((event: Parameters<typeof normalizeEvent>[0]) => normalizeEvent(event, preferences.timezone)),
    routines: normalizeRoutineData(routines.data).occurrences,
    routineDefinitions: normalizeRoutineData(routines.data).definitions,
    habits: habitData.habits, habitLogs: habitData.logs, habitRevisions: habitData.revisions,
    goals: (goals.data ?? []).map((goal: Parameters<typeof normalizeGoal>[0]) => normalizeGoal(goal, today)),
    mood: mood.data?.mood ?? null,
    focusMinutes: Math.floor((focus.data ?? []).filter((session) =>
      dateKey(new Date(session.completed_at), preferences.timezone) === today
    ).reduce((sum, session) => sum + session.elapsed_seconds, 0) / 60),
    reminders: reminders.data ?? [],
  }
}

export async function finishOnboarding(data: Onboarding) {
  const { error } = await backend().rpc('finish_onboarding', {
    p_name: data.name, p_lifestyle: data.lifestyle, p_priority: data.priority,
    p_challenge: data.challenge, p_schedule: data.schedule,
    p_timezone: data.timezone, p_theme: data.theme,
    p_first_goal: data.firstGoal, p_first_routine: data.firstRoutine,
  })
  if (error) throw error
}

export async function saveAccountPreferences(preferences: Preferences) {
  const { error } = await backend().rpc('save_preferences', {
    p_name: preferences.name, p_lifestyle: preferences.lifestyle,
    p_priority: preferences.priority, p_challenge: preferences.challenge,
    p_schedule: preferences.schedule, p_theme: preferences.theme, p_timezone: preferences.timezone,
  })
  if (error) throw error
}

export async function mutateTask(mutation: TaskMutation): Promise<GoalData> {
  const { error, data } = await backend().rpc('mutate_task_with_goals', {
    p_action: mutation.action, p_task: { ...mutation.task, version: mutation.task.version || null },
    p_step_id: mutation.stepId ?? null, p_completed: mutation.completed ?? null,
  })
  if (error) throw error
  return { tasks: data.tasks.map(normalizeTask), goals: data.goals.map((goal: Parameters<typeof normalizeGoal>[0]) => normalizeGoal(goal, '1970-01-01')), task_facts: data.task_facts as TaskCompletionFact[] }
}
export async function persistGoal(mutation: GoalMutation): Promise<GoalData> {
  const { data, error } = await backend().rpc('mutate_goal', { p_action: mutation.action, p_goal: mutation.goal, p_data: mutation.data ?? {} })
  if (error) throw error
  return { tasks: data.tasks.map(normalizeTask), goals: data.goals.map((goal: Parameters<typeof normalizeGoal>[0]) => normalizeGoal(goal, '1970-01-01')) }
}
export async function persistDashboard(mutation: DashboardMutation): Promise<DashboardData> {
  const { data, error } = await backend().rpc('save_dashboard', { p_change: mutation })
  if (error) throw error
  return data as DashboardData
}

export async function persistProject(project: Project): Promise<Project> {
  const { error, data } = await backend().rpc('save_project', { p_project: project })
  if (error) throw error
  return data as Project
}

export async function deleteProject(project: Project): Promise<Pick<Workspace, 'projects' | 'tasks' | 'events' | 'reminders'>> {
  const { data, error } = await backend().rpc('delete_project', { p_id: project.id, p_version: project.version })
  if (error) {
    if (error.code === 'PGRST202' || error.code === '42883') throw new Error('Project deletion needs the new database update: apply 202611190001_project_deletion.sql once, then refresh.')
    throw error
  }
  return { projects: data.projects, tasks: data.tasks.map(normalizeTask),
    events: data.events.map((event: Parameters<typeof normalizeEvent>[0]) => normalizeEvent(event)), reminders: data.reminders }
}

export async function mutateCalendar(mutation: CalendarMutation) {
  const { data, error } = await backend().rpc('mutate_calendar', {
    p_action: mutation.action, p_event: mutation.event, p_scope: mutation.scope,
    p_original_date: mutation.originalDate, p_allow_conflicts: mutation.allowConflicts,
  })
  if (error) throw error
  return (data ?? []).map((event: Parameters<typeof normalizeEvent>[0]) => normalizeEvent(event))
}

function normalizeRoutineData(data: (RoutineData & { habit_data?: HabitData }) | null): RoutineData {
  return { definitions: data?.definitions ?? [], occurrences: (data?.occurrences ?? []).map(summarizeOccurrence),
    ...(data?.habit_data ? { habitData: normalizeHabitData(data.habit_data) } : {}) }
}
function normalizeHabitData(data: (HabitData & { routine_data?: RoutineData }) | null, today = new Date().toISOString().slice(0, 10)): HabitData {
  return { habits: (data?.habits ?? []).map(h => normalizeHabit(h, today)), logs: (data?.logs ?? []).map(l => ({ ...l, value: Number(l.value) })),
    revisions: (data?.revisions ?? []).map(r => ({ ...r, definition: normalizeHabit(r.definition, r.effective_from) })),
    ...(data?.routine_data ? { routineData: normalizeRoutineData(data.routine_data) } : {}) }
}
export async function persistHabit(mutation: HabitMutation): Promise<HabitData> {
  const { data, error } = await backend().rpc('mutate_habit', { p_action: mutation.action, p_habit: mutation.habit })
  if (error) throw error
  return normalizeHabitData(data)
}
export async function persistHabitCheck(check: HabitCheck): Promise<HabitData> {
  const { data, error } = await backend().rpc('check_habit', { p_id: check.habit.id, p_date: check.date, p_value: check.value, p_version: check.version })
  if (error) throw error
  return normalizeHabitData(data)
}
export async function persistRoutine(mutation: RoutineMutation): Promise<RoutineData> {
  const { data, error } = await backend().rpc('mutate_routine', { p_action: mutation.action, p_routine: mutation.routine })
  if (error) throw error
  return normalizeRoutineData(data)
}
export async function persistRoutineCompletion(mutation: RoutineCompletion): Promise<RoutineData> {
  const { data, error } = await backend().rpc('mutate_routine_occurrence', {
    p_id: mutation.occurrence.id, p_action: mutation.action, p_version: mutation.occurrence.version,
    p_step_id: mutation.stepId ?? null, p_completed: mutation.completed ?? null,
  })
  if (error) throw error
  return normalizeRoutineData(data)
}
