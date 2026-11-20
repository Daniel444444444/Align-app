import { Temporal } from '@js-temporal/polyfill'
import type { Habit, HabitLog, HabitRevision, RoutineOccurrence } from './model'
import type { RoutineData, RoutineCompletion } from './routines'

export interface HabitData { habits: Habit[]; logs: HabitLog[]; revisions: HabitRevision[]; routineData?: RoutineData }
export interface HabitMutation { action: 'save' | 'archive' | 'restore' | 'delete'; habit: Habit }
export interface HabitCheck { habit: Habit; date: string; value: number; version: number }
export interface HabitActions { save: (mutation: HabitMutation) => Promise<void>; check: (check: HabitCheck) => Promise<void> }
export const habitDays = [0, 1, 2, 3, 4, 5, 6]
export function addHabitDays(date: string, days: number) { return Temporal.PlainDate.from(date).add({ days }).toString() }
export function habitWeek(date: string) { const d = Temporal.PlainDate.from(date); return d.subtract({ days: d.dayOfWeek - 1 }).toString() }
export function habitDates(from: string, to: string) { const dates: string[] = []; for (let date = from; date < to; date = addHabitDays(date, 1)) dates.push(date); return dates }
export function newHabit(today: string): Habit {
  return { id: crypto.randomUUID(), title: '', category: '', icon: 'sparkles', color: 'violet', kind: 'boolean', target: 1, unit: null,
    frequency: 'daily', sessions_per_week: null, scheduled_days: [...habitDays], archived_at: null, starts_on: today, version: 0, value: 0 }
}
export function normalizeHabit(habit: Partial<Habit> & Pick<Habit, 'id' | 'title'>, today: string): Habit {
  const kind = habit.kind ?? (Number(habit.target) > 1 ? 'number' : 'boolean')
  return { ...newHabit(today), ...habit, kind, unit: kind === 'duration' ? 'minutes' : kind === 'boolean' ? null : habit.unit ?? null,
    target: Number(habit.target ?? 1), value: Number(habit.value ?? 0) }
}
export function habitRule(habit: Habit, date: string, revisions: HabitRevision[]) {
  if (date < habit.starts_on) return null
  const history = revisions.filter(r => r.habit_id === habit.id && r.effective_from <= date).sort((a, b) => b.effective_from.localeCompare(a.effective_from))
  return history[0]?.definition ?? (revisions.some(r => r.habit_id === habit.id) ? null : habit)
}
export function habitDay(habit: Habit, date: string, logs: HabitLog[], revisions: HabitRevision[]) {
  const rule = habitRule(habit, date, revisions)
  const log = logs.find(log => log.habit_id === habit.id && log.log_date === date)
  const value = log?.value ?? 0
  const active = Boolean(rule && !rule.archived_at)
  return { rule, log, value, active, scheduled: active && rule!.scheduled_days.includes(Temporal.PlainDate.from(date).dayOfWeek % 7), complete: active && value >= rule!.target }
}
export function weekProgress(habit: Habit, date: string, logs: HabitLog[], revisions: HabitRevision[], today: string) {
  const from = habitWeek(date), days = habitDates(from, addHabitDays(from, 7))
  const states = days.map(day => ({ date: day, ...habitDay(habit, day, logs, revisions) }))
  const rule = states.find(day => day.active && day.rule?.frequency === 'weekly')?.rule
  const eligible = states.filter(day => day.scheduled && day.rule?.frequency === 'weekly').length
  const target = Math.min(rule?.sessions_per_week ?? 0, eligible)
  const done = states.filter(day => day.date <= today && day.rule?.frequency === 'weekly' && day.complete).length
  return { from, to: addHabitDays(from, 7), target, done, complete: target > 0 && done >= target }
}
export function habitStats(habit: Habit, logs: HabitLog[], revisions: HabitRevision[], today: string) {
  type Period = { from: string; to: string; goal: number; done: number; weekly: boolean; eligible: string[] }
  const periods = new Map<string, Period>()
  for (const date of habitDates(habit.starts_on, addHabitDays(today, 1))) {
    const state = habitDay(habit, date, logs, revisions)
    if (!state.active) continue
    if (state.rule?.frequency === 'weekly') {
      const key = habitWeek(date)
      if (!periods.has(key)) {
        const week = weekProgress(habit, date, logs, revisions, today)
        const eligible = habitDates(key, week.to).filter(d => { const s = habitDay(habit, d, logs, revisions); return s.scheduled && s.rule?.frequency === 'weekly' })
        if (week.target) periods.set(key, { from: key, to: week.to, goal: week.target, done: Math.min(week.target, week.done), weekly: true, eligible })
      }
    } else if (state.scheduled) periods.set('D' + date, { from: date, to: addHabitDays(date, 1), goal: 1, done: state.complete ? 1 : 0, weekly: false, eligible: [date] })
  }
  const currentWeekly = habitRule(habit, today, revisions)?.frequency === 'weekly'
  let streak = 0, best = 0
  for (const period of [...periods.values()].sort((a, b) => a.from.localeCompare(b.from))) {
    if (period.weekly !== currentWeekly) { streak = 0; continue }
    if (period.done >= period.goal) { streak++; best = Math.max(best, streak) }
    else if (period.to <= today) streak = 0
  }
  function consistency(from: string, to: string) {
    let goal = 0, done = 0
    for (const period of periods.values()) {
      const inRange = period.eligible.filter(date => date >= from && date < to).length
      if (!inRange) continue
      const weight = inRange / period.eligible.length
      goal += period.goal * weight; done += period.done * weight
    }
    return { percent: goal ? Math.round(100 * done / goal) : 0, hasData: goal > 0 }
  }
  const month = Temporal.PlainDate.from(today).with({ day: 1 }).toString()
  return { current: streak, best, unit: currentWeekly ? 'weeks' : 'check-ins',
    weekly: consistency(habitWeek(today), addHabitDays(habitWeek(today), 7)), monthly: consistency(month, addHabitDays(today, 1)) }
}
export function ruleEffectiveDate(old: Habit | undefined, next: Habit, today: string) {
  if (!old) return today
  return old.frequency === 'weekly' || next.frequency === 'weekly' ? addHabitDays(habitWeek(today), 7) : addHabitDays(today, 1)
}
export function applyDemoHabit(data: HabitData, mutation: HabitMutation, today: string): HabitData {
  const { habit, action } = mutation, old = data.habits.find(h => h.id === habit.id)
  if (old && old.version !== habit.version) throw new Error('This habit changed. Refresh and reopen it.')
  if (action === 'delete') return { habits: data.habits.filter(h => h.id !== habit.id), logs: data.logs.filter(l => l.habit_id !== habit.id), revisions: data.revisions.filter(r => r.habit_id !== habit.id) }
  const next = { ...structuredClone(habit), unit: habit.kind === 'duration' ? 'minutes' : habit.kind === 'boolean' ? null : habit.unit,
    version: habit.version + 1, archived_at: action === 'archive' ? new Date().toISOString() : action === 'restore' ? null : habit.archived_at }
  const currentRule = old ? habitRule(old, today, data.revisions) : undefined
  const effective_from = action === 'save' ? ruleEffectiveDate(currentRule ?? old, next, today) : today
  return { ...data, habits: [...data.habits.filter(h => h.id !== habit.id), next], revisions: [
    ...data.revisions.filter(r => !(r.habit_id === habit.id && (r.effective_from === effective_from || action === 'save' && r.effective_from > today)))
      .map(r => r.habit_id === habit.id && action !== 'save' && r.effective_from > today ? { ...r, definition: { ...r.definition, archived_at: next.archived_at } } : r),
    { habit_id: habit.id, effective_from, definition: structuredClone(action === 'save' ? next : { ...(currentRule ?? next), archived_at: next.archived_at }) }] }
}
export function syncDemoHabit(data: HabitData, routines: RoutineData, check: HabitCheck, today: string, timestamp: string, ignoreVersion = false): HabitData {
  const state = habitDay(check.habit, check.date, data.logs, data.revisions)
  if (check.date > today || !state.active) throw new Error('Choose an active habit date on or before today.')
  if (!Number.isFinite(check.value) || check.value < 0 || check.value > 1000000 || state.rule?.kind === 'boolean' && ![0, 1].includes(check.value)) throw new Error('Enter a valid habit value.')
  if (!ignoreVersion && (state.log?.version ?? 0) !== check.version) throw new Error('This check-in changed. Refresh and try again.')
  const log = { habit_id: check.habit.id, log_date: check.date, value: check.value, version: (state.log?.version ?? 0) + 1 }
  const occurrences = routines.occurrences.map(o => {
    if (o.occurrence_date !== check.date || !o.steps.some(s => s.habit_id === check.habit.id)) return o
    const steps = o.steps.map(s => s.habit_id === check.habit.id ? { ...s, completed_at: check.value >= state.rule!.target ? s.completed_at ?? timestamp : null } : s)
    if (steps.every((s, i) => s.completed_at === o.steps[i].completed_at)) return o
    const doneSteps = steps.filter(s => s.completed_at).length
    return { ...o, steps, doneSteps, totalSteps: steps.length, version: o.version + 1, started_at: o.started_at ?? (doneSteps ? timestamp : null),
      completed_at: !o.skipped_at && steps.length > 0 && doneSteps === steps.length ? o.completed_at ?? timestamp : null }
  })
  return { ...data, logs: [...data.logs.filter(l => !(l.habit_id === log.habit_id && l.log_date === log.log_date)), log], routineData: { ...routines, occurrences } }
}
export function syncDemoRoutineHabits(data: HabitData, routines: RoutineData, mutation: RoutineCompletion, today: string, timestamp: string): HabitData {
  let result: HabitData = { ...data, routineData: routines }
  if (!['step', 'complete'].includes(mutation.action)) return result
  const ids = new Set(mutation.occurrence.steps.filter(s => mutation.action === 'complete' || s.id === mutation.stepId).map(s => s.habit_id).filter(Boolean))
  for (const id of ids) {
    const habit = data.habits.find(h => h.id === id)
    if (!habit) continue
    const state = habitDay(habit, mutation.occurrence.occurrence_date, result.logs, data.revisions)
    if (!state.active) continue
    result = syncDemoHabit(result, result.routineData!, { habit, date: mutation.occurrence.occurrence_date,
      value: mutation.action === 'complete' || mutation.completed ? Math.max(state.value, state.rule!.target) : 0, version: state.log?.version ?? 0 }, today, timestamp, true)
  }
  return result
}
export function reconcileDemoHabits(data: HabitData, occurrences: RoutineOccurrence[]): RoutineOccurrence[] {
  return occurrences.map(o => {
    let changed = false
    const steps = o.steps.map(step => {
      const habit = data.habits.find(h => h.id === step.habit_id)
      if (!habit) return step
      const state = habitDay(habit, o.occurrence_date, data.logs, data.revisions)
      if (!state.active || !state.log) return step
      const completed_at = state.complete ? step.completed_at ?? new Date().toISOString() : null
      if (completed_at !== step.completed_at) changed = true
      return { ...step, completed_at }
    })
    if (!changed) return o
    const doneSteps = steps.filter(s => s.completed_at).length
    return { ...o, steps, doneSteps, totalSteps: steps.length, version: o.version + 1, started_at: o.started_at ?? (doneSteps ? new Date().toISOString() : null),
      completed_at: !o.skipped_at && steps.length > 0 && doneSteps === steps.length ? o.completed_at ?? new Date().toISOString() : null }
  })
}
