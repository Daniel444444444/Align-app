import { Temporal } from '@js-temporal/polyfill'
import type { Routine, RoutineOccurrence, RoutineStep } from './model'
import type { HabitData } from './habits'

export const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const allDays = [0, 1, 2, 3, 4, 5, 6]
export const routineColors = ['violet', 'mint', 'peach', 'blue', 'rose', 'cyan']
export const routineIcons = ['sun', 'moon', 'sparkles', 'droplets', 'book', 'dumbbell', 'reset']
export interface RoutineData { definitions: Routine[]; occurrences: RoutineOccurrence[]; habitData?: HabitData }
export interface RoutineMutation { action: 'save' | 'archive' | 'restore' | 'delete'; routine: Routine }
export interface RoutineCompletion { occurrence: RoutineOccurrence; action: 'step' | 'complete' | 'skip' | 'reopen'; stepId?: string; completed?: boolean }
export interface RoutineActions {
  save: (mutation: RoutineMutation) => Promise<void>
  complete: (mutation: RoutineCompletion) => Promise<void>
}
export function weekday(date: string) { return Temporal.PlainDate.from(date).dayOfWeek % 7 }
export function scheduled(routine: Routine, date: string) {
  return !routine.archived_at && date >= routine.starts_on && routine.scheduled_days.includes(weekday(date))
}
export function stepsOnDate(routine: Routine, date: string) {
  return routine.steps.filter(step => step.scheduled_days.includes(weekday(date))).sort((a, b) => a.position - b.position)
}
export function newStep(): RoutineStep {
  return { id: crypto.randomUUID(), title: '', instructions: '', estimated_minutes: null, scheduled_days: [...allDays], habit_id: null, position: 0 }
}
export function newRoutine(date: string): Routine {
  return { id: crypto.randomUUID(), title: '', description: '', category: '', icon: 'sun', color: 'violet',
    schedule_type: 'daily', scheduled_days: [...allDays], preferred_time: null, estimated_minutes: null,
    reminder_minutes: [], archived_at: null, starts_on: date, version: 0, steps: [newStep()] }
}
export function copyRoutine(routine: Routine, date: string): Routine {
  return { ...structuredClone(routine), id: crypto.randomUUID(), title: `${routine.title.slice(0, 153)} (copy)`,
    archived_at: null, starts_on: date, version: 0,
    steps: routine.steps.map(step => ({ ...structuredClone(step), id: crypto.randomUUID() })) }
}
export function summarizeOccurrence(occurrence: RoutineOccurrence): RoutineOccurrence {
  return { ...occurrence, doneSteps: occurrence.steps.filter(step => step.completed_at).length, totalSteps: occurrence.steps.length }
}
export function snapshot(routine: Routine, date: string, timezone: string): RoutineOccurrence {
  return summarizeOccurrence({ id: crypto.randomUUID(), routine_id: routine.id, title: routine.title, occurrence_date: date,
    definition: structuredClone(routine), steps: stepsOnDate(routine, date).map(step => ({ ...structuredClone(step), completed_at: null })),
    timezone, completed_at: null, skipped_at: null, started_at: null, version: 1, doneSteps: 0, totalSteps: 0 })
}
export function ensureDemoDay(data: RoutineData, today: string, timezone: string): RoutineData {
  const occurrences = [...data.occurrences]
  for (const routine of data.definitions) {
    if (scheduled(routine, today) && !occurrences.some(item => item.routine_id === routine.id && item.occurrence_date === today)) {
      occurrences.push(snapshot(routine, today, timezone))
    }
  }
  return { ...data, occurrences }
}
export function applyDemoRoutine(data: RoutineData, mutation: RoutineMutation, today: string, timezone: string): RoutineData {
  const { routine, action } = mutation
  const existing = data.definitions.find(item => item.id === routine.id)
  if (existing && existing.version !== routine.version) throw new Error('This routine changed. Refresh and reopen it.')
  let definitions = data.definitions.filter(item => item.id !== routine.id)
  let occurrences = data.occurrences
  if (action === 'delete') occurrences = occurrences.filter(item => item.routine_id !== routine.id)
  else {
    definitions = [...definitions, { ...structuredClone(routine), version: routine.version + 1,
      archived_at: action === 'archive' ? new Date().toISOString() : action === 'restore' ? null : routine.archived_at }]
    if (action === 'save') occurrences = occurrences.filter(item => !(item.routine_id === routine.id && item.occurrence_date === today &&
      !item.started_at && !item.completed_at && !item.skipped_at && item.doneSteps === 0))
  }
  return ensureDemoDay({ definitions, occurrences }, today, timezone)
}
export function applyDemoCompletion(data: RoutineData, mutation: RoutineCompletion, timestamp: string, timezone?: string): RoutineData {
  const current = data.occurrences.find(item => item.id === mutation.occurrence.id)
  if (!current || current.version !== mutation.occurrence.version) throw new Error('This checklist changed. Refresh and reopen it.')
  if (current.occurrence_date > Temporal.Instant.from(timestamp).toZonedDateTimeISO(timezone ?? current.timezone).toPlainDate().toString()) {
    throw new Error('Future checklists are previews. Complete them on their scheduled date.')
  }
  const changed = summarizeOccurrence({ ...current, started_at: current.started_at ?? timestamp, version: current.version + 1, skipped_at: mutation.action === 'skip' ? timestamp : null,
    steps: current.steps.map(step => ({ ...step, completed_at: mutation.action === 'complete' ? step.completed_at ?? timestamp
      : mutation.action === 'step' && step.id === mutation.stepId ? mutation.completed ? timestamp : null : step.completed_at })) })
  changed.completed_at = !changed.skipped_at && changed.totalSteps > 0 && changed.doneSteps === changed.totalSteps ? current.completed_at ?? timestamp : null
  return { ...data, occurrences: data.occurrences.map(item => item.id === changed.id ? changed : item) }
}

type Starter = { key: string; title: string; description: string; category: string; icon: string; days?: number[]; steps: { title: string; instructions?: string; minutes: number; days?: number[] }[] }
export const routineTemplates: Starter[] = [
  { key: 'morning', title: 'Morning routine', description: 'Start gently and choose what matters today.', category: 'Personal', icon: 'sun', steps: [
    { title: 'Drink water', minutes: 1 }, { title: 'Stretch and breathe', minutes: 5 }, { title: 'Choose today’s priorities', minutes: 3 }] },
  { key: 'night', title: 'Nighttime routine', description: 'Make room to wind down.', category: 'Wellness', icon: 'moon', steps: [
    { title: 'Prepare for tomorrow', minutes: 5 }, { title: 'Put screens away', minutes: 1 }, { title: 'Read or reflect', minutes: 10 }] },
  { key: 'skin', title: 'Skincare', description: 'A simple, editable personal care checklist.', category: 'Personal care', icon: 'sparkles', steps: [
    { title: 'Cleanse', minutes: 2 }, { title: 'Moisturize', minutes: 2 }, { title: 'Morning sun protection', minutes: 1 }] },
  { key: 'hair', title: 'Weekly curly hair care', description: 'Sunday wash day, with separate refresh steps during the week. Adapt to your hair and products.', category: 'Hair care', icon: 'droplets', steps: [
    { title: 'Wash and condition', instructions: 'Use your usual wash-day products.', minutes: 15, days: [0] },
    { title: 'Detangle and style', instructions: 'Detangle gently, then apply your preferred styling products.', minutes: 15, days: [0] },
    { title: 'Refresh curls', instructions: 'Lightly dampen and refresh where needed.', minutes: 5, days: [1, 2, 3, 4, 5, 6] },
    { title: 'Protect hair overnight', minutes: 2 }] },
  { key: 'study', title: 'Study routine', description: 'Prepare, focus and capture the next step.', category: 'School', icon: 'book', days: [1, 2, 3, 4, 5], steps: [
    { title: 'Set a study goal', minutes: 3 }, { title: 'Focused study block', minutes: 25 }, { title: 'Summarize and plan next session', minutes: 5 }] },
  { key: 'workout', title: 'Workout routine', description: 'An editable structure for your own training plan.', category: 'Fitness', icon: 'dumbbell', days: [1, 3, 5], steps: [
    { title: 'Warm up', minutes: 5 }, { title: 'Follow your workout plan', minutes: 25 }, { title: 'Cool down', minutes: 5 }] },
  { key: 'reset', title: 'Weekly reset', description: 'Clear a little space for the week ahead.', category: 'Personal', icon: 'reset', days: [0], steps: [
    { title: 'Tidy your space', minutes: 15 }, { title: 'Review the coming week', minutes: 10 }, { title: 'Choose priorities and prepare', minutes: 10 }] },
]
export function fromTemplate(key: string, date: string) {
  const template = routineTemplates.find(item => item.key === key)!
  return { ...newRoutine(date), title: template.title, description: template.description, category: template.category, icon: template.icon,
    schedule_type: template.days ? 'weekly' as const : 'daily' as const, scheduled_days: template.days ?? [...allDays],
    steps: template.steps.map((step, position) => ({ ...newStep(), title: step.title, instructions: step.instructions ?? '',
      estimated_minutes: step.minutes, scheduled_days: step.days ?? [...allDays], position })) }
}
