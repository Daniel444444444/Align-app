import { habitDay, weekProgress } from './habits'
import type { DashboardData } from './dashboard'
import type { TaskCompletionFact } from './analytics'

export type Theme = 'system' | 'light' | 'dark'
export type Priority = 'High' | 'Medium' | 'Low'

export interface Preferences {
  name: string
  lifestyle: string
  priority: string
  challenge: string
  schedule: string
  timezone: string
  theme: Theme
}

export interface Onboarding extends Preferences {
  firstGoal: string
  firstRoutine: string
}

export interface Task {
  id: string
  title: string
  category: string
  priority: Priority
  due_date: string | null
  completed_at: string | null
  description: string
  estimated_minutes: number | null
  project_id: string | null
  goal_id: string | null
  milestone_id: string | null
  archived_at: string | null
  recurrence_rule: string | null
  recurrence_id: string | null
  recurrence_day: number | null
  version: number
  created_at: string
  steps: TaskStep[]
}

export interface TaskStep {
  id: string
  title: string
  completed_at: string | null
  position: number
}

export interface Project {
  id: string
  title: string
  notes: string
  due_date: string | null
  version: number
}

export interface CalendarEvent {
  id: string
  title: string
  category: string
  starts_at: string
  ends_at: string
  timezone: string
  location: string
  notes: string
  all_day: boolean
  start_date: string | null
  end_date: string | null
  recurrence_rule: 'daily' | 'weekly' | 'monthly' | null
  recurrence_until: string | null
  reminder_minutes: number[]
  task_id: string | null
  series_id: string | null
  occurrence_date: string | null
  cancelled: boolean
  version: number
  source: string
  external_id: string | null
}

export interface RoutineOccurrence {
  id: string
  routine_id: string
  title: string
  occurrence_date: string
  completed_at: string | null
  skipped_at: string | null
  started_at: string | null
  timezone: string
  definition: Routine
  steps: RoutineStepLog[]
  version: number
  doneSteps: number
  totalSteps: number
}

export interface RoutineStep {
  id: string
  title: string
  instructions: string
  estimated_minutes: number | null
  scheduled_days: number[]
  habit_id: string | null
  position: number
}
export interface RoutineStepLog extends RoutineStep { completed_at: string | null }
export interface Routine {
  id: string
  title: string
  description: string
  category: string
  icon: string
  color: string
  schedule_type: 'daily' | 'weekly'
  scheduled_days: number[]
  preferred_time: string | null
  estimated_minutes: number | null
  reminder_minutes: number[]
  archived_at: string | null
  starts_on: string
  version: number
  steps: RoutineStep[]
}

export interface Habit {
  id: string
  title: string
  scheduled_days: number[]
  target: number
  value: number
  category: string
  icon: string
  color: string
  kind: 'boolean' | 'number' | 'duration'
  unit: string | null
  frequency: 'daily' | 'weekly' | 'custom'
  sessions_per_week: number | null
  archived_at: string | null
  starts_on: string
  version: number
}
export interface HabitLog { habit_id: string; log_date: string; value: number; version: number }
export interface HabitRevision { habit_id: string; effective_from: string; definition: Habit }

export interface Goal {
  id: string
  title: string
  target_date: string | null
  target_value: number | null
  current_value: number
  completed_at: string | null
  description: string
  motivation: string
  category: string
  kind: 'milestone' | 'numerical' | 'consistency'
  success_criteria: string
  unit: string | null
  notes: string
  paused_at: string | null
  archived_at: string | null
  starts_on: string
  version: number
  milestones: Milestone[]
  habit_ids: string[]
  routine_ids: string[]
  history: GoalProgress[]
}
export interface Milestone { id: string; title: string; target_date: string | null; completed_at: string | null; position: number }
export interface GoalProgress { id: string; value: number; notes: string; logged_at: string; entry_kind: 'amount' | 'event'; unit: string | null }

export interface Workspace {
  wellness?: import('./wellness').WellnessData
  focus?: import('./focus').FocusData
  feedbackSettings?: import('../../supabase/functions/_shared/feedback').FeedbackSettings
  feedbackReports?: import('../../supabase/functions/_shared/feedback').FeedbackReport[]
  scheduleProposals?: import('../../supabase/functions/_shared/scheduling').ScheduleProposal[]
  workSettings?: import('../../supabase/functions/_shared/scheduling').WorkSettings
  aiProposals?: import('../../supabase/functions/_shared/ai-plans').AIProposal[]
  taskFacts?: TaskCompletionFact[]
  dashboard?: DashboardData
  activityDate: string
  preferences: Preferences
  tasks: Task[]
  projects: Project[]
  categories: string[]
  events: CalendarEvent[]
  routines: RoutineOccurrence[]
  routineDefinitions: Routine[]
  habits: Habit[]
  habitLogs: HabitLog[]
  habitRevisions: HabitRevision[]
  goals: Goal[]
  mood: number | null
  focusMinutes: number
  reminders: { id: string; title: string; remind_at: string }[]
}

export const defaultPreferences: Preferences = {
  name: '', lifestyle: '', priority: '', challenge: '', schedule: '',
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  theme: 'system',
}

export const priorityOrder = { High: 0, Medium: 1, Low: 2 }

export function dateKey(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date)
  const get = (type: string) => parts.find((part) => part.type === type)?.value
  return `${get('year')}-${get('month')}-${get('day')}`
}

export function displayDate(value: string) {
  return new Intl.DateTimeFormat('en', {
    month: 'short', day: 'numeric', timeZone: 'UTC',
  }).format(new Date(`${value}T00:00:00Z`))
}

export function eventTime(value: string, timezone: string) {
  return new Intl.DateTimeFormat('en', {
    hour: 'numeric', minute: '2-digit', timeZone: timezone,
  }).format(new Date(value))
}

export function todayRecords(workspace: Workspace, now: Date) {
  const { timezone } = workspace.preferences
  const today = dateKey(now, timezone)
  const tasks = workspace.tasks.filter((task) => task.due_date === today && !task.archived_at)
  const habits = workspace.habits.flatMap(habit => {
    const day = habitDay(habit, today, workspace.habitLogs, workspace.habitRevisions)
    if (habit.archived_at || !day.scheduled) return []
    const complete = day.rule?.frequency === 'weekly' ? weekProgress(habit, today, workspace.habitLogs, workspace.habitRevisions, today).complete : day.complete
    return [{ ...habit, value: day.value, complete }]
  })
  const routines = workspace.routines.filter((routine) => routine.occurrence_date === today &&
    !workspace.routineDefinitions.find(definition => definition.id === routine.routine_id)?.archived_at)
  return { today, tasks, habits, routines }
}

export function goalPercent(goal: Goal) {
  if (goal.completed_at) return 100
  return goal.target_value ? Math.min(100, Math.round(100 * goal.current_value / goal.target_value)) : 0
}
