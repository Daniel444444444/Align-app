import { useState } from 'react'
import type { CalendarEvent, Priority, Task, Workspace } from '../lib/model'
import { localInstant, normalizeEvent, type CalendarMutation } from '../lib/calendar'
import { Modal } from './ui'
import { QuickAddForm } from './Forms'
import { CalendarEditor } from './CalendarEditor'

export function QuickAdd({ workspace, date, add, saveEvent, close }: {
  workspace: Workspace; date: string; add: (title: string, priority: Priority, date: string | null) => Promise<void>
  saveEvent: (mutation: CalendarMutation) => Promise<void>; close: () => void
}) {
  const [mode, setMode] = useState('task'), [busy, setBusy] = useState(false), [taskId, setTaskId] = useState(''), [day, setDay] = useState(date)
  const [editor, setEditor] = useState<CalendarEvent | null>(null), [error, setError] = useState('')
  function event(task?: Task) {
    try {
      const starts_at = localInstant(day, '09:00', workspace.preferences.timezone, true)
      setEditor(normalizeEvent({ id: crypto.randomUUID(), title: task?.title ?? '', category: task?.category ?? '', task_id: task?.id ?? null, starts_at,
        ends_at: new Date(Date.parse(starts_at) + (task?.estimated_minutes ?? 60) * 60000).toISOString(), version: 0 }, workspace.preferences.timezone))
    } catch { setError('Choose a valid calendar date.') }
  }
  if (editor) return <CalendarEditor draft={editor} occurrence={null} workspace={workspace} save={async mutation => {
    await saveEvent(mutation); window.location.hash = 'plan/calendar?date=' + day
  }} close={close} />
  return <Modal title="Quick add" close={() => { if (!busy) close() }}><div className="form-stack">
    <div className="plan-switch" role="group" aria-label="Quick add type">{[['task', 'Task'], ['event', 'Event'], ['block', 'Schedule task']].map(([value, label]) => <button type="button" key={value} className={mode === value ? 'active' : ''} aria-pressed={mode === value} disabled={busy} onClick={() => setMode(value)}>{label}</button>)}</div>
    {mode === 'task' ? <QuickAddForm date={date} save={async (...values) => { setBusy(true); try { await add(...values) } finally { setBusy(false) } }} /> : <>
      <label className="field">Calendar date<input type="date" required value={day} onChange={e => setDay(e.target.value)} /></label>
      {mode === 'block' && <><label className="field">Task to schedule<select value={taskId} onChange={e => setTaskId(e.target.value)}><option value="">Choose a task</option>{workspace.tasks.filter(task => !task.archived_at && !task.completed_at).map(task => <option key={task.id} value={task.id}>{task.title}</option>)}</select></label><p className="calendar-hint">Choose a time on the next screen. This schedules your existing task and keeps its deadline unchanged.</p></>}
      <button className="button primary" disabled={!day || mode === 'block' && !taskId} onClick={() => event(mode === 'block' ? workspace.tasks.find(task => task.id === taskId) : undefined)}>{mode === 'event' ? 'Create event' : 'Choose time block'}</button>
    </>}{error && <p className="form-error" role="alert">{error}</p>}
  </div></Modal>
}
