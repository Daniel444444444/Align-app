import { priorityOrder, type Task, type TaskStep } from './model'

export type PlanView = 'Inbox' | 'Today' | 'Upcoming' | 'All Tasks' | 'Completed' | 'Archived'
export const planViews: PlanView[] = ['Inbox', 'Today', 'Upcoming', 'All Tasks', 'Completed', 'Archived']

export function normalizeTask(task: Partial<Task> & Pick<Task, 'id' | 'title' | 'priority' | 'due_date' | 'completed_at' | 'category'>): Task {
  return {
    description: '', estimated_minutes: null, project_id: null, goal_id: null, milestone_id: null, archived_at: null,
    recurrence_rule: null, recurrence_id: null, recurrence_day: null,
    created_at: new Date().toISOString(), version: 1, steps: [], ...task,
  }
}

export function taskView(task: Task, today: string): PlanView {
  if (task.archived_at) return 'Archived'
  if (task.completed_at) return 'Completed'
  if (!task.due_date) return 'Inbox'
  return task.due_date <= today ? 'Today' : 'Upcoming'
}

export function matchesView(task: Task, today: string, view: PlanView) {
  if (view === 'All Tasks') return !task.archived_at
  return taskView(task, today) === view
}

export function sortedTasks(tasks: Task[], sort: string) {
  return [...tasks].sort((a, b) => {
    if (sort === 'Priority') return priorityOrder[a.priority] - priorityOrder[b.priority] || a.title.localeCompare(b.title)
    if (sort === 'Title') return a.title.localeCompare(b.title)
    if (sort === 'Newest') return b.created_at.localeCompare(a.created_at)
    return (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || priorityOrder[a.priority] - priorityOrder[b.priority]
  })
}

export function nextOccurrence(task: Task): Task | null {
  if (!task.recurrence_rule || !task.due_date) return null
  const date = new Date(task.due_date + 'T00:00:00Z')
  const anchor = task.recurrence_day ?? date.getUTCDate()
  if (task.recurrence_rule === 'monthly') {
    const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 2, 0)).getUTCDate()
    date.setUTCDate(1)
    date.setUTCMonth(date.getUTCMonth() + 1)
    date.setUTCDate(Math.min(anchor, last))
  } else {
    date.setUTCDate(date.getUTCDate() + (task.recurrence_rule === 'weekly' ? 7 : 1))
  }
  return {
    ...task, id: crypto.randomUUID(), due_date: date.toISOString().slice(0, 10),
    completed_at: null, archived_at: null, version: 1, created_at: new Date().toISOString(),
    recurrence_id: task.recurrence_id ?? task.id, recurrence_day: anchor,
    steps: task.steps.map((step: TaskStep) => ({ ...step, id: crypto.randomUUID(), completed_at: null })),
  }
}

export type TaskAction = 'save' | 'complete' | 'archive' | 'delete' | 'step'
export interface TaskMutation {
  action: TaskAction
  task: Task
  stepId?: string
  completed?: boolean
}

export interface TaskActions {
  save: (task: Task) => Promise<void>
  archive: (task: Task) => Promise<void>
  remove: (task: Task) => Promise<void>
  step: (task: Task, step: TaskStep) => Promise<void>
  saveProject: (project: import('./model').Project) => Promise<void>
  removeProject: (project: import('./model').Project) => Promise<void>
}
