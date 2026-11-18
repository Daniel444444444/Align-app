import { createClient } from '@supabase/supabase-js'
import { dateKey, defaultPreferences, type Onboarding, type Preferences, type Project, type Task, type Workspace } from './model'
import { normalizeTask, type TaskMutation } from './tasks'
import { normalizeEvent, type CalendarMutation } from './calendar'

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
    return 'The database needs the latest Align migration. Apply 202611180001_calendar.sql after the earlier migrations, then refresh.'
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
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay()
  // Query a UTC window wide enough to include any local date, then match the exact local day.
  const utcMidnight = Date.parse(`${today}T00:00:00Z`)
  const earliest = new Date(utcMidnight - 86_400_000).toISOString()
  const latest = new Date(utcMidnight + 2 * 86_400_000).toISOString()
  const [tasks, events, routines, habits, habitLogs, goals, mood, focus, reminders, projects, categories] = await Promise.all([
    client.rpc('task_records'),
    client.rpc('calendar_records'),
    client.from('routine_occurrences').select('id,occurrence_date,completed_at,routines(title,routine_steps(id,scheduled_days)),routine_step_logs(step_id)').eq('user_id', userId).eq('occurrence_date', today),
    client.from('habits').select('id,title,scheduled_days,target').eq('user_id', userId).order('title'),
    client.from('habit_logs').select('habit_id,value').eq('user_id', userId).eq('log_date', today),
    client.from('goals').select('id,title,target_date,target_value,current_value,completed_at').eq('user_id', userId).order('created_at'),
    client.from('mood_logs').select('mood').eq('user_id', userId).eq('log_date', today).maybeSingle(),
    client.from('focus_sessions').select('elapsed_seconds,completed_at').eq('user_id', userId).gte('completed_at', earliest).lt('completed_at', latest),
    client.from('reminders').select('id,title,remind_at').eq('user_id', userId).is('read_at', null).lte('remind_at', now.toISOString()).order('remind_at', { ascending: false }).limit(20),
    client.from('projects').select('id,title,notes,due_date,version').eq('user_id', userId).order('title'),
    client.from('categories').select('title').eq('user_id', userId).order('title'),
  ])
  for (const result of [tasks, events, routines, habits, habitLogs, goals, mood, focus, reminders, projects, categories]) {
    if (result.error) throw result.error
  }
  const values = new Map(habitLogs.data?.map((log) => [log.habit_id, Number(log.value)]))
  return {
    activityDate: today,
    preferences,
    tasks: (tasks.data ?? []).map(normalizeTask),
    projects: projects.data ?? [],
    categories: (categories.data ?? []).map((category) => category.title),
    events: (events.data ?? []).map((event: Parameters<typeof normalizeEvent>[0]) => normalizeEvent(event, preferences.timezone)),
    routines: (routines.data ?? []).flatMap((occurrence) => {
      const routine = Array.isArray(occurrence.routines) ? occurrence.routines[0] : occurrence.routines
      if (!routine) return []
      const steps = routine.routine_steps.filter((step) => (step.scheduled_days as number[]).includes(weekday))
      const completed = new Set(occurrence.routine_step_logs.map((log) => log.step_id))
      return [{
        id: occurrence.id, title: routine.title, occurrence_date: occurrence.occurrence_date,
        completed_at: occurrence.completed_at, doneSteps: steps.filter((step) => completed.has(step.id)).length,
        totalSteps: steps.length,
      }]
    }),
    habits: (habits.data ?? []).map((habit) => ({ ...habit, target: Number(habit.target), value: values.get(habit.id) ?? 0 })),
    goals: goals.data ?? [],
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

export async function mutateTask(mutation: TaskMutation): Promise<Task[]> {
  const { error, data } = await backend().rpc('mutate_task', {
    p_action: mutation.action, p_task: { ...mutation.task, version: mutation.task.version || null },
    p_step_id: mutation.stepId ?? null, p_completed: mutation.completed ?? null,
  })
  if (error) throw error
  return (data ?? []).map(normalizeTask)
}

export async function persistProject(project: Project): Promise<Project> {
  const { error, data } = await backend().rpc('save_project', { p_project: project })
  if (error) throw error
  return data as Project
}

export async function mutateCalendar(mutation: CalendarMutation) {
  const { data, error } = await backend().rpc('mutate_calendar', {
    p_action: mutation.action, p_event: mutation.event, p_scope: mutation.scope,
    p_original_date: mutation.originalDate, p_allow_conflicts: mutation.allowConflicts,
  })
  if (error) throw error
  return (data ?? []).map((event: Parameters<typeof normalizeEvent>[0]) => normalizeEvent(event))
}
