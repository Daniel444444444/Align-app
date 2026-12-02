import { useId, useState, type FormEvent } from 'react'
import { BookOpen, ChevronLeft, ChevronRight, Droplets, Dumbbell, Moon, Plus, RotateCcw, Sparkles, Sun } from 'lucide-react'
import type { Habit, Workspace } from '../lib/model'
import { dateKey, displayDate } from '../lib/model'
import { addHabitDays, habitDates, habitDay, habitRule, habitStats, habitWeek, newHabit, ruleEffectiveDate, weekProgress, type HabitActions } from '../lib/habits'
import { routineColors, routineIcons, weekdays } from '../lib/routines'
import { errorMessage } from '../lib/supabase'
import { Empty, Modal } from './ui'
import { DayPicker } from './RoutineBuilder'
import { HabitCheckIn } from './HabitCheckIn'

const icons = { sun: Sun, moon: Moon, sparkles: Sparkles, droplets: Droplets, book: BookOpen, dumbbell: Dumbbell, reset: RotateCcw }
function HabitIcon({ habit }: { habit: Habit }) {
  const Icon = icons[habit.icon as keyof typeof icons] ?? Sparkles
  return <span className={`icon-tile ${routineColors.includes(habit.color) ? habit.color : 'violet'}`}><Icon size={18} /></span>
}
function HabitForm({ initial, workspace, today, actions, close }: { initial: Habit; workspace: Workspace; today: string; actions: HabitActions; close: () => void }) {
  const [habit, setHabit] = useState(() => structuredClone(initial)), [failure, setFailure] = useState(''), [busy, setBusy] = useState(false)
  const id = useId()
  function change<K extends keyof Habit>(key: K, value: Habit[K]) { setHabit(h => ({ ...h, [key]: value })) }
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setFailure('')
    try {
      if (!habit.title.trim()) throw new Error('Enter a habit name.')
      if (!habit.scheduled_days.length) throw new Error('Select at least one scheduled day.')
      if (habit.frequency === 'weekly' && (!habit.sessions_per_week || habit.sessions_per_week > habit.scheduled_days.length)) throw new Error('Weekly target must fit the selected days.')
      await actions.save({ action: 'save', habit: { ...habit, title: habit.title.trim(), category: habit.category.trim(), target: habit.kind === 'boolean' ? 1 : habit.target } }); close()
    } catch (error) { setFailure(errorMessage(error)) } finally { setBusy(false) }
  }
  const effective = ruleEffectiveDate(initial.version ? habitRule(initial, today, workspace.habitRevisions) ?? initial : undefined, habit, today)
  return <Modal title={initial.version ? 'Edit habit' : 'Create habit'} close={() => { if (!busy) close() }}><form className="form-stack" onSubmit={submit}>
    <fieldset disabled={busy} className="routine-form-fields">
      <label className="field">Habit name<input data-initial-focus required maxLength={160} value={habit.title} onChange={e => change('title', e.target.value)} /></label>
      <label className="field">Category<input maxLength={80} value={habit.category} onChange={e => change('category', e.target.value)} /></label>
      <div className="form-grid"><div className="field"><label htmlFor={id + 'icon'}>Icon</label><select id={id + 'icon'} value={habit.icon} onChange={e => change('icon', e.target.value)}>{routineIcons.map(icon => <option key={icon}>{icon}</option>)}</select></div>
        <div className="field"><label htmlFor={id + 'color'}>Color</label><select id={id + 'color'} value={habit.color} onChange={e => change('color', e.target.value)}>{routineColors.map(color => <option key={color}>{color}</option>)}</select></div></div>
      <div className="field"><label htmlFor={id + 'kind'}>Habit type</label><select id={id + 'kind'} value={habit.kind} onChange={e => {
        const kind = e.target.value as Habit['kind']
        setHabit(h => ({ ...h, kind, unit: kind === 'duration' ? 'minutes' : kind === 'boolean' || h.kind === 'duration' ? null : h.unit }))
      }}><option value="boolean">Yes / no</option><option value="number">Numerical amount</option><option value="duration">Duration in minutes</option></select></div>
      {habit.kind !== 'boolean' && <div className="form-grid"><label className="field">Target per check-in day<input type="number" step="any" min={0.001} max={1000000} required value={habit.target} onChange={e => change('target', Number(e.target.value))} /></label>
        {habit.kind === 'number' && <label className="field">Unit<input maxLength={40} value={habit.unit ?? ''} placeholder="glasses, pages…" onChange={e => change('unit', e.target.value || null)} /></label>}</div>}
      <div className="field"><label htmlFor={id + 'frequency'}>Frequency</label><select id={id + 'frequency'} value={habit.frequency} onChange={e => {
        const frequency = e.target.value as Habit['frequency']
        setHabit(h => ({ ...h, frequency, scheduled_days: frequency === 'daily' ? [0, 1, 2, 3, 4, 5, 6] : h.scheduled_days,
          sessions_per_week: frequency === 'weekly' ? h.sessions_per_week ?? Math.min(4, h.scheduled_days.length) : null }))
      }}><option value="daily">Daily · every day</option><option value="custom">Custom · selected weekdays</option><option value="weekly">Weekly · target days per week</option></select></div>
      {habit.frequency !== 'daily' && <DayPicker label="Scheduled days · unchecked days are rest days" value={habit.scheduled_days} change={days => change('scheduled_days', days)} />}
      {habit.frequency === 'weekly' && <><label className="field">Weekly target (days)<input type="number" min={1} max={habit.scheduled_days.length || 7} required value={habit.sessions_per_week ?? 4} onChange={e => change('sessions_per_week', Number(e.target.value))} /></label>
        <p className="calendar-hint">Meet the amount target on this many separate days in a Monday–Sunday week. Four completed days meets a four-day target; every day is not required. A partial first week is capped at the available scheduled days.</p></>}
      <p className="calendar-hint">Rest days do not break daily streaks. Optional rest-day check-ins can contribute to a weekly target.</p>
      {initial.version > 0 && <p className="calendar-hint">Name and appearance save now. Tracking rule changes start {displayDate(effective)}. Weekly rule changes start next Monday; other changes start tomorrow. Earlier statistics keep their saved rules.</p>}
    </fieldset>
    {failure && <p role="alert" className="form-error">{failure}</p>}
    <div className="form-actions"><button type="button" className="button secondary" disabled={busy} onClick={close}>Cancel</button><button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save habit'}</button></div>
  </form></Modal>
}

export function HabitsScreen({ workspace, now, actions }: { workspace: Workspace; now: Date; actions: HabitActions }) {
  const today = dateKey(now, workspace.preferences.timezone)
  const [week, setWeek] = useState(habitWeek(today)), [editor, setEditor] = useState<Habit | null>(null), [archived, setArchived] = useState(false), [query, setQuery] = useState('')
  const [detailId, setDetailId] = useState<string | null>(() => new URLSearchParams(location.hash.split('?')[1]).get('habit')), [checkDate, setCheckDate] = useState(() => { const date = new URLSearchParams(location.hash.split('?')[1]).get('date'); if (!date || date > today) return today; try { return addHabitDays(date, 0) } catch { return today } }), [deleting, setDeleting] = useState(false), [failure, setFailure] = useState(''), [busy, setBusy] = useState(false)
  const days = habitDates(week, addHabitDays(week, 7))
  const habits = workspace.habits.filter(h => Boolean(h.archived_at) === archived && `${h.title} ${h.category}`.toLowerCase().includes(query.toLowerCase()))
  const selected = workspace.habits.find(h => h.id === detailId)
  async function mutate(action: 'archive' | 'restore' | 'delete') {
    if (!selected) return
    setBusy(true); setFailure('')
    try { await actions.save({ action, habit: selected }); if (action === 'delete') { setDetailId(null); setDeleting(false) } }
    catch (error) { setFailure(errorMessage(error)) } finally { setBusy(false) }
  }
  function open(habit: Habit, date = today) { setDetailId(habit.id); setCheckDate(date); setFailure('') }
  const stats = selected ? habitStats(selected, workspace.habitLogs, workspace.habitRevisions, today) : null
  const history = selected ? workspace.habitLogs.filter(l => l.habit_id === selected.id).sort((a, b) => b.log_date.localeCompare(a.log_date)) : []
  return <>
    <section className="welcome task-page-heading routine-page-heading"><div><p className="date-label">Goals / Habits</p><h1>Habits<span className="greeting-period">.</span></h1><p className="muted">Small actions, at your own rhythm.</p></div>
      <button className="button primary" onClick={() => setEditor(newHabit(today))}><Plus size={17} /> New habit</button></section>
    <div className="routine-library-controls"><input type="search" aria-label="Search habits" placeholder="Search habits or categories" value={query} onChange={e => setQuery(e.target.value)} />
      <button className="button secondary" aria-pressed={archived} onClick={() => setArchived(!archived)}>{archived ? 'Show active habits' : 'Show archived habits'}</button></div>
    <section className="card panel habit-grid-panel"><div className="habit-week-toolbar"><button className="icon-button" aria-label="Previous habit week" onClick={() => setWeek(addHabitDays(week, -7))}><ChevronLeft size={18} /></button>
      <strong>{displayDate(week)} – {displayDate(addHabitDays(week, 6))}</strong><button className="icon-button" aria-label="Next habit week" onClick={() => setWeek(addHabitDays(week, 7))}><ChevronRight size={18} /></button>
      <button className="button secondary" onClick={() => setWeek(habitWeek(today))}>This week</button><small className="muted">{workspace.preferences.timezone}</small></div>
      {habits.length ? <div className="habit-grid-scroll"><div className="habit-grid" role="table" aria-label="Weekly habit completion">
        <div className="habit-grid-row" role="row"><span role="columnheader">Habit</span>{days.map(day => <span role="columnheader" key={day}>{weekdays[new Date(day + 'T12:00:00Z').getUTCDay()]}<small>{Number(day.slice(-2))}</small></span>)}</div>
        {habits.map(habit => <div className="habit-grid-row" role="row" key={habit.id}><div role="cell"><button className="habit-grid-name" onClick={() => open(habit)}><HabitIcon habit={habit} /><span>{habit.title}<small>{habit.category || 'Personal'}</small></span></button></div>
          {days.map(day => { const state = habitDay(habit, day, workspace.habitLogs, workspace.habitRevisions); return <div role="cell" key={day}><button
            className={`habit-grid-day ${state.complete ? 'is-complete' : !state.scheduled ? 'is-rest' : ''}`} disabled={day > today || !state.active}
            aria-label={`${habit.title}, ${day}, ${state.complete ? 'complete' : state.scheduled ? 'open' : 'rest day'}`} onClick={() => open(habit, day)}>
            {state.complete ? '✓' : !state.active ? '—' : !state.scheduled ? 'Rest' : state.value ? state.value : '○'}</button></div> })}
        </div>)}
      </div></div> : <Empty>{query ? 'No habits match your search.' : archived ? 'No archived habits.' : 'No habits yet. Start with something that fits your day.'}</Empty>}
      <p className="calendar-hint">Rest means no check-in is expected. Weekly goals use a quota of completed days. On a small screen, swipe the grid sideways to see all seven days.</p>
    </section>
    <div className="routine-library">{habits.map(habit => {
      const summary = habitStats(habit, workspace.habitLogs, workspace.habitRevisions, today), rule = habitRule(habit, today, workspace.habitRevisions)
      const weekSummary = rule?.frequency === 'weekly' ? weekProgress(habit, today, workspace.habitLogs, workspace.habitRevisions, today) : null
      return <article className="card panel routine-card" key={habit.id}><div className="panel-heading"><HabitIcon habit={habit} /><h2>{habit.title}</h2></div>
        <p className="muted">{weekSummary ? `${Math.min(weekSummary.done, weekSummary.target)}/${weekSummary.target} days this week` : rule?.frequency === 'custom' ? 'Your selected weekdays' : 'Daily rhythm'}</p>
        <p>Current {summary.current} · Best {summary.best} {summary.unit}</p><p className="muted">Week {summary.weekly.hasData ? `${summary.weekly.percent}%` : '—'} · Month {summary.monthly.hasData ? `${summary.monthly.percent}%` : '—'} consistency</p>
        <button className="button secondary" onClick={() => open(habit)}>Check in and history</button></article>
    })}</div>
    {editor && <HabitForm key={editor.id} initial={editor} workspace={workspace} today={today} actions={actions} close={() => { setEditor(null); if (!editor.version) { setArchived(false); setQuery('') } }} />}
    {selected && !editor && <Modal title={selected.title} close={() => { if (!busy) { setDetailId(null); setDeleting(false) } }}>
      <div className="form-stack"><label className="field">Check-in date<input type="date" min={selected.starts_on} max={today} value={checkDate} onChange={e => { if (e.target.value) setCheckDate(e.target.value) }} /></label>
        <HabitCheckIn habit={selected} date={checkDate} today={today} logs={workspace.habitLogs} revisions={workspace.habitRevisions} actions={actions} />
        <p className="muted">Current streak {stats!.current} · Best {stats!.best} {stats!.unit}</p>
        <p className="muted">This week {stats!.weekly.hasData ? stats!.weekly.percent + '%' : '—'} · This month {stats!.monthly.hasData ? stats!.monthly.percent + '%' : '—'} consistency</p>
        <div className="routine-actions"><button className="button secondary" disabled={busy} onClick={() => setEditor(selected)}>Edit habit</button><button className="button secondary" disabled={busy} onClick={() => void mutate(selected.archived_at ? 'restore' : 'archive')}>{selected.archived_at ? 'Restore habit' : 'Archive habit'}</button>
          <button className="text-button" disabled={busy} onClick={() => setDeleting(true)}>Delete habit</button></div>
        {deleting && <div className="calendar-conflicts"><p>Delete this habit and its entire check-in history? Saved routine history stays; its habit link will be unavailable. Archive to keep habit history.</p><button className="button danger-button" disabled={busy} onClick={() => void mutate('delete')}>Delete habit and history</button></div>}
        {failure && <p role="alert" className="form-error">{failure}</p>}
        <h3>Completion history</h3>{history.length ? <ul className="routine-history">{history.map(log => { const state = habitDay(selected, log.log_date, workspace.habitLogs, workspace.habitRevisions); return <li key={log.log_date}><button onClick={() => setCheckDate(log.log_date)}><span>{displayDate(log.log_date)}</span><small>{log.value} / {state.rule?.target ?? selected.target} {state.rule?.unit || ''}{state.complete ? ' · Reached' : ''}</small></button></li> })}</ul> : <Empty>No check-ins recorded yet.</Empty>}
      </div>
    </Modal>}
  </>
}
