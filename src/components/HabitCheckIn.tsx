import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import type { Habit, HabitLog, HabitRevision } from '../lib/model'
import { habitDay, weekProgress, type HabitActions } from '../lib/habits'
import { errorMessage } from '../lib/supabase'

export function HabitCheckIn({ habit, date, today, logs, revisions, actions }: {
  habit: Habit; date: string; today: string; logs: HabitLog[]; revisions: HabitRevision[]; actions: HabitActions;
}) {
  const state = habitDay(habit, date, logs, revisions)
  const [value, setValue] = useState(String(state.value))
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  useEffect(() => { setValue(String(state.value)); setFailure('') }, [habit.id, date, state.log?.version, state.value])
  const rule = state.rule
  if (!rule || !state.active || date > today) return <p className="muted">Check-ins are available on active habit dates through today.</p>
  const weekly = rule.frequency === 'weekly' ? weekProgress(habit, date, logs, revisions, today) : null
  async function save(amount: number) {
    setBusy(true); setFailure('')
    try {
      if (!Number.isFinite(amount) || amount < 0 || amount > 1000000) throw new Error('Enter a value between 0 and 1,000,000.')
      await actions.check({ habit, date, value: amount, version: state.log?.version ?? 0 })
    } catch (error) { setFailure(errorMessage(error)) } finally { setBusy(false) }
  }
  return <div className="habit-check-in" aria-busy={busy}>
    {weekly && <p className="habit-week-progress">{Math.min(weekly.done, weekly.target)} / {weekly.target} days this week{weekly.complete ? ' · Weekly goal reached' : ''}</p>}
    {!state.scheduled && <p className="calendar-hint">Rest day · an optional check-in is welcome. Rest days do not count as missed check-ins.</p>}
    {rule.kind === 'boolean' ? <button type="button" role="checkbox" aria-label={`Complete ${habit.title}`} aria-checked={state.complete}
      className={`button secondary habit-boolean ${state.complete ? 'habit-done' : ''}`} disabled={busy} onClick={() => void save(state.complete ? 0 : 1)}>
      {state.complete && <Check size={16} />}{state.complete ? 'Done · undo' : 'Mark complete'}</button>
      : <form className="habit-value-form" onSubmit={event => { event.preventDefault(); void save(Number(value)) }}>
        <label className="field">{rule.kind === 'duration' ? 'Minutes' : rule.unit || 'Amount'}<input aria-label={`Value for ${habit.title}`} type="number" step="any" min={0} max={1000000} required value={value} disabled={busy} onChange={event => setValue(event.target.value)} /></label>
        <button className="button secondary" disabled={busy}>Save check-in</button>
        <span className="muted habit-target">Target {rule.target} {rule.kind === 'duration' ? 'minutes' : rule.unit || ''}{state.complete ? ' · Reached' : ''}</span>
      </form>}
    {busy && <p role="status" className="muted">Saving check-in…</p>}
    {failure && <p role="alert" className="form-error">{failure}</p>}
  </div>
}
