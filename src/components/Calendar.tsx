import { useEffect, useRef, useState, type DragEvent } from 'react'
import { CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, MapPin, Plus, Repeat2 } from 'lucide-react'
import { addDays, addMonths, calendarRange, dateSpan, eventColor, eventsOnDay, expandEvents, layoutDay, localInstant, moveOccurrence, normalizeEvent, overlaps,
  type CalendarMutation, type CalendarOccurrence, type CalendarView } from '../lib/calendar'
import { dateKey, eventTime, type CalendarEvent, type Workspace } from '../lib/model'
import { errorMessage } from '../lib/supabase'
import { CalendarEditor } from './CalendarEditor'
import { Empty } from './ui'

function labelDate(date: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('en', { ...options, timeZone: 'UTC' }).format(new Date(date + 'T12:00:00Z'))
}
export function CalendarScreen({ workspace, now, initialDate, initialTaskId, save, onDateChange }: {
  workspace: Workspace; now: Date; initialDate?: string; initialTaskId?: string; save: (mutation: CalendarMutation) => Promise<void>;
  onDateChange: (date: string) => void;
}) {
  const timezone = workspace.preferences.timezone
  const today = dateKey(now, timezone)
  const [focus, setFocusState] = useState(initialDate ?? today)
  function setFocus(date: string) { setFocusState(date); onDateChange(date) }
  const [view, setView] = useState<CalendarView>(() => matchMedia('(max-width: 760px)').matches ? 'Agenda' : 'Week')
  const [filter, setFilter] = useState('')
  const [editor, setEditor] = useState<{ draft: CalendarEvent; occurrence: CalendarOccurrence | null } | null>(() => {
    const query = new URLSearchParams(window.location.hash.split('?')[1]), focusMinutes = Number(query.get('focus'))
    const task = workspace.tasks.find(item => item.id === initialTaskId)
    if (query.has('focus') && Number.isInteger(focusMinutes) && focusMinutes >= 1 && focusMinutes <= 240) {
      const goal = workspace.goals.find(g => g.id === query.get('goal'))
      try { const starts_at = localInstant(initialDate ?? today, '09:00', timezone, true)
        return { occurrence: null, draft: normalizeEvent({ id: crypto.randomUUID(), title: `Focus${task ? ' · ' + task.title : goal ? ' · ' + goal.title : ''}`, category: 'Focus', starts_at, ends_at: new Date(Date.parse(starts_at) + focusMinutes * 60000).toISOString(), task_id: task?.id ?? null, version: 0 }, timezone) }
      } catch { return null }
    }
    if (!task) {
      const query = new URLSearchParams(window.location.hash.split('?')[1])
      const root = workspace.events.find(event => event.id === query.get('event'))
      const occurrence = root && expandEvents(workspace.events, initialDate ?? today, addDays(initialDate ?? today, 1), timezone)
        .find(event => event.root_id === root.id && (!query.get('occurrence') || event.original_date === query.get('occurrence')))
      return root && occurrence ? { occurrence, draft: { ...occurrence, id: root.id, version: root.version, series_id: null, occurrence_date: null,
        recurrence_rule: root.recurrence_rule, recurrence_until: root.recurrence_until } } : null
    }
    try {
      const starts_at = localInstant(initialDate ?? today, '09:00', timezone, true)
      return { occurrence: null, draft: normalizeEvent({ id: crypto.randomUUID(), title: task.title, category: task.category,
        starts_at, ends_at: new Date(Date.parse(starts_at) + (task.estimated_minutes ?? 60) * 60000).toISOString(), timezone, task_id: task.id, version: 0 }) }
    } catch { return null }
  })
  const [failure, setFailure] = useState('')
  const timeline = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const query = new URLSearchParams(window.location.hash.split('?')[1])
    if (!initialTaskId && !query.has('event') && !query.has('focus')) return
    query.delete('focus')
    query.delete('goal')
    query.delete('task')
    query.delete('event')
    query.delete('occurrence')
    window.history.replaceState(null, '', '#plan/calendar' + (query.size ? '?' + query.toString() : ''))
  }, [initialTaskId])
  useEffect(() => {
    if (timeline.current) timeline.current.scrollTop = 8 * 54
  }, [focus, view])
  const range = calendarRange(focus, view)
  const dates = dateSpan(range.from, range.to)
  const expanded = expandEvents(workspace.events, range.from, range.to, timezone)
  const events = expanded.filter((event) => !filter || event.category === filter)
  const conflicts = new Set<string>()
  for (let i = 0; i < expanded.length; i++) {
    for (let j = i + 1; j < expanded.length; j++) {
      if (overlaps(expanded[i], expanded[j])) { conflicts.add(expanded[i].key); conflicts.add(expanded[j].key) }
    }
  }
  const categories = [...new Set([...workspace.categories, ...workspace.events.map((event) => event.category)].filter(Boolean))].sort()
  function open(occurrence: CalendarOccurrence, moved?: CalendarEvent) {
    const master = workspace.events.find((event) => event.id === occurrence.root_id)!
    setEditor({ occurrence, draft: { ...(moved ?? occurrence), id: master.id, version: master.version,
      series_id: null, occurrence_date: null, cancelled: false, recurrence_rule: master.recurrence_rule, recurrence_until: master.recurrence_until } })
    setFailure('')
  }
  function create(date: string, time = '09:00') {
    try {
      const starts_at = localInstant(date, time, timezone, true)
      setEditor({ occurrence: null, draft: normalizeEvent({
        id: crypto.randomUUID(), title: '', category: '', starts_at,
        ends_at: new Date(Date.parse(starts_at) + 3600000).toISOString(), timezone, version: 0,
      }) })
      setFailure('')
    } catch (error) { setFailure(errorMessage(error)) }
  }
  function navigate(direction: number) {
    setFocus(view === 'Month' ? addMonths(focus, direction) : addDays(focus, direction * (view === 'Day' ? 1 : 7)))
  }
  function drop(event: DragEvent, date: string, time = '09:00') {
    event.preventDefault()
    const key = event.dataTransfer.getData('application/x-align-event')
    const occurrence = expanded.find((item) => item.key === key)
    if (!occurrence) return
    try { open(occurrence, moveOccurrence(occurrence, date, time, timezone)); setFailure('') }
    catch (error) { setFailure(errorMessage(error)) }
  }
  function eventButton(event: CalendarOccurrence, compact = false) {
    const task = workspace.tasks.find((item) => item.id === event.task_id)
    const done = Boolean(task?.completed_at)
    return <button key={event.key} className={`calendar-event calendar-color-${eventColor(event.category)} ${compact ? 'compact' : ''} ${done ? 'task-block-done' : ''}`}
      aria-label={`Edit event ${event.title}, ${event.all_day ? event.start_date + ' all day' : dateKey(new Date(event.starts_at), timezone) + ' ' + eventTime(event.starts_at, timezone)}`}
      draggable onDragStart={(drag) => { drag.dataTransfer.setData('application/x-align-event', event.key); drag.dataTransfer.effectAllowed = 'move' }}
      onClick={() => open(event)}>
      <span className="calendar-event-title">{done && <Check size={13} />}{event.title}</span>
      {!compact && <small>{event.all_day ? 'All day' : new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit', timeZone: timezone, timeZoneName: 'short' }).format(new Date(event.starts_at)) +
        ' – ' + new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit', timeZone: timezone, timeZoneName: 'short' }).format(new Date(event.ends_at))}</small>}
      {!compact && event.location && <small><MapPin size={11} />{event.location}</small>}
      <span className="calendar-event-tags">
        {event.recurrence_rule || event.series_id ? <Repeat2 size={11} aria-label="Recurring event" /> : null}
        {event.task_id && <span>{done ? 'Task complete' : 'Task block'}</span>}
        {conflicts.has(event.key) && <span className="overlap-label">Overlap</span>}
      </span>
    </button>
  }
  return <>
    <section className="welcome task-page-heading">
      <div><p className="date-label">Plan / Calendar</p><h1>Calendar<span className="greeting-period">.</span></h1>
        <p className="muted">Give your plans a little room.</p></div>
      <button className="button primary" onClick={() => create(focus)}><Plus size={17} /> New event</button>
    </section>
    <section className="card calendar-board">
      <div className="calendar-toolbar">
        <div className="calendar-navigation">
          <button className="button secondary" onClick={() => setFocus(today)}>Today</button>
          <button className="icon-button" aria-label="Previous calendar period" onClick={() => navigate(-1)}><ChevronLeft size={18} /></button>
          <button className="icon-button" aria-label="Next calendar period" onClick={() => navigate(1)}><ChevronRight size={18} /></button>
          <h2>{view === 'Day' ? labelDate(focus, { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' })
            : view === 'Month' ? labelDate(focus, { month: 'long', year: 'numeric' })
            : `${labelDate(range.from, { month: 'short', day: 'numeric' })} – ${labelDate(addDays(range.to, -1), { month: 'short', day: 'numeric', year: 'numeric' })}`}</h2>
        </div>
        <div className="segmented" role="group" aria-label="Calendar view">{(['Day', 'Week', 'Month', 'Agenda'] as const).map((item) =>
          <button key={item} aria-pressed={view === item} className={view === item ? 'selected' : ''} onClick={() => setView(item)}>{item}</button>)}</div>
      </div>
      <div className="calendar-options">
        <span><Clock3 size={14} />{timezone}</span>
        <label>Jump to date<input aria-label="Calendar date" type="date" value={focus} onChange={(event) => { if (event.target.value) setFocus(event.target.value) }} /></label>
        <select aria-label="Calendar category" value={filter} onChange={(event) => setFilter(event.target.value)}>
          <option value="">All categories</option>{categories.map((category) => <option key={category}>{category}</option>)}
        </select>
      </div>
      {failure && <p className="form-error" role="alert">{failure}</p>}
      {conflicts.size > 0 && <p className="calendar-overlap-notice">{conflicts.size} events overlap in this view.</p>}
      {view === 'Month' ? <>
        <div className="calendar-weekdays">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => <span key={day}>{day}</span>)}</div>
        <div className="calendar-month">{dates.map((date) => {
          const dayEvents = eventsOnDay(events, date, timezone)
          return <div className={`calendar-day-cell ${date.slice(0, 7) !== focus.slice(0, 7) ? 'outside-month' : ''}`}
            key={date} onDragOver={(event) => event.preventDefault()} onDrop={(event) => drop(event, date)}>
            <button className={`month-date ${date === today ? 'is-today' : ''}`} aria-label={`Open ${date}`}
              onClick={() => { setFocus(date); setView(matchMedia('(max-width: 760px)').matches ? 'Agenda' : 'Day') }}>{Number(date.slice(-2))}</button>
            <div className="month-events">{dayEvents.slice(0, 3).map((event) => eventButton(event, true))}</div>
            {dayEvents.length > 3 && <button className="month-more" onClick={() => { setFocus(date); setView('Agenda') }}>+{dayEvents.length - 3} more</button>}
            <button className="month-add" aria-label={`Add event on ${date}`} onClick={() => create(date)}><Plus size={13} /></button>
          </div>
        })}</div>
      </> : view === 'Agenda' ? <div className="calendar-agenda">
        {dates.map((date) => <section key={date} className="agenda-day">
          <div className="agenda-date"><strong className={date === today ? 'is-today' : ''}>{Number(date.slice(-2))}</strong>
            <span>{labelDate(date, { weekday: 'short', month: 'short' })}</span>
            <button className="icon-button" aria-label={`Add event on ${date}`} onClick={() => create(date)}><Plus size={15} /></button></div>
          <div className="agenda-events">{eventsOnDay(events, date, timezone).length
            ? eventsOnDay(events, date, timezone).map((event) => eventButton(event))
            : <Empty>No events planned.</Empty>}</div>
        </section>)}
      </div> : <div className="calendar-timeline-scroll" ref={timeline}>
        <div className={`calendar-timeline ${view === 'Day' ? 'single-day' : ''}`}>
          <div className="timeline-corner"><CalendarDays size={16} /></div>
          {dates.map((date) => <div key={date} className="timeline-date"><span>{labelDate(date, { weekday: 'short' })}</span>
            <strong className={date === today ? 'is-today' : ''}>{Number(date.slice(-2))}</strong></div>)}
          <div className="timeline-all-label">All day</div>
          {dates.map((date) => <div className="timeline-all-day" key={date} onDragOver={(event) => event.preventDefault()} onDrop={(event) => drop(event, date)}>
            {eventsOnDay(events, date, timezone).filter((event) => event.all_day).map((event) => eventButton(event, true))}</div>)}
          <div className="timeline-hour-labels">{Array.from({ length: 24 }, (_, hour) =>
            <span key={hour}>{hour === 0 ? '12 AM' : hour < 12 ? `${hour} AM` : hour === 12 ? '12 PM' : `${hour - 12} PM`}</span>)}</div>
          {dates.map((date) => <div className="timeline-day" key={date}>
            {Array.from({ length: 24 }, (_, hour) => <button className="timeline-slot" key={hour} aria-label={`Add event ${date} at ${String(hour).padStart(2, '0')}:00`}
              onClick={() => create(date, String(hour).padStart(2, '0') + ':00')} onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => drop(event, date, String(hour).padStart(2, '0') + ':00')} />)}
            <div className="timeline-blocks">{layoutDay(events, date, timezone).map(({ event, top, bottom, lane, lanes }) =>
              <div className="timeline-block" key={event.key}
                style={{ top: top * 0.9, height: Math.max(27, (bottom - top) * 0.9),
                  left: `${100 * lane / lanes}%`, width: `${100 / lanes}%` }}>{eventButton(event)}</div>)}</div>
          </div>)}
        </div>
      </div>}
      <p className="calendar-footer">Tap an event to edit or move it. Desktop events can be dragged to another day or hour, then reviewed before saving.</p>
    </section>
    {editor && <CalendarEditor draft={editor.draft} occurrence={editor.occurrence} workspace={workspace} save={save} close={() => setEditor(null)} />}
  </>
}
