import { Temporal } from '@js-temporal/polyfill'
import { dateKey, type Task, type Workspace } from './model'
import { addHabitDays, habitDates, habitDay, habitWeek, weekProgress } from './habits'
import { goalSummary, milestoneProgress } from './goals'
import { focusStatistics } from './focus'

export interface TaskCompletionFact { task_id: string; completed_at: string; completed_on: string; due_date: string | null; timezone: string; title: string; category: string; deadline_known: boolean }
export interface AnalyticsRange { from: string; to: string }
export interface CountRate { done: number; total: number; percent: number | null }
export interface ActivityPoint { date: string; tasks: number; routineSteps: number; habits: number }
export interface PendingHabitPeriod { from: string; to: string; done: number; target: number; reason: string }
export function countRate(done: number, total: number): CountRate { return { done, total, percent: total ? Math.round(100 * done / total) : null } }
export function analyticsRange(mode: 'week' | 'month', today: string): AnalyticsRange {
  return { from: mode === 'week' ? habitWeek(today) : Temporal.PlainDate.from(today).with({ day: 1 }).toString(), to: today }
}
export function validateAnalyticsRange(range: AnalyticsRange, today: string): AnalyticsRange {
  const from = Temporal.PlainDate.from(range.from).toString(), requestedTo = Temporal.PlainDate.from(range.to).toString()
  if (from > requestedTo) throw new Error('Start date must be on or before end date.')
  if (from > today) throw new Error('Choose a start date on or before today.')
  const to = requestedTo > today ? today : requestedTo
  if (Temporal.PlainDate.from(from).until(Temporal.PlainDate.from(to)).days >= 366) throw new Error('Choose a range of up to 366 days.')
  return { from, to }
}
export function completionFact(task: Task, timezone: string, deadline_known: boolean): TaskCompletionFact {
  return { task_id: task.id, completed_at: task.completed_at!, completed_on: dateKey(new Date(task.completed_at!), timezone), due_date: task.due_date,
    timezone, title: task.title, category: task.category, deadline_known }
}
export function taskCompletionFacts(workspace: Pick<Workspace, 'tasks' | 'taskFacts' | 'preferences'>) {
  return workspace.tasks.filter(task => task.completed_at).map(task => workspace.taskFacts?.find(fact => fact.task_id === task.id && Date.parse(fact.completed_at) === Date.parse(task.completed_at!))
    ?? completionFact(task, workspace.preferences.timezone, false))
}
export function updateDemoTaskFacts(workspace: Workspace, tasks: Task[]) {
  const old = taskCompletionFacts(workspace)
  return tasks.filter(task => task.completed_at).map(task => {
    const previous = old.find(fact => fact.task_id === task.id && Date.parse(fact.completed_at) === Date.parse(task.completed_at!))
    return previous ?? completionFact(task, workspace.preferences.timezone, true)
  })
}
export function habitConsistency(workspace: Workspace, range: AnalyticsRange, today: string) {
  return workspace.habits.map(habit => {
    let done = 0, total = 0
    const pending: PendingHabitPeriod[] = []
    for (const date of habitDates(range.from, addHabitDays(range.to, 1))) {
      const day = habitDay(habit, date, workspace.habitLogs, workspace.habitRevisions)
      if (!day.scheduled || day.rule?.frequency === 'weekly') continue
      if (date < today) { total++; if (day.complete) done++ }
      else pending.push({ from: date, to: date, done: day.complete ? 1 : 0, target: 1, reason: 'Today is still in progress' })
    }
    for (let from = habitWeek(range.from); from <= range.to; from = addHabitDays(from, 7)) {
      const last = addHabitDays(from, 6), week = weekProgress(habit, from, workspace.habitLogs, workspace.habitRevisions, range.to)
      const eligible = habitDates(from, addHabitDays(from, 7)).filter(date => { const day = habitDay(habit, date, workspace.habitLogs, workspace.habitRevisions); return day.scheduled && day.rule?.frequency === 'weekly' })
      if (!week.target || !eligible.some(date => date >= range.from && date <= range.to)) continue
      const fullyIncluded = from >= range.from && last <= range.to
      if (fullyIncluded && last < today) { total += week.target; done += Math.min(week.done, week.target) }
      else {
        const visibleLogs = workspace.habitLogs.filter(log => log.log_date >= range.from && log.log_date <= range.to)
        const visible = weekProgress(habit, from, visibleLogs, workspace.habitRevisions, range.to)
        pending.push({ from: from < range.from ? range.from : from, to: last > range.to ? range.to : last, done: visible.done, target: week.target,
          reason: last >= today ? 'Week is still in progress' : 'Partial week in selected range' })
      }
    }
    return { habit, ...countRate(done, total), pending }
  }).filter(row => row.total || row.pending.length)
}
export function buildAnalytics(workspace: Workspace, requestedRange: AnalyticsRange, today: string) {
  const range = validateAnalyticsRange(requestedRange, today), within = (date: string) => date >= range.from && date <= range.to
  const daily = habitDates(range.from, addHabitDays(range.to, 1)).map(date => ({ date, tasks: 0, routineSteps: 0, habits: 0 }))
  const byDate = new Map(daily.map(point => [point.date, point]))
  const categories = new Map<string, { category: string; tasks: number; routineSteps: number; habits: number }>()
  const category = (name: string) => { const key = name.trim() || 'Uncategorized'; if (!categories.has(key)) categories.set(key, { category: key, tasks: 0, routineSteps: 0, habits: 0 }); return categories.get(key)! }
  const tasks = taskCompletionFacts(workspace).filter(fact => within(fact.completed_on))
  for (const fact of tasks) { byDate.get(fact.completed_on)!.tasks++; category(fact.category).tasks++ }
  const comparable = tasks.filter(fact => fact.deadline_known && fact.due_date)
  const routines = workspace.routines.filter(occurrence => within(occurrence.occurrence_date))
  let routineStepsDone = 0, routineStepsTotal = 0, routineComplete = 0, routineEligible = 0, skipped = 0
  for (const occurrence of routines) {
    const done = occurrence.steps.filter(step => step.completed_at).length
    byDate.get(occurrence.occurrence_date)!.routineSteps += done; category(occurrence.definition.category).routineSteps += done
    if (occurrence.skipped_at) { skipped++; continue }
    if (!occurrence.steps.length) continue
    routineStepsDone += done; routineStepsTotal += occurrence.steps.length; routineEligible++
    if (occurrence.completed_at) routineComplete++
  }
  for (const log of workspace.habitLogs) {
    if (!within(log.log_date)) continue
    const habit = workspace.habits.find(habit => habit.id === log.habit_id)
    if (!habit) continue
    const day = habitDay(habit, log.log_date, workspace.habitLogs, workspace.habitRevisions)
    if (day.complete) { byDate.get(log.log_date)!.habits++; category(day.rule?.category ?? '').habits++ }
  }
  const habits = habitConsistency(workspace, range, today)
  const habitRate = countRate(habits.reduce((sum, row) => sum + row.done, 0), habits.reduce((sum, row) => sum + row.total, 0))
  const goals = workspace.goals.map(goal => ({ goal, summary: goalSummary(goal, workspace, today), milestones: goal.milestones.map(milestone => ({ milestone, ...milestoneProgress(milestone, workspace.tasks) })),
    entries: goal.history.filter(entry => within(dateKey(new Date(entry.logged_at), workspace.preferences.timezone))) }))
  const focus = focusStatistics(workspace.focus?.sessions ?? [], range.from, range.to, workspace.preferences.timezone)
  const screenDays = (workspace.focus?.screen_days ?? []).filter(day => within(day.log_date))
  return { range, focus, screenDays, tasks, onTime: countRate(comparable.filter(fact => fact.completed_on <= fact.due_date!).length, comparable.length),
    unknownDeadlines: tasks.filter(fact => !fact.deadline_known).length, noDeadlines: tasks.filter(fact => fact.deadline_known && !fact.due_date).length,
    routines: { rate: countRate(routineStepsDone, routineStepsTotal), complete: routineComplete, total: routineEligible, skipped, occurrences: routines },
    habits, habitRate, goals, daily, categories: [...categories.values()].sort((a, b) => a.category.localeCompare(b.category)) }
}
export function activityBuckets(points: ActivityPoint[], grouping: 'day' | 'week' | 'month') {
  const buckets = new Map<string, ActivityPoint>()
  for (const point of points) {
    const date = grouping === 'day' ? point.date : grouping === 'week' ? habitWeek(point.date) : point.date.slice(0, 7) + '-01'
    const bucket = buckets.get(date) ?? { date, tasks: 0, routineSteps: 0, habits: 0 }
    bucket.tasks += point.tasks; bucket.routineSteps += point.routineSteps; bucket.habits += point.habits; buckets.set(date, bucket)
  }
  return [...buckets.values()]
}
export function numericalHistory(goal: Workspace['goals'][number], range: AnalyticsRange, timezone: string) {
  const amounts = goal.history.filter(entry => entry.entry_kind === 'amount').map(entry => ({ ...entry, date: dateKey(new Date(entry.logged_at), timezone) }))
  let value = amounts.filter(entry => entry.date < range.from).reduce((sum, entry) => sum + entry.value, 0)
  const start = goal.starts_on > range.from ? goal.starts_on : range.from
  const dates = start > range.to ? [] : habitDates(start, addHabitDays(range.to, 1))
  // Earlier retained entries still form the opening balance on the first visible date.
  value += amounts.filter(entry => entry.date >= range.from && entry.date < start).reduce((sum, entry) => sum + entry.value, 0)
  return dates.map(date => { value += amounts.filter(entry => entry.date === date).reduce((sum, entry) => sum + entry.value, 0); return { date, value } })
}
export function weeklyStatistics(workspace: Workspace, today: string) {
  const data = buildAnalytics(workspace, analyticsRange('week', today), today)
  return { schema_version: 1, timezone: workspace.preferences.timezone, as_of: today, range: data.range,
    tasks: { completed: data.tasks.length, on_time: data.onTime, unknown_deadlines: data.unknownDeadlines, without_deadlines: data.noDeadlines },
    routines: { steps: data.routines.rate, completed: data.routines.complete, recorded: data.routines.total, skipped: data.routines.skipped },
    habits: { finished_periods: data.habitRate, periods_in_progress: data.habits.flatMap(row => row.pending.map(period => ({ habit_id: row.habit.id, ...period }))) },
    goals: data.goals.map(({ goal, summary, milestones }) => ({ id: goal.id, title: goal.title, kind: goal.kind, current: summary.current, target: summary.target, percent: summary.percent, achieved: Boolean(goal.completed_at),
      milestones: milestones.map(({ milestone, percent }) => ({ id: milestone.id, title: milestone.title, preparation_percent: percent, explicitly_completed: Boolean(milestone.completed_at) })) })),
    activity: data.daily, categories: data.categories,
    definitions: { focus_time: 'Confirmed focus minutes allocated by active intervals to account-local dates; excludes breaks, pauses, active and discarded sessions. Legacy records without intervals use completion date.', screen_time: 'Self-reported minutes on recorded dates only; unrecorded days unknown, not device-wide measurement.', tasks: 'Current completion facts; reopening/deletion retracts completion.', on_time: 'Only captured deadlines; compare completion local date with deadline at completion.', routines: 'Recorded non-skipped occurrence steps; unrecorded dates unknown.', habits: 'Finished scheduled days and full finished weeks only; open/partial periods excluded.', goals: 'Current saved goal snapshot, not a historical reconstruction.' },
    future_metrics: { focus_time: { status: workspace.focus ? 'available' : 'not_available', value: workspace.focus ? data.focus.seconds / 60 : null }, screen_time: { status: workspace.focus ? 'manual_only' : 'not_available', value: workspace.focus && data.screenDays.length ? data.screenDays.reduce((n, d) => n + d.minutes, 0) : null }, mood: { status: 'not_available', value: null }, sleep: { status: 'not_available', value: null } } }
}
