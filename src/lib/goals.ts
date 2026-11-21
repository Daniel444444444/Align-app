import { Temporal } from '@js-temporal/polyfill'
import { habitDay } from './habits'
import type { Goal, Milestone, Task, Workspace } from './model'
import type { TaskCompletionFact } from './analytics'

export interface GoalMutation { action: 'save' | 'pause' | 'resume' | 'complete' | 'reopen' | 'archive' | 'restore' | 'delete' | 'milestone' | 'log' | 'remove_log' | 'link_task' | 'unlink_task' | 'new_task'; goal: Goal; data?: Record<string, unknown> }
export interface GoalData { goals: Goal[]; tasks: Task[]; task_facts?: TaskCompletionFact[] }
export interface GoalActions { mutate: (mutation: GoalMutation) => Promise<void> }
export function newMilestone(): Milestone { return { id: crypto.randomUUID(), title: '', target_date: null, completed_at: null, position: 0 } }
export function normalizeGoal(goal: Partial<Goal> & Pick<Goal, 'id' | 'title'>, date: string): Goal {
  return { description: '', motivation: '', category: '', kind: 'milestone', success_criteria: '', notes: '', unit: null,
    paused_at: null, archived_at: null, starts_on: date, version: 1, target_date: null, completed_at: null,
    milestones: [], habit_ids: [], routine_ids: [], ...goal,
    current_value: Number(goal.current_value ?? 0), target_value: goal.target_value == null ? null : Number(goal.target_value),
    history: (goal.history ?? []).map(log => ({ ...log, value: Number(log.value) })) }
}
export function newGoal(date: string): Goal { return normalizeGoal({ id: crypto.randomUUID(), title: '', version: 0 }, date) }
export function goalState(goal: Goal) { return goal.archived_at ? 'Archived' : goal.completed_at ? 'Completed' : goal.paused_at ? 'Paused' : 'Active' }
export function milestoneProgress(milestone: Milestone, tasks: Task[]) {
  const linked = tasks.filter(task => task.milestone_id === milestone.id && !task.archived_at)
  const done = linked.filter(task => task.completed_at).length
  return { tasks: linked, done, total: linked.length, percent: milestone.completed_at ? 100 : linked.length ? done === linked.length ? 100 : Math.min(99, Math.round(100 * done / linked.length)) : 0 }
}
export function consistencyDates(goal: Goal, workspace: Pick<Workspace, 'habits' | 'habitLogs' | 'habitRevisions' | 'routines'>, from: string, to: string, today: string) {
  const dates = new Set<string>()
  for (const log of workspace.habitLogs) {
    if (!goal.habit_ids.includes(log.habit_id) || log.log_date < from || log.log_date >= to || log.log_date < goal.starts_on || log.log_date > today) continue
    const habit = workspace.habits.find(h => h.id === log.habit_id)
    if (habit && habitDay(habit, log.log_date, workspace.habitLogs, workspace.habitRevisions).complete) dates.add(log.log_date)
  }
  for (const occurrence of workspace.routines) {
    if (goal.routine_ids.includes(occurrence.routine_id) && occurrence.completed_at && !occurrence.skipped_at && occurrence.occurrence_date >= from &&
      occurrence.occurrence_date < to && occurrence.occurrence_date >= goal.starts_on && occurrence.occurrence_date <= today) dates.add(occurrence.occurrence_date)
  }
  return [...dates].sort()
}
export function goalSummary(goal: Goal, workspace: Pick<Workspace, 'tasks' | 'habits' | 'habitLogs' | 'habitRevisions' | 'routines'>, today: string) {
  let current = 0, target = 0
  if (goal.kind === 'numerical') { current = goal.history.filter(log => log.entry_kind === 'amount').reduce((sum, log) => sum + log.value, 0); target = goal.target_value ?? 0 }
  else if (goal.kind === 'consistency') {
    const date = Temporal.PlainDate.from(today), start = date.subtract({ days: date.dayOfWeek - 1 })
    current = consistencyDates(goal, workspace, start.toString(), start.add({ days: 7 }).toString(), today).length; target = goal.target_value ?? 4
  } else {
    const milestoneIds = new Set(goal.milestones.map(milestone => milestone.id))
    const directTasks = workspace.tasks.filter(task => task.goal_id === goal.id && !task.archived_at && (!task.milestone_id || !milestoneIds.has(task.milestone_id)))
    target = goal.milestones.length + directTasks.length
    current = goal.milestones.reduce((sum, milestone) => sum + milestoneProgress(milestone, workspace.tasks).percent / 100, 0)
      + directTasks.filter(task => task.completed_at).length
  }
  const percent = goal.completed_at ? 100 : target > 0 ? current >= target ? 100 : Math.min(99, Math.round(100 * current / target)) : 0
  const linkedTasks = workspace.tasks.filter(task => task.goal_id === goal.id && !task.archived_at)
  const nextTask = linkedTasks.filter(task => !task.completed_at).sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'))[0]
  const nextMilestone = [...goal.milestones].sort((a, b) => a.position - b.position).find(m => !m.completed_at)
  const next = nextTask ? `Work on ${nextTask.title}` : goal.kind === 'numerical' ? 'Log your latest progress'
    : goal.kind === 'consistency' ? 'Check in with a linked habit or routine' : nextMilestone ? `Review ${nextMilestone.title}` : 'Review your success criteria'
  return { current, target, percent, linkedTasks, nextMilestone, next: goal.archived_at ? 'Restore this goal if you want to continue'
    : goal.completed_at ? 'Goal achieved · review your progress history' : goal.paused_at ? 'Resume this goal when you are ready'
    : percent >= 100 ? 'Review the outcome and confirm whether it is achieved' : next }
}
export function applyDemoGoal(goals: Goal[], tasks: Task[], mutation: GoalMutation, today: string, timestamp: string): GoalData {
  const { goal, action, data = {} } = mutation
  const existing = goals.find(item => item.id === goal.id)
  if (existing && existing.version !== goal.version) throw new Error('This goal changed. Refresh and reopen it.')
  if (action === 'delete') return { goals: goals.filter(item => item.id !== goal.id), tasks: tasks.map(task => task.goal_id === goal.id ? { ...task, goal_id: null, milestone_id: null, version: task.version + 1 } : task) }
  let next = structuredClone(existing ?? goal), updatedTasks = tasks
  let note = ''
  if (action === 'save') {
    if (!goal.title.trim()) throw new Error('Enter a goal title.')
    if (existing?.history.some(log => log.entry_kind === 'amount') && (goal.kind !== existing.kind || goal.unit !== existing.unit)) throw new Error('Create a separate goal to change its type or unit after logging amounts.')
    next = { ...structuredClone(goal), history: existing?.history ?? [], current_value: existing?.current_value ?? 0,
      milestones: goal.milestones.map((m, position) => ({ ...m, position, completed_at: existing?.milestones.find(old => old.id === m.id)?.completed_at ?? null })) }
    const ids = new Set(next.milestones.map(m => m.id))
    updatedTasks = tasks.map(task => task.goal_id === goal.id && task.milestone_id && !ids.has(task.milestone_id) ? { ...task, milestone_id: null, version: task.version + 1 } : task)
    if (!existing && goal.kind === 'numerical' && Number(data.starting_value) > 0) next.history.push({ id: crypto.randomUUID(), entry_kind: 'amount', value: Number(data.starting_value), notes: 'Opening progress', unit: goal.unit, logged_at: timestamp })
    note = existing ? 'Goal updated' : 'Goal created'
  } else if (action === 'milestone') {
    const title = next.milestones.find(m => m.id === data.id)?.title
    if (!title) throw new Error('Choose a milestone from this goal.')
    next.milestones = next.milestones.map(m => m.id === data.id ? { ...m, completed_at: data.completed ? timestamp : null } : m); note = `${data.completed ? 'Milestone completed' : 'Milestone reopened'}: ${title}`
  } else if (action === 'log') {
    if (next.kind !== 'numerical' || !(Number(data.value) > 0)) throw new Error('Enter a positive progress amount.')
    if (!next.history.some(log => log.id === data.id)) next.history.push({ id: String(data.id), value: Number(data.value), notes: String(data.notes ?? ''), logged_at: timestamp, entry_kind: 'amount', unit: next.unit })
  } else if (action === 'remove_log') next.history = next.history.filter(log => !(log.id === data.id && log.entry_kind === 'amount'))
  else if (action === 'link_task' || action === 'unlink_task' || action === 'new_task') {
    const task = (action === 'new_task' ? data.task : tasks.find(t => t.id === data.task_id)) as Task | undefined
    if (!task) throw new Error('Choose a task.')
    if (action !== 'new_task' && task.version !== data.task_version) throw new Error('This task changed. Refresh and try again.')
    if (task.goal_id && task.goal_id !== goal.id) throw new Error('Unlink this task from its other goal first.')
    if (data.milestone_id && !next.milestones.some(m => m.id === data.milestone_id)) throw new Error('Choose a milestone from this goal.')
    const changed = { ...task, goal_id: action === 'unlink_task' ? null : goal.id, milestone_id: action === 'unlink_task' ? null : data.milestone_id as string || null, version: task.version + 1 }
    updatedTasks = [...tasks.filter(t => t.id !== task.id), changed]; note = action === 'unlink_task' ? 'Task unlinked' : 'Task linked'
  } else {
    if (action === 'pause') next.paused_at = timestamp
    if (action === 'resume') next.paused_at = null
    if (action === 'complete') { next.completed_at = timestamp; next.paused_at = null }
    if (action === 'reopen') next.completed_at = null
    if (action === 'archive') next.archived_at = timestamp
    if (action === 'restore') next.archived_at = null
    note = `Goal ${action === 'complete' ? 'achieved (confirmed)' : action}`
  }
  if (note) next.history.push({ id: crypto.randomUUID(), entry_kind: 'event', value: 0, notes: note, unit: null, logged_at: timestamp })
  next.current_value = next.history.filter(log => log.entry_kind === 'amount').reduce((sum, log) => sum + log.value, 0)
  next.version = (existing?.version ?? 0) + 1; next.starts_on = existing?.starts_on ?? today
  return { goals: [...goals.filter(item => item.id !== goal.id), next], tasks: updatedTasks }
}
