import { addDays, expandEvents } from './calendar'
import { habitDay, weekProgress } from './habits'
import { priorityOrder, type Workspace } from './model'
import { scheduled } from './routines'

export const dashboardSections = ['priorities', 'schedule', 'tasks', 'overdue', 'routines', 'habits', 'deadlines', 'goals', 'future'] as const
export type DashboardSection = typeof dashboardSections[number]
export interface DashboardData {
  settings: { hidden: DashboardSection[]; collapsed: DashboardSection[]; version: number }
  days: { date: string; task_ids: string[]; version: number }[]
}
export type DashboardMutation = { kind: 'settings'; hidden: DashboardSection[]; collapsed: DashboardSection[]; version: number }
  | { kind: 'priorities'; date: string; task_ids: string[]; version: number }
export const emptyDashboard = (): DashboardData => ({ settings: { hidden: [], collapsed: [], version: 0 }, days: [] })
export function applyDemoDashboard(data: DashboardData, mutation: DashboardMutation): DashboardData {
  if (mutation.kind === 'settings') {
    if (data.settings.version !== mutation.version) throw new Error('Dashboard settings changed. Refresh and try again.')
    return { ...data, settings: { hidden: [...mutation.hidden], collapsed: [...mutation.collapsed], version: mutation.version + 1 } }
  }
  const day = data.days.find(day => day.date === mutation.date)
  if ((day?.version ?? 0) !== mutation.version) throw new Error('Priorities changed. Refresh and try again.')
  if (mutation.task_ids.length > 3 || new Set(mutation.task_ids).size !== mutation.task_ids.length) throw new Error('Choose up to three different tasks.')
  return { ...data, days: [...data.days.filter(day => day.date !== mutation.date), { date: mutation.date, task_ids: [...mutation.task_ids], version: mutation.version + 1 }] }
}
export function dashboardRecords(workspace: Workspace, date: string, today: string) {
  const active = workspace.tasks.filter(task => !task.archived_at)
  const events = expandEvents(workspace.events, date, addDays(date, 1), workspace.preferences.timezone)
  const scheduledTaskIds = new Set(events.map(event => event.task_id))
  const due = active.filter(task => task.due_date === date)
  const tasks = active.filter(task => task.due_date === date || scheduledTaskIds.has(task.id))
  const overdue = active.filter(task => task.due_date && task.due_date < date && !task.completed_at).sort((a, b) => a.due_date!.localeCompare(b.due_date!))
  const deadlines = active.filter(task => task.due_date && task.due_date > date && !task.completed_at).sort((a, b) => a.due_date!.localeCompare(b.due_date!)).slice(0, 5)
  const routines = workspace.routines.filter(routine => routine.occurrence_date === date && (date < today ||
    !workspace.routineDefinitions.find(definition => definition.id === routine.routine_id)?.archived_at))
  // Historical snapshots remain available after a definition is archived; active plans hide it.
  const previews = date > today ? workspace.routineDefinitions.filter(routine => scheduled(routine, date) && !routines.some(row => row.routine_id === routine.id)) : []
  const habits = workspace.habits.flatMap(habit => {
    const day = habitDay(habit, date, workspace.habitLogs, workspace.habitRevisions)
    if (!day.scheduled) return []
    const weeklyMet = day.rule?.frequency === 'weekly' && weekProgress(habit, date, workspace.habitLogs, workspace.habitRevisions, addDays(date, -1)).complete
    return [{ habit, day, optional: Boolean(weeklyMet) }]
  })
  const day = workspace.dashboard?.days.find(day => day.date === date)
  const suggested = [...active].filter(task => !task.completed_at && (task.due_date && task.due_date <= date || scheduledTaskIds.has(task.id)))
    .sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority] || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || a.id.localeCompare(b.id)).slice(0, 3)
  const priorities = day ? day.task_ids.flatMap(id => active.find(task => task.id === id) ?? []) : suggested
  const countedRoutines = routines.filter(routine => !routine.skipped_at && routine.totalSteps > 0)
  const countedHabits = habits.filter(item => !item.optional)
  const tasksDone = tasks.filter(task => task.completed_at).length
  const routinesDone = countedRoutines.filter(routine => routine.completed_at).length
  const habitsDone = countedHabits.filter(item => item.day.complete).length
  const total = date <= today ? tasks.length + countedRoutines.length + countedHabits.length : 0
  const complete = date <= today ? tasksDone + routinesDone + habitsDone : 0
  return { date, future: date > today, due, tasks, overdue, deadlines, events, routines, previews, habits, priorities,
    tasksDone, routinesDone, habitsDone, total, complete, percent: total ? Math.round(complete * 100 / total) : 0 }
}
