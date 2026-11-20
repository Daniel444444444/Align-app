import { dateKey, defaultPreferences, type Workspace } from './model'
import { normalizeTask } from './tasks'
import { normalizeEvent } from './calendar'
import { allDays, ensureDemoDay, fromTemplate, newRoutine, newStep, snapshot, summarizeOccurrence } from './routines'
import { normalizeHabit, reconcileDemoHabits } from './habits'
import { normalizeGoal } from './goals'

const demoKey = 'align:demo:workspace:v1'

function demoWorkspace(now: Date): Workspace {
  const timezone = defaultPreferences.timezone
  const today = dateKey(now, timezone)
  const dayOffset = (days: number) => {
    const date = new Date(now)
    date.setDate(date.getDate() + days)
    return dateKey(date, timezone)
  }
  const time = (hour: number, minute = 0) => {
    const date = new Date(now)
    date.setHours(hour, minute, 0, 0)
    return date.toISOString()
  }
  const routineDefinitions = [fromTemplate('morning', today), fromTemplate('night', today)].map(routine => ({ ...routine, version: 1 }))
  routineDefinitions[0].title = 'Morning reset'
  routineDefinitions[1].title = 'Evening wind-down'
  const routines = routineDefinitions.map(routine => snapshot(routine, today, timezone))
  routines[0] = summarizeOccurrence({ ...routines[0], started_at: time(8), completed_at: time(8), steps: routines[0].steps.map(step => ({ ...step, completed_at: time(8) })) })
  const habits = [
    { id: 'demo-habit-1', title: 'Drink 2 L of water', kind: 'number' as const, unit: 'L', target: 2, value: 2 },
    { id: 'demo-habit-2', title: 'Read 10 pages', kind: 'number' as const, unit: 'pages', target: 10, value: 0 },
    { id: 'demo-habit-3', title: 'Get outside', target: 1, value: 1 },
  ].map(habit => normalizeHabit({ ...habit, version: 1 }, today))
  return {
    activityDate: today,
    preferences: {
      ...defaultPreferences, name: 'Alex', lifestyle: 'Student', priority: 'Study and focus',
      challenge: 'Staying consistent', schedule: 'Mornings',
    },
    projects: [],
    categories: ['School', 'Personal'],
    tasks: [
      { id: 'demo-task-1', title: 'Review psychology lecture notes', category: 'School', priority: 'High', due_date: today, completed_at: null },
      { id: 'demo-task-2', title: 'Outline research paper', category: 'School', priority: 'Medium', due_date: today, completed_at: null },
      { id: 'demo-task-3', title: 'Pick up groceries', category: 'Personal', priority: 'Low', due_date: today, completed_at: null },
      { id: 'demo-task-4', title: 'Send study group availability', category: 'School', priority: 'Low', due_date: today, completed_at: time(8) },
      { id: 'demo-task-5', title: 'Clear email inbox', category: 'Personal', priority: 'Low', due_date: today, completed_at: time(8, 20) },
      { id: 'demo-task-6', title: 'Submit statistics problem set', category: 'School', priority: 'High', due_date: dayOffset(2), completed_at: null },
      { id: 'demo-task-7', title: 'Book a haircut', category: 'Personal', priority: 'Low', due_date: dayOffset(4), completed_at: null },
    ].map((task) => normalizeTask({ ...task, priority: task.priority as 'High' | 'Medium' | 'Low' })),
    events: [
      { id: 'demo-event-1', title: 'Psychology lecture', category: 'Class', starts_at: time(9), ends_at: time(10, 15) },
      { id: 'demo-event-2', title: 'Library study block', category: 'Deep work', starts_at: time(11, 30), ends_at: time(12, 30) },
      { id: 'demo-event-3', title: 'Afternoon walk', category: 'Personal', starts_at: time(16), ends_at: time(16, 30) },
    ].map((event) => normalizeEvent(event, timezone)),
    routines, routineDefinitions,
    habits, habitLogs: habits.filter(h => h.value).map(h => ({ habit_id: h.id, log_date: today, value: h.value, version: 1 })),
    habitRevisions: habits.map(h => ({ habit_id: h.id, effective_from: today, definition: structuredClone(h) })),
    goals: [
      normalizeGoal({ id: 'demo-goal-1', title: 'Read 10 books this semester', kind: 'numerical', unit: 'books', target_date: dayOffset(56), target_value: 10, current_value: 6,
        history: [{ id: crypto.randomUUID(), value: 6, notes: 'Sample logged reading', logged_at: now.toISOString(), entry_kind: 'amount', unit: 'books' }] }, today),
    ],
    mood: null,
    focusMinutes: 25,
    reminders: [],
  }
}

export function saveDemo(workspace: Workspace) {
  localStorage.setItem(demoKey, JSON.stringify(workspace))
  return workspace
}

export function loadDemo(now: Date) {
  const saved = localStorage.getItem(demoKey)
  if (saved) {
    try {
      const workspace = JSON.parse(saved) as Workspace
      workspace.tasks = workspace.tasks.map(normalizeTask)
      workspace.events = workspace.events.map((event) => normalizeEvent(event, workspace.preferences.timezone))
      workspace.projects ??= []
      workspace.categories ??= [...new Set(workspace.tasks.map((task) => task.category).filter(Boolean))]
      const today = dateKey(now, workspace.preferences.timezone)
      workspace.goals = workspace.goals.map(goal => {
        const normalized = normalizeGoal({ ...goal, kind: goal.kind ?? (goal.target_value ? 'numerical' : 'milestone') }, workspace.activityDate)
        if (normalized.kind === 'numerical' && !normalized.history.some(log => log.entry_kind === 'amount') && normalized.current_value > 0) {
          normalized.history.push({ id: crypto.randomUUID(), value: normalized.current_value, notes: 'Imported saved demo progress', entry_kind: 'amount', unit: normalized.unit, logged_at: now.toISOString() })
        }
        return normalized
      })
      workspace.habits = workspace.habits.map(habit => normalizeHabit({ ...habit, version: habit.version ?? 1 }, workspace.activityDate))
      workspace.habitLogs ??= workspace.habits.filter(h => h.value).map(h => ({ habit_id: h.id, log_date: workspace.activityDate, value: h.value, version: 1 }))
      workspace.habitRevisions ??= workspace.habits.map(h => ({ habit_id: h.id, effective_from: h.starts_on, definition: structuredClone(h) }))
      workspace.habitRevisions = workspace.habitRevisions.map(revision => ({ ...revision, definition: normalizeHabit(revision.definition, revision.effective_from) }))
      workspace.routineDefinitions ??= workspace.routines.map(legacy => ({ ...newRoutine(legacy.occurrence_date),
        id: legacy.routine_id ?? legacy.id, title: legacy.title, version: 1,
        steps: Array.from({ length: legacy.totalSteps }, (_, position) => ({ ...newStep(), title: `Step ${position + 1}`, position, scheduled_days: [...allDays] })) }))
      workspace.routines = workspace.routines.map(legacy => {
        if (legacy.steps) return summarizeOccurrence(legacy)
        const definition = workspace.routineDefinitions.find(item => item.id === (legacy.routine_id ?? legacy.id))!
        const occurrence = snapshot(definition, legacy.occurrence_date, workspace.preferences.timezone)
        return summarizeOccurrence({ ...occurrence, id: legacy.id, completed_at: legacy.completed_at, started_at: legacy.doneSteps ? legacy.completed_at ?? now.toISOString() : null,
          steps: occurrence.steps.map((step, index) => ({ ...step, completed_at: index < legacy.doneSteps ? legacy.completed_at ?? now.toISOString() : null })) })
      })
      const routineData = ensureDemoDay({ definitions: workspace.routineDefinitions, occurrences: workspace.routines }, today, workspace.preferences.timezone)
      workspace.routines = reconcileDemoHabits({ habits: workspace.habits, logs: workspace.habitLogs, revisions: workspace.habitRevisions }, routineData.occurrences)
      if (workspace.activityDate === today) return workspace
      return saveDemo({
        ...workspace, activityDate: today,
        focusMinutes: 0, mood: null,
        habits: workspace.habits.map((habit) => ({ ...habit, value: 0 })),
      })
    } catch {
      localStorage.removeItem(demoKey)
    }
  }
  return saveDemo(demoWorkspace(now))
}
