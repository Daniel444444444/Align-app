import { useId, useState, type FormEvent } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import type { Habit, Routine, RoutineStep } from '../lib/model'
import { allDays, newStep, routineColors, routineIcons, weekdays, type RoutineActions } from '../lib/routines'
import { errorMessage } from '../lib/supabase'
import { Modal } from './ui'

export function DayPicker({ label, value, change }: { label: string; value: number[]; change: (days: number[]) => void }) {
  return <fieldset className="routine-day-picker"><legend>{label}</legend><div>{weekdays.map((day, index) => <label key={day}>
    <input type="checkbox" checked={value.includes(index)} onChange={event => change(event.target.checked ? [...value, index].sort() : value.filter(item => item !== index))} />{day}
  </label>)}</div></fieldset>
}
export function RoutineBuilder({ initial, categories, habits, actions, close, saved }: { initial: Routine; categories: string[]; habits: Habit[]; actions: RoutineActions; close: () => void; saved: () => void }) {
  const [routine, setRoutine] = useState(() => structuredClone(initial))
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const fieldId = useId()
  function change<K extends keyof Routine>(key: K, value: Routine[K]) { setRoutine(current => ({ ...current, [key]: value })) }
  function stepChange(id: string, values: Partial<RoutineStep>) {
    change('steps', routine.steps.map(step => step.id === id ? { ...step, ...values } : step))
  }
  function reorder(index: number, direction: number) {
    const steps = [...routine.steps]
    ;[steps[index], steps[index + direction]] = [steps[index + direction], steps[index]]
    change('steps', steps)
  }
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setFailure('')
    try {
      if (!routine.title.trim()) throw new Error('Enter a routine name.')
      if (!routine.scheduled_days.length) throw new Error('Select at least one scheduled day.')
      if (!routine.steps.length) throw new Error('Add at least one checklist step.')
      if (routine.steps.some(step => !step.title.trim())) throw new Error('Enter a name for every step.')
      if (routine.steps.some(step => !step.scheduled_days.length)) throw new Error('Select at least one day for every step.')
      if (routine.scheduled_days.some(day => !routine.steps.some(step => step.scheduled_days.includes(day)))) throw new Error('Each scheduled day needs at least one checklist step.')
      await actions.save({ action: 'save', routine: { ...routine, title: routine.title.trim(), steps: routine.steps.map((step, position) => ({ ...step, title: step.title.trim(), position })) } })
      saved()
      close()
    } catch (error) { setFailure(errorMessage(error)) } finally { setBusy(false) }
  }
  return <Modal title={initial.version ? 'Edit routine' : 'Create routine'} close={() => { if (!busy) close() }}>
    <form className="form-stack routine-builder" onSubmit={submit}>
      <fieldset disabled={busy} className="routine-form-fields">
        <label className="field">Routine name<input data-initial-focus required maxLength={160} value={routine.title} onChange={event => change('title', event.target.value)} /></label>
        <label className="field">Description<textarea rows={2} maxLength={4000} value={routine.description} onChange={event => change('description', event.target.value)} /></label>
        <label className="field">Category<input list="routine-categories" maxLength={80} value={routine.category} onChange={event => change('category', event.target.value)} /></label>
        <datalist id="routine-categories">{categories.map(category => <option key={category}>{category}</option>)}</datalist>
        <div className="form-grid">
          <div className="field"><label htmlFor={fieldId + '-icon'}>Icon</label><select id={fieldId + '-icon'} value={routine.icon} onChange={event => change('icon', event.target.value)}>{routineIcons.map(icon => <option key={icon}>{icon}</option>)}</select></div>
          <div className="field"><label htmlFor={fieldId + '-color'}>Color</label><select id={fieldId + '-color'} value={routine.color} onChange={event => change('color', event.target.value)}>{routineColors.map(color => <option key={color}>{color}</option>)}</select></div>
        </div>
        <div className="field"><label htmlFor={fieldId + '-schedule'}>Schedule</label><select id={fieldId + '-schedule'} value={routine.schedule_type} onChange={event => {
          const type = event.target.value as Routine['schedule_type']
          setRoutine(current => ({ ...current, schedule_type: type, scheduled_days: type === 'daily' ? [...allDays] : current.scheduled_days }))
        }}><option value="daily">Daily · every day</option><option value="weekly">Weekly · selected weekdays</option></select></div>
        {routine.schedule_type === 'weekly' && <DayPicker label="Scheduled days" value={routine.scheduled_days} change={days => change('scheduled_days', days)} />}
        <div className="form-grid">
          <label className="field">Preferred time<input type="time" value={routine.preferred_time?.slice(0, 5) ?? ''} onChange={event => change('preferred_time', event.target.value || null)} /></label>
          <label className="field">Estimated minutes<input type="number" min={1} max={1440} value={routine.estimated_minutes ?? ''} placeholder="Use step total" onChange={event => change('estimated_minutes', event.target.value ? Number(event.target.value) : null)} /></label>
        </div>
        <p className="calendar-hint">Days and preferred time follow your account timezone. Each scheduled date has its own checklist.</p>
        <div className="panel-heading"><h3>Checklist steps</h3><button type="button" className="text-button" disabled={routine.steps.length >= 100}
          onClick={() => change('steps', [...routine.steps, newStep()])}><Plus size={15} /> Add step</button></div>
        <p className="calendar-hint">Choose the days each step appears. Use different steps for wash day, refresh days, or your own weekly plan.</p>
        <div className="routine-step-editors">{routine.steps.map((step, index) => <section className="routine-step-editor" key={step.id}>
          <div className="routine-step-toolbar"><strong>Step {index + 1}</strong><div>
            <button type="button" className="icon-button" aria-label={`Move step ${index + 1} up`} disabled={index === 0} onClick={() => reorder(index, -1)}><ArrowUp size={16} /></button>
            <button type="button" className="icon-button" aria-label={`Move step ${index + 1} down`} disabled={index === routine.steps.length - 1} onClick={() => reorder(index, 1)}><ArrowDown size={16} /></button>
            <button type="button" className="icon-button" aria-label={`Remove step ${index + 1}`} onClick={() => change('steps', routine.steps.filter(item => item.id !== step.id))}><Trash2 size={16} /></button>
          </div></div>
          <label className="field">Step {index + 1} name<input required maxLength={160} value={step.title} onChange={event => stepChange(step.id, { title: event.target.value })} /></label>
          <label className="field">Step {index + 1} instructions<textarea rows={2} maxLength={4000} value={step.instructions} onChange={event => stepChange(step.id, { instructions: event.target.value })} /></label>
          <label className="field">Step {index + 1} minutes<input type="number" min={1} max={1440} value={step.estimated_minutes ?? ''} onChange={event => stepChange(step.id, { estimated_minutes: event.target.value ? Number(event.target.value) : null })} /></label>
          <div className="field"><label htmlFor={fieldId + step.id}>Step {index + 1} linked habit</label><select id={fieldId + step.id} value={step.habit_id ?? ''} onChange={event => stepChange(step.id, { habit_id: event.target.value || null })}>
            <option value="">No linked habit</option>{habits.filter(h => !h.archived_at || h.id === step.habit_id).map(h => <option key={h.id} value={h.id}>{h.title}{h.archived_at ? ' (archived)' : ''}</option>)}
            {step.habit_id && !habits.some(h => h.id === step.habit_id) && <option value={step.habit_id}>Unavailable habit</option>}
          </select></div>
          {step.habit_id && <p className="calendar-hint">Checking this step meets the linked habit’s target for that date. Unchecking clears its daily value. All linked checklists share that same habit log.</p>}
          <DayPicker label={`Step ${index + 1} days`} value={step.scheduled_days} change={days => stepChange(step.id, { scheduled_days: days })} />
        </section>)}</div>
        <fieldset className="reminder-options"><legend>Reminders</legend>{[[0, 'At preferred time'], [5, '5 min before'], [15, '15 min before'], [30, '30 min before']].map(([minutes, label]) =>
          <label key={minutes} className="check-label"><input type="checkbox" checked={routine.reminder_minutes.includes(Number(minutes))} onChange={event => change('reminder_minutes', event.target.checked
            ? [...routine.reminder_minutes, Number(minutes)] : routine.reminder_minutes.filter(item => item !== minutes))} />{label}</label>)}</fieldset>
        <p className="calendar-hint">Selected offsets override the routine category default in Notifications. With none selected, the category default applies when in-app reminders are enabled. Untimed routines use your chosen routine check-in time.</p>
        {initial.version > 0 && <p className="calendar-hint">Changes update future checklists and today’s unstarted checklist. Started, skipped and historical checklists keep their saved steps.</p>}
      </fieldset>
      {failure && <p role="alert" className="form-error">{failure}</p>}
      <div className="form-actions"><button type="button" className="button secondary" disabled={busy} onClick={close}>Cancel</button>
        <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save routine'}</button></div>
    </form>
  </Modal>
}
