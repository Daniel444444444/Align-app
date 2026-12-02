import { useId, useState, type FormEvent } from 'react'
import { Temporal } from '@js-temporal/polyfill'
import { CalendarClock, Trash2 } from 'lucide-react'
import { addDays, expandEvents, localInstant, localParts, overlaps, type CalendarMutation, type CalendarOccurrence } from '../lib/calendar'
import type { CalendarEvent, Workspace } from '../lib/model'
import { errorMessage } from '../lib/supabase'
import { Modal } from './ui'

// Native time inputs accept at most millisecond precision. Keep finer stored
// precision when the displayed date and time have not changed.
function inputTime(time: string) { return time.replace(/(\.\d{3})\d+$/, '$1') }

function fields(event: CalendarEvent) {
  const start = localParts(event.starts_at, event.timezone)
  const end = localParts(event.ends_at, event.timezone)
  return { event, startDate: event.all_day ? event.start_date! : start.date,
    endDate: event.all_day ? addDays(event.end_date!, -1) : end.date, startTime: inputTime(start.time), endTime: inputTime(end.time) }
}
type Fields = ReturnType<typeof fields>
function record(input: Fields, checkRepeat = true): CalendarEvent {
  const { event, startDate, endDate, startTime, endTime } = input
  const savedStart = localParts(event.starts_at, event.timezone)
  const savedEnd = localParts(event.ends_at, event.timezone)
  const starts_at = !event.all_day && startDate === savedStart.date && startTime === inputTime(savedStart.time)
    ? event.starts_at : localInstant(startDate, event.all_day ? '00:00' : startTime, event.timezone, !event.all_day)
  const ends_at = !event.all_day && endDate === savedEnd.date && endTime === inputTime(savedEnd.time)
    ? event.ends_at : localInstant(event.all_day ? addDays(endDate, 1) : endDate, event.all_day ? '00:00' : endTime, event.timezone, !event.all_day)
  if (!event.title.trim()) throw new Error('Enter an event title.')
  if (Temporal.Instant.compare(ends_at, starts_at) <= 0) throw new Error('The end must be after the start.')
  if (checkRepeat && event.recurrence_until && event.recurrence_until < startDate) throw new Error('The repeat end must be on or after the first date.')
  return { ...event, title: event.title.trim(), category: event.category.trim(), starts_at, ends_at,
    start_date: event.all_day ? startDate : null, end_date: event.all_day ? addDays(endDate, 1) : null }
}

export function CalendarEditor({ draft, occurrence, workspace, save, close }: {
  draft: CalendarEvent; occurrence: CalendarOccurrence | null; workspace: Workspace;
  save: (mutation: CalendarMutation) => Promise<void>; close: () => void;
}) {
  const master = workspace.events.find((event) => event.id === draft.id)
  const recurring = Boolean(master?.recurrence_rule)
  const [scope, setScope] = useState<'series' | 'occurrence'>(recurring ? 'occurrence' : 'series')
  const [input, setInput] = useState(() => fields(draft))
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const [allow, setAllow] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const categoryId = useId()
  const notesId = useId()
  function change<K extends keyof CalendarEvent>(key: K, value: CalendarEvent[K]) {
    setInput((current) => ({ ...current, event: { ...current.event, [key]: value } }))
    setAllow(false)
  }
  function timeField(key: 'startDate' | 'endDate' | 'startTime' | 'endTime', value: string) {
    setInput((current) => ({ ...current, [key]: value }))
    setAllow(false)
  }
  let conflicts: CalendarOccurrence[] = []
  try {
    let candidate = record(input, scope === 'series')
    if (candidate.all_day) candidate = { ...candidate,
      starts_at: localInstant(candidate.start_date!, '00:00', workspace.preferences.timezone),
      ends_at: localInstant(candidate.end_date!, '00:00', workspace.preferences.timezone) }
    conflicts = expandEvents(workspace.events, addDays(input.startDate, -2), addDays(input.endDate, 3), workspace.preferences.timezone)
      .filter((event) => !(event.root_id === draft.id && (scope === 'series' || event.original_date === occurrence?.original_date)) && overlaps(candidate, event))
  } catch { /* Show validation errors when the user submits an unfinished form. */ }

  async function submit(event: FormEvent) {
    event.preventDefault()
    await commit('save')
  }
  async function commit(action: 'save' | 'delete') {
    setBusy(true); setFailure('')
    try {
      const event = action === 'save' ? record(input, scope === 'series') : scope === 'series' ? master ?? draft : draft
      if (action === 'save' && conflicts.length && !allow) throw new Error('This time overlaps another event. Review the conflict and allow overlaps to save anyway.')
      await save({ action, event: { ...event, id: draft.id, version: master?.version ?? 0 },
        scope, originalDate: scope === 'occurrence' ? occurrence?.original_date ?? null : null, allowConflicts: allow })
      close()
    } catch (error) { setFailure(errorMessage(error)) } finally { setBusy(false) }
  }

  function chooseTask(id: string) {
    const task = workspace.tasks.find((item) => item.id === id)
    change('task_id', id || null)
    if (task) {
      setInput((current) => {
        let next = { ...current, event: { ...current.event, title: current.event.title || task.title, category: current.event.category || task.category } }
        try {
          const start = localInstant(current.startDate, current.startTime, current.event.timezone, true)
          const end = localParts(new Date(Date.parse(start) + (task.estimated_minutes ?? 60) * 60000).toISOString(), current.event.timezone)
          next = { ...next, endDate: end.date, endTime: end.time }
        } catch { /* Keep incomplete date/time input editable. */ }
        return next
      })
    }
  }
  function freeSlot() {
    setFailure('')
    try {
      const { event, startDate } = input
      const task = workspace.tasks.find((item) => item.id === event.task_id)
      const duration = (task?.estimated_minutes ?? 60) * 60000
      const existing = expandEvents(workspace.events, addDays(startDate, -2),
        addDays(startDate, Math.ceil(duration / 86400000) + 2), workspace.preferences.timezone)
        .filter((item) => !(item.root_id === draft.id && (scope === 'series' || item.original_date === occurrence?.original_date)))
      const [hours, minutes, seconds = 0] = input.startTime.split(':').map(Number)
      for (let slot = Math.ceil((hours * 60 + minutes + seconds / 60) / 15) * 15; slot < 1440; slot += 15) {
        const time = String(Math.floor(slot / 60)).padStart(2, '0') + ':' + String(slot % 60).padStart(2, '0')
        let starts_at: string
        try { starts_at = localInstant(startDate, time, event.timezone, true) } catch { continue }
        const ends_at = new Date(Date.parse(starts_at) + duration).toISOString()
        if (!existing.some((item) => overlaps({ starts_at, ends_at }, item))) {
          const end = localParts(ends_at, event.timezone)
          setInput((current) => ({ ...current, startTime: time, endTime: end.time, endDate: end.date, event: { ...current.event, all_day: false } }))
          setAllow(false)
          return
        }
      }
      throw new Error('No free slot was found after this start time. Choose another date or an earlier start.')
    } catch (error) { setFailure(errorMessage(error)) }
  }
  return <Modal title={master ? 'Edit calendar event' : 'New calendar event'} close={() => { if (!busy) close() }}>
    <form className="form-stack calendar-editor" onSubmit={submit}>
      {recurring && <div className="field"><label htmlFor="event-scope">Edit</label><select id="event-scope" value={scope} disabled={busy}
        onChange={(event) => {
          const next = event.target.value as typeof scope
          setScope(next); setInput(fields(next === 'series' ? master! : draft)); setAllow(false); setFailure('')
        }}><option value="occurrence">This occurrence</option><option value="series">Entire series (resets occurrence edits)</option></select></div>}
      <label className="field">Event title<input data-initial-focus required maxLength={160} value={input.event.title}
        onChange={(event) => change('title', event.target.value)} placeholder="What’s on your calendar?" /></label>
      <div className="field"><label htmlFor="event-task">Linked task</label><select id="event-task" value={input.event.task_id ?? ''} onChange={(event) => chooseTask(event.target.value)}>
        <option value="">No linked task</option>{workspace.tasks.filter((task) => !task.archived_at || task.id === input.event.task_id).map((task) =>
          <option key={task.id} value={task.id}>{task.title}{task.completed_at ? ' · Completed' : ''}</option>)}
      </select></div>
      {input.event.task_id && <p className="calendar-hint">This block schedules the original task. Its deadline stays separate.
        {input.event.recurrence_rule && ' Each recurring block links to this same task.'}</p>}
      <label className="check-label"><input type="checkbox" checked={input.event.all_day} onChange={(event) => change('all_day', event.target.checked)} /> All-day event</label>
      <div className="form-grid">
        <label className="field">Start date<input type="date" required value={input.startDate} onChange={(event) => timeField('startDate', event.target.value)} /></label>
        <label className="field">End date<input type="date" required value={input.endDate} onChange={(event) => timeField('endDate', event.target.value)} /></label>
        {!input.event.all_day && <>
          <label className="field">Start time<input type="time" step="any" required value={input.startTime} onChange={(event) => timeField('startTime', event.target.value)} /></label>
          <label className="field">End time<input type="time" step="any" required value={input.endTime} onChange={(event) => timeField('endTime', event.target.value)} /></label>
        </>}
      </div>
      <p className="calendar-hint">Start date and End date describe one occurrence. For a repeating time slot, keep them on the same date and use Repeat until below for the last repeat day.</p>
      {input.event.recurrence_rule && input.endDate > input.startDate && <div className="calendar-conflicts">
        <strong>Each repeat currently spans multiple dates.</strong>
        <p>Every occurrence lasts from its Start date to its End date. Repeating a long event can make its occurrences overlap.</p>
        <button type="button" className="text-button" onClick={() => timeField('endDate', input.startDate)}>End each occurrence on its start date</button>
      </div>}
      <label className="field">Event timezone<input required maxLength={80} value={input.event.timezone} onChange={(event) => change('timezone', event.target.value)} /></label>
      {!input.event.all_day && <button type="button" className="text-button" onClick={freeSlot}><CalendarClock size={16} /> Find a free slot after this time</button>}
      <div className="form-grid">
        <label className="field">Category<input list={categoryId} maxLength={80} value={input.event.category} onChange={(event) => change('category', event.target.value)} /></label>
        <datalist id={categoryId}>{workspace.categories.map((item) => <option key={item} value={item} />)}</datalist>
        <label className="field">Location<input maxLength={300} value={input.event.location} onChange={(event) => change('location', event.target.value)} /></label>
      </div>
      <div className="field"><label htmlFor={notesId}>Notes</label><textarea id={notesId} rows={3} maxLength={10000} value={input.event.notes} onChange={(event) => change('notes', event.target.value)} /></div>
      {scope === 'series' && <>
        <div className="field"><label htmlFor="event-repeat">Repeat event</label><select id="event-repeat" value={input.event.recurrence_rule ?? ''} onChange={(event) => change('recurrence_rule', (event.target.value || null) as CalendarEvent['recurrence_rule'])}>
          <option value="">Does not repeat</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option>
        </select></div>
        {input.event.recurrence_rule && <label className="field">Repeat until (optional)<input type="date" value={input.event.recurrence_until ?? ''}
          onChange={(event) => change('recurrence_until', event.target.value || null)} /></label>}
        {input.event.recurrence_rule && <p className="calendar-hint">Repeat until is the last date an occurrence can start. Leave it empty to keep repeating.</p>}
      </>}
      {input.event.recurrence_rule && <p className="calendar-hint">Repeats follow the event’s local time. Skipped daylight-saving times shift forward; repeated hours use the later offset.</p>}
      <fieldset className="reminder-options"><legend>Reminders</legend>{[[0, 'At start'], [5, '5 min'], [15, '15 min'], [30, '30 min'], [60, '1 hour'], [1440, '1 day']].map(([minutes, label]) =>
        <label key={minutes} className="check-label"><input type="checkbox" checked={input.event.reminder_minutes.includes(Number(minutes))}
          onChange={(event) => change('reminder_minutes', event.target.checked ? [...input.event.reminder_minutes, Number(minutes)] : input.event.reminder_minutes.filter((item) => item !== minutes))} />{label}</label>)}</fieldset>
      <p className="calendar-hint">Selected offsets override the calendar or Focus category default in Notifications. With none selected, the category default applies when in-app reminders are enabled. Quiet hours can defer an alert; expired events are not announced late.</p>
      {conflicts.length > 0 && <div className="calendar-conflicts"><strong>Overlapping events</strong><ul>{conflicts.map((event) => <li key={event.key}>{event.title}</li>)}</ul></div>}
      {(conflicts.length > 0 || failure.toLowerCase().includes('overlap')) && <label className="check-label"><input type="checkbox" checked={allow} onChange={(event) => setAllow(event.target.checked)} /> Allow these overlapping events</label>}
      {failure && <p className="form-error" role="alert">{failure}</p>}
      <div className="form-actions">
        {master && <button type="button" className="text-button" disabled={busy} onClick={() => setDeleting(true)}><Trash2 size={15} /> Delete</button>}
        <button className="button primary ml-auto" disabled={busy}>{busy ? 'Saving…' : 'Save event'}</button>
      </div>
      {deleting && <div className="delete-event-confirm"><p>Delete {scope === 'occurrence' ? 'this occurrence' : 'this event and its recurring occurrences'}?</p>
        <div className="form-actions"><button type="button" className="button secondary" disabled={busy} onClick={() => setDeleting(false)}>Keep event</button>
          <button type="button" className="button danger-button" disabled={busy} onClick={() => void commit('delete')}>Confirm delete</button></div></div>}
    </form>
  </Modal>
}
