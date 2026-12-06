import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  ArrowDown, ArrowUp, CalendarDays, Check, ChevronLeft, ChevronRight, CircleCheck,
  ClipboardList, Flag, Heart, Plus, Repeat2, Settings2, Sparkles, Target, Timer, TrendingUp,
} from 'lucide-react'
import { dateKey, displayDate, eventTime, type Task, type Workspace } from '../lib/model'
import { Empty, IconTile, Modal, Progress } from './ui'
import { addDays, eventColor, type CalendarOccurrence } from '../lib/calendar'
import { snapshot, type RoutineActions } from '../lib/routines'
import { RoutineChecklist } from './RoutineChecklist'
import type { HabitActions } from '../lib/habits'
import { HabitCheckIn } from './HabitCheckIn'
import { goalState, goalSummary } from '../lib/goals'
import { dashboardRecords, dashboardSections, emptyDashboard, type DashboardMutation, type DashboardSection } from '../lib/dashboard'
import { errorMessage } from '../lib/supabase'

export type Section = 'Today' | 'Plan' | 'Goals' | 'Wellness' | 'AI'
interface DashboardProps {
  openGoal: (id?: string) => void
  habitActions: HabitActions
  openHabits: () => void
  routineActions: RoutineActions
  openRoutine: (id?: string, date?: string) => void
  workspace: Workspace
  now: Date
  navigate: (section: Section) => void
  toggle: (task: Task) => void
  pendingTask: string | null
  saveDashboard: (mutation: DashboardMutation) => Promise<void>
  quickAdd: () => void
}
const titles: Record<DashboardSection, string> = { priorities: 'Top priorities', schedule: 'Schedule', tasks: 'Tasks due', overdue: 'Overdue tasks', routines: 'Daily routines', habits: 'Scheduled habits', deadlines: 'Upcoming deadlines', goals: 'Goal progress', future: 'Wellness shortcuts and extras' }

export function TaskList({ tasks, toggle, pendingTask, readOnly = false, openGoal }: {
  tasks: Task[]; toggle: (task: Task) => void; pendingTask: string | null; readOnly?: boolean; openGoal?: (id: string) => void
}) {
  return <ul className="record-list">{tasks.map(task => <li className="task-row" key={task.id}>
    <button className={`task-check ${task.completed_at ? 'checked' : ''}`} type="button" role="checkbox" aria-checked={Boolean(task.completed_at)} aria-label={task.title}
      disabled={pendingTask !== null || readOnly} onClick={() => toggle(task)}>{task.completed_at && <Check size={14} strokeWidth={3} />}</button>
    <div className="record-copy"><span className={task.completed_at ? 'completed-title' : ''}>{task.title}</span><small>{[task.category, task.due_date && displayDate(task.due_date)].filter(Boolean).join(' · ')}</small>
      {task.goal_id && openGoal && <button className="text-button" onClick={() => openGoal(task.goal_id!)}>Linked goal <ChevronRight size={13} /></button>}</div>
    <span className={`priority ${task.priority.toLowerCase()}`}><i />{task.priority}</span>
  </li>)}</ul>
}
export function EventList({ events, timezone, tasks, date, toggle, pendingTask, readOnly }: { events: CalendarOccurrence[]; timezone: string; tasks: Task[]; date: string; toggle: (task: Task) => void; pendingTask: string | null; readOnly: boolean }) {
  return <ul className="record-list">{events.map(event => { const task = tasks.find(task => task.id === event.task_id); return <li className="event-row" key={event.key}>
    <div className="event-time"><time dateTime={event.starts_at}>{event.all_day ? 'All day' : eventTime(event.starts_at, timezone)}</time>{!event.all_day && <time dateTime={event.ends_at}>{eventTime(event.ends_at, timezone)}</time>}</div>
    <span aria-hidden="true" className={`event-line calendar-color-${eventColor(event.category)}`} />
    {task && !task.archived_at && <button className={`task-check ${task.completed_at ? 'checked' : ''}`} type="button" role="checkbox" aria-checked={Boolean(task.completed_at)} aria-label={`Complete scheduled task ${task.title}`} disabled={readOnly || pendingTask !== null} onClick={() => toggle(task)}>{task.completed_at && <Check size={14} />}</button>}
    <div className="record-copy"><a className={`dashboard-event-link ${tasks.some(task => task.id === event.task_id && task.completed_at) ? 'completed-title' : ''}`}
      href={`#plan/calendar?date=${date}&event=${encodeURIComponent(event.root_id)}&occurrence=${event.original_date}`}>{event.title}</a>
      <small>{[event.category, event.task_id && 'Task time block'].filter(Boolean).join(' · ')}</small></div>
  </li> })}</ul>
}
function Metric({ label, value, total, tone, icon }: { label: string; value: number; total: number; tone: string; icon: typeof CircleCheck }) {
  return <article className={`card metric ${tone}`}><div className="metric-top"><IconTile icon={icon} tone={tone} /><h2>{label}</h2></div><p><strong>{value}</strong><span> / {total} completed</span></p><Progress value={value} total={total} label={label} /></article>
}
function Panel({ id, hidden, collapsed, toggle, busy, children, extra, icon = ClipboardList }: {
  id: DashboardSection; hidden: DashboardSection[]; collapsed: DashboardSection[]; toggle: (id: DashboardSection) => void; busy: boolean; children: ReactNode; extra?: ReactNode; icon?: typeof CircleCheck
}) {
  if (hidden.includes(id)) return null
  const expanded = !collapsed.includes(id)
  return <section className={`card panel dashboard-panel ${expanded ? '' : 'is-collapsed'}`} id={id} aria-labelledby={`dashboard-${id}-title`}>
    <div className="panel-heading"><IconTile icon={icon} /><h2 id={`dashboard-${id}-title`}><button className="dashboard-section-toggle" aria-expanded={expanded} aria-controls={`dashboard-${id}-content`} disabled={busy} onClick={() => toggle(id)}>{titles[id]}<ChevronRight size={15} className={expanded ? 'expanded' : ''} /></button></h2>{extra}</div>
    {expanded && <div id={`dashboard-${id}-content`}>{children}</div>}
  </section>
}
export function Dashboard({ workspace, now, navigate, toggle, pendingTask, routineActions, openRoutine, habitActions, openHabits, openGoal, saveDashboard, quickAdd }: DashboardProps) {
  const { timezone, name } = workspace.preferences, today = dateKey(now, timezone)
  const [selectedDate, setSelectedDate] = useState<string | null>(() => { try { const value = new URLSearchParams(location.hash.split('?')[1]).get('date'); return value ? addDays(value, 0) : null } catch { return null } })
  const date = selectedDate ?? today, data = dashboardRecords(workspace, date, today), saved = workspace.dashboard ?? emptyDashboard()
  useEffect(() => {
    const sync = () => { if (!location.hash.startsWith('#today')) return; const value = new URLSearchParams(location.hash.split('?')[1]).get('date'); try { setSelectedDate(value ? addDays(value, 0) : null) } catch { setSelectedDate(null) } }
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  const [modal, setModal] = useState<'priorities' | 'sections' | null>(null), [busy, setBusy] = useState(false), [failure, setFailure] = useState('')
  const [priorityIds, setPriorityIds] = useState<string[]>([]), [hidden, setHidden] = useState<DashboardSection[]>([]), [collapsed, setCollapsed] = useState<DashboardSection[]>([]), [search, setSearch] = useState('')
  const previews = useMemo(() => data.previews.map(routine => snapshot(routine, date, timezone)), [workspace.routineDefinitions, workspace.routines, date, timezone, today]) // Expire projections at local midnight, before saved occurrences load.
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: timezone }).format(now))
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const goals = workspace.goals.filter(goal => goalState(goal) === 'Active').slice(0, 3)
  function changeDate(value: string | null) { setSelectedDate(value); history.replaceState(null, '', value ? `#today?date=${value}` : '#today') }
  async function save(mutation: DashboardMutation) {
    setBusy(true); setFailure('')
    try { await saveDashboard(mutation); return true } catch (error) { setFailure(errorMessage(error)); return false } finally { setBusy(false) }
  }
  function customize() { setHidden([...saved.settings.hidden]); setCollapsed([...saved.settings.collapsed]); setFailure(''); setModal('sections') }
  function priorities() { setPriorityIds(data.priorities.map(task => task.id)); setSearch(''); setFailure(''); setModal('priorities') }
  function reorder(index: number, direction: number) { const ids = [...priorityIds]; [ids[index], ids[index + direction]] = [ids[index + direction], ids[index]]; setPriorityIds(ids) }
  const panel = (id: DashboardSection, children: ReactNode, extra?: ReactNode, icon?: typeof CircleCheck) => <Panel key={id} id={id} hidden={saved.settings.hidden} collapsed={saved.settings.collapsed} busy={busy} toggle={id => void save({ kind: 'settings', version: saved.settings.version, hidden: saved.settings.hidden, collapsed: saved.settings.collapsed.includes(id) ? saved.settings.collapsed.filter(value => value !== id) : [...saved.settings.collapsed, id] })} extra={extra} icon={icon}>{children}</Panel>
  const taskList = (tasks: Task[]) => <TaskList tasks={tasks} toggle={toggle} pendingTask={pendingTask} readOnly={data.future} openGoal={openGoal} />
  return <>
    <section className="welcome dashboard-welcome"><div><p className="date-label"><CalendarDays size={15} />{new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric', timeZone: timezone }).format(now)}</p>
      <h1>{greeting}{name ? `, ${name.split(/\s+/)[0]}` : ''}<span className="greeting-period">.</span></h1><p>{date === today ? 'Your next steps, together in one place.' : `Your plan for ${displayDate(date)}.`}</p></div>
      <div className="dashboard-toolbar"><button className="button secondary" onClick={customize}><Settings2 size={16} /> Customize dashboard</button><button className="button primary" onClick={quickAdd}><Plus size={16} /> Add task</button></div></section>
    <div className="dashboard-date-controls"><button className="icon-button" aria-label="Previous dashboard day" onClick={() => changeDate(addDays(date, -1))}><ChevronLeft size={19} /></button>
      <label className="field">Selected date<input type="date" required value={date} onChange={e => { if (e.target.value) { try { changeDate(addDays(e.target.value, 0)) } catch { /* Ignore incomplete native date input. */ } } }} /></label>
      <button className="icon-button" aria-label="Next dashboard day" onClick={() => changeDate(addDays(date, 1))}><ChevronRight size={19} /></button><button className="button secondary" onClick={() => changeDate(null)}>Today</button></div>
    {failure && !modal && <p role="alert" className="form-error">{failure}</p>}
    {date !== today && <p className="dashboard-date-notice">{data.future ? 'Future preview · check-offs and daily progress become available on that date.' : 'Past date · saved checklists and habit logs are shown. Task completion and goal status reflect their current saved state.'}</p>}
    <section className="daily-hero" aria-labelledby="progress-heading"><div className="hero-copy"><p className="hero-label"><TrendingUp size={15} /> Daily progress</p>
      <h2 id="progress-heading">{data.future ? 'A little room to plan ahead' : data.total ? `${data.complete} of ${data.total} activities complete` : 'Make space for your next step'}</h2>
      <p>{data.future ? 'Future activities are excluded from progress.' : 'One place to see your scheduled tasks, routines and habits.'}</p>
      <details className="dashboard-progress-rules"><summary>What counts?</summary><p>Each task due or time-blocked on this date counts once. Each saved, non-skipped routine with steps counts once. Each scheduled habit check-in counts once; rest days and weekly habits whose target was already reached before this date are excluded. Linked routine/habit completion updates both scheduled activities. Events, overdue-only tasks, goals and future days do not add to the total.</p></details>
    </div><div className="hero-art" aria-hidden="true"><span className="orbital orbit-outer" /><span className="orbital orbit-inner" /><span className="orbital orbit-cross" /><span className="orbit-dot dot-one" /><span className="orbit-dot dot-two" /><span className="orbit-dot dot-three" /><Sparkles className="orbit-star" size={26} strokeWidth={1.4} /><div className="hero-meter" style={{ '--day-progress': `${data.percent}%` } as React.CSSProperties}><div><strong>{data.future ? '—' : data.percent}<small>{!data.future && '%'}</small></strong><span>{data.future ? 'Preview' : 'Complete'}</span></div></div></div></section>
    {!data.future && <div className="metrics-grid"><Metric label="Tasks" value={data.tasksDone} total={data.tasks.length} tone="violet" icon={CircleCheck} /><Metric label="Routines" value={data.routinesDone} total={data.routines.filter(row => !row.skipped_at && row.totalSteps > 0).length} tone="mint" icon={Repeat2} /><Metric label="Habits" value={data.habitsDone} total={data.habits.filter(item => !item.optional).length} tone="peach" icon={Flag} /></div>}
    <div className="dashboard-grid">
      {panel('priorities', <>{!saved.days.some(day => day.date === date) && <p className="calendar-hint">Suggested from your due and scheduled tasks. Choose your own top three.</p>}{data.priorities.length ? taskList(data.priorities) : <Empty>Choose up to three tasks to focus on. An empty list is welcome too.</Empty>}</>, <button className="text-button" onClick={priorities}>Choose priorities</button>, ClipboardList)}
      {panel('schedule', data.events.length ? <EventList events={data.events} timezone={timezone} tasks={workspace.tasks} date={date} toggle={toggle} pendingTask={pendingTask} readOnly={data.future} /> : <Empty>No events on this date. Add one in Calendar.</Empty>, <a className="text-button" href={`#plan/calendar?date=${date}`}>Calendar <ChevronRight size={15} /></a>, CalendarDays)}
      {panel('tasks', data.due.length ? taskList(data.due) : <Empty>No tasks due on this date.</Empty>, <button className="text-button" onClick={() => navigate('Plan')}>All tasks <ChevronRight size={15} /></button>, CircleCheck)}
      {panel('overdue', data.overdue.length ? taskList(data.overdue) : <Empty>No outstanding tasks before this date.</Empty>, undefined, Flag)}
      {panel('routines', <>{[...data.routines, ...previews].length ? <ul className="record-list">{[...data.routines, ...previews].map(routine => <li className="dashboard-routine" key={routine.id}><button className="text-button routine-open" onClick={() => openRoutine(routine.routine_id, date)}>{routine.title}<ChevronRight size={15} /></button><RoutineChecklist occurrence={routine} actions={routineActions} habits={workspace.habits} revisions={workspace.habitRevisions} preview={data.future} compact /></li>)}</ul> : <Empty>{date < today ? 'No saved routine checklists for this date.' : 'No routines scheduled for this date.'}</Empty>}</>, <button className="text-button" onClick={() => openRoutine(undefined, date)}>All routines <ChevronRight size={15} /></button>, Repeat2)}
      {panel('habits', data.habits.length ? <ul className="record-list">{data.habits.map(({ habit, optional }) => <li className="dashboard-habit" key={habit.id}><strong>{habit.title}</strong>{optional && <p className="calendar-hint">Weekly target already reached · optional today.</p>}<HabitCheckIn habit={habit} date={date} today={today} logs={workspace.habitLogs} revisions={workspace.habitRevisions} actions={habitActions} /></li>)}</ul> : <Empty>No scheduled habit check-ins on this date. Rest days are left clear.</Empty>, <button className="text-button" onClick={openHabits}>All habits <ChevronRight size={15} /></button>, Flag)}
      {panel('deadlines', data.deadlines.length ? taskList(data.deadlines) : <Empty>No upcoming task deadlines.</Empty>, undefined, CalendarDays)}
      {panel('goals', goals.length ? <>{date !== today && <p className="calendar-hint">Current saved goal status; consistency is calculated through {displayDate(data.future ? today : date)}.</p>}{goals.map(goal => { const summary = goalSummary(goal, workspace, data.future ? today : date); return <div className="goal-preview goal-today" key={goal.id}><button className="text-button" onClick={() => openGoal(goal.id)}>{goal.title}<ChevronRight size={15} /></button><p><span>{summary.next}</span><strong>{summary.percent}%</strong></p><Progress value={summary.percent} total={100} label={goal.title} /></div> })}</> : <Empty>No active goals saved yet.</Empty>, <button className="text-button" onClick={() => openGoal()}>All goals <ChevronRight size={15} /></button>, Target)}
    </div>
    {!saved.settings.hidden.includes('future') && <div className="dashboard-future">{panel('future', <div className="lower-grid"><div className="card shortcut"><IconTile icon={Timer} /><span><strong>Focus sessions</strong><small><a href="#wellness/focus">Start Focus</a></small></span></div><div className="card shortcut"><IconTile icon={Heart} tone="peach" /><span><strong>Wellness check-ins</strong><small><a href="#wellness">Mood, breathing and private journal</a></small></span></div><div className="card shortcut"><IconTile icon={Sparkles} /><span><strong>Weekly reflection</strong><small><a href="#ai/review">Open your review and feedback preferences</a></small></span></div></div>, undefined, Sparkles)}</div>}
    {modal && <Modal title={modal === 'priorities' ? 'Choose top priorities' : 'Customize dashboard'} close={() => { if (!busy) setModal(null) }}><form className="form-stack" onSubmit={async e => { e.preventDefault(); const mutation: DashboardMutation = modal === 'priorities' ? { kind: 'priorities', date, task_ids: priorityIds, version: saved.days.find(day => day.date === date)?.version ?? 0 } : { kind: 'settings', hidden, collapsed, version: saved.settings.version }; if (await save(mutation)) setModal(null) }}>
      <fieldset className="routine-form-fields" disabled={busy}>{modal === 'priorities' ? <><p className="muted">Up to three original tasks for {displayDate(date)}. Use the arrows to set their order. This does not change deadlines.</p><ol className="dashboard-priority-order">{priorityIds.map((id, index) => <li key={id}><span>{workspace.tasks.find(task => task.id === id)?.title || 'Unavailable task'}</span><button type="button" className="icon-button" aria-label={`Move priority ${index + 1} up`} disabled={index === 0} onClick={() => reorder(index, -1)}><ArrowUp size={16} /></button><button type="button" className="icon-button" aria-label={`Move priority ${index + 1} down`} disabled={index === priorityIds.length - 1} onClick={() => reorder(index, 1)}><ArrowDown size={16} /></button><button type="button" className="text-button" onClick={() => setPriorityIds(priorityIds.filter(value => value !== id))}>Remove</button></li>)}</ol>
        <label className="field">Find a task<input type="search" value={search} onChange={e => setSearch(e.target.value)} /></label><div className="dashboard-priority-options">{workspace.tasks.filter(task => !task.archived_at && task.title.toLowerCase().includes(search.toLowerCase())).map(task => <label className="check-label" key={task.id}><input type="checkbox" checked={priorityIds.includes(task.id)} disabled={!priorityIds.includes(task.id) && priorityIds.length >= 3} onChange={e => setPriorityIds(e.target.checked ? [...priorityIds, task.id] : priorityIds.filter(id => id !== task.id))} />{task.title}{task.completed_at ? ' · Completed' : ''}</label>)}{!workspace.tasks.some(task => !task.archived_at) && <Empty>Add a task to choose it as a priority.</Empty>}</div></> : <><p className="muted">Your layout is saved. Hiding or collapsing a section does not change progress or delete any activities.</p>{dashboardSections.map(id => <div className="dashboard-custom-row" key={id}><label className="check-label"><input type="checkbox" checked={!hidden.includes(id)} onChange={e => setHidden(e.target.checked ? hidden.filter(value => value !== id) : [...hidden, id])} />{titles[id]}</label><label className="check-label"><input type="checkbox" checked={collapsed.includes(id)} onChange={e => setCollapsed(e.target.checked ? [...collapsed, id] : collapsed.filter(value => value !== id))} />Start collapsed</label></div>)}</>}</fieldset>
      {failure && <p role="alert" className="form-error">{failure}</p>}<div className="form-actions"><button type="button" className="button secondary" disabled={busy} onClick={() => setModal(null)}>Cancel</button><button className="button primary" disabled={busy}>{busy ? 'Saving…' : modal === 'priorities' ? 'Save priorities' : 'Save dashboard'}</button></div>
    </form></Modal>}
  </>
}
