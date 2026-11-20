import {
  ArrowDown, ArrowRight, CalendarDays, Check, ChevronRight, CircleCheck,
  ClipboardList, Flag, Heart, Repeat2, Sparkles, Target, Timer, TrendingUp,
} from 'lucide-react'
import {
  displayDate, eventTime, priorityOrder, todayRecords,
  type CalendarEvent, type Task, type Workspace,
} from '../lib/model'
import { Empty, IconTile, Progress } from './ui'
import { addDays, eventColor, expandEvents } from '../lib/calendar'
import type { RoutineActions } from '../lib/routines'
import { RoutineChecklist } from './RoutineChecklist'
import type { HabitActions } from '../lib/habits'
import { HabitCheckIn } from './HabitCheckIn'
import { goalState, goalSummary } from '../lib/goals'

export type Section = 'Today' | 'Plan' | 'Goals' | 'Wellness' | 'AI'

interface DashboardProps {
  openGoal: (id?: string) => void
  habitActions: HabitActions
  openHabits: () => void
  routineActions: RoutineActions
  openRoutine: (id?: string, date?: string) => void
  workspace: Workspace
  now: Date
  demo: boolean
  navigate: (section: Section) => void
  toggle: (task: Task) => void
  pendingTask: string | null
}

export function TaskList({ tasks, toggle, pendingTask }: {
  tasks: Task[]; toggle: (task: Task) => void; pendingTask: string | null;
}) {
  return (
    <ul className="record-list">
      {tasks.map((task) => <li className="task-row" key={task.id}>
        <button className={`task-check ${task.completed_at ? 'checked' : ''}`} type="button"
          role="checkbox" aria-checked={Boolean(task.completed_at)} aria-label={task.title}
          disabled={pendingTask !== null} onClick={() => toggle(task)}>
          {task.completed_at && <Check size={14} strokeWidth={3} />}
        </button>
        <div className="record-copy">
          <span className={task.completed_at ? 'completed-title' : ''}>{task.title}</span>
          {(task.category || task.due_date) && <small>
            {[task.category, task.due_date && displayDate(task.due_date)].filter(Boolean).join(' · ')}
          </small>}
        </div>
        <span className={`priority ${task.priority.toLowerCase()}`}><i />{task.priority}</span>
      </li>)}
    </ul>
  )
}

export function EventList({ events, timezone, tasks = [] }: { events: CalendarEvent[]; timezone: string; tasks?: Task[] }) {
  return (
    <ul className="record-list">
      {events.map((event) => <li className="event-row" key={event.id + event.starts_at}>
        <div className="event-time">
          <time dateTime={event.starts_at}>{event.all_day ? 'All day' : eventTime(event.starts_at, timezone)}</time>
          {!event.all_day && <time dateTime={event.ends_at}>{eventTime(event.ends_at, timezone)}</time>}
        </div>
        <span aria-hidden="true" className={`event-line calendar-color-${eventColor(event.category)}`} />
        <div className="record-copy"><span className={tasks.some((task) => task.id === event.task_id && task.completed_at) ? 'completed-title' : ''}>{event.title}</span>{event.category && <small>{event.category}</small>}</div>
      </li>)}
    </ul>
  )
}

function Metric({ label, value, total, tone, icon }: {
  label: string; value: number; total: number; tone: string; icon: typeof CircleCheck;
}) {
  return (
    <article className={`card metric ${tone}`}>
      <div className="metric-top"><IconTile icon={icon} tone={tone} /><h2>{label}</h2></div>
      <p><strong>{value}</strong><span> / {total} completed</span></p>
      <Progress value={value} total={total} label={label} />
    </article>
  )
}

export function Dashboard({ workspace, now, demo, navigate, toggle, pendingTask, routineActions, openRoutine, habitActions, openHabits, openGoal }: DashboardProps) {
  const { today, tasks, habits, routines } = todayRecords(workspace, now)
  const events = expandEvents(workspace.events, today, addDays(today, 1), workspace.preferences.timezone)
  const { name, timezone } = workspace.preferences
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: timezone }).format(now))
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const date = new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric', timeZone: timezone }).format(now)
  const tasksDone = tasks.filter((task) => task.completed_at).length
  const routinesDone = routines.filter((routine) => routine.completed_at).length
  const habitsDone = habits.filter((habit) => habit.complete).length
  const complete = tasksDone + routinesDone + habitsDone
  const total = tasks.length + routines.length + habits.length
  const percent = total ? Math.round(100 * complete / total) : 0
  const priorities = [...tasks].sort((a, b) =>
    Number(Boolean(a.completed_at)) - Number(Boolean(b.completed_at)) ||
    priorityOrder[a.priority] - priorityOrder[b.priority]
  ).slice(0, 3)
  const deadlines = workspace.tasks.filter((task) => task.due_date && task.due_date > today && !task.completed_at && !task.archived_at)
    .sort((a, b) => (a.due_date ?? '').localeCompare(b.due_date ?? '')).slice(0, 3)
  const goals = workspace.goals.filter(goal => goalState(goal) === 'Active').slice(0, 3)
  const nextTask = priorities.find((task) => !task.completed_at)

  return (
    <>
      <section className="welcome">
        <p className="date-label"><CalendarDays size={15} />{date}</p>
        <h1>{greeting}{name ? `, ${name.split(/\s+/)[0]}` : ''}<span className="greeting-period">.</span></h1>
        <p>Here’s what you have planned for today.</p>
      </section>

      <section className="daily-hero" aria-labelledby="progress-heading">
        <div className="hero-copy">
          <p className="hero-label"><TrendingUp size={15} /> Daily progress</p>
          <h2 id="progress-heading">{total ? `${complete} of ${total} activities complete` : 'Make a plan for today'}</h2>
          <p>{total ? 'A look at your tasks, routines and habits for today.' : 'Add a task to start tracking your daily progress.'}</p>
          <button type="button" className="hero-link" onClick={() => {
            const panel = document.getElementById('priorities')
            panel?.focus({ preventScroll: true })
            panel?.scrollIntoView({ block: 'start' })
          }}>View priorities <ArrowDown size={15} /></button>
        </div>
        <div className="hero-art" aria-hidden="true">
          <span className="orbital orbit-outer" />
          <span className="orbital orbit-inner" />
          <span className="orbital orbit-cross" />
          <span className="orbit-dot dot-one" />
          <span className="orbit-dot dot-two" />
          <span className="orbit-dot dot-three" />
          <Sparkles className="orbit-star" size={26} strokeWidth={1.4} />
          <div className="hero-meter" style={{ '--day-progress': `${percent}%` } as React.CSSProperties}>
            <div><strong>{percent}<small>%</small></strong><span>Complete</span></div>
          </div>
        </div>
      </section>

      <div className="metrics-grid">
        <Metric label="Tasks" value={tasksDone} total={tasks.length} tone="violet" icon={CircleCheck} />
        <Metric label="Routines" value={routinesDone} total={routines.length} tone="mint" icon={Repeat2} />
        <Metric label="Habits" value={habitsDone} total={habits.length} tone="peach" icon={Flag} />
      </div>

      <div className="dashboard-grid">
        <section className="card panel" id="priorities" tabIndex={-1}>
          <div className="panel-heading">
            <IconTile icon={ClipboardList} />
            <h2>Top priorities</h2>
            <button className="text-button" onClick={() => navigate('Plan')}>All tasks <ChevronRight size={15} /></button>
          </div>
          {priorities.length ? <TaskList tasks={priorities} toggle={toggle} pendingTask={pendingTask} />
            : <Empty>No tasks due today. Use Quick add to capture your first task.</Empty>}
        </section>

        <section className="card panel">
          <div className="panel-heading">
            <IconTile icon={CalendarDays} tone="blue" />
            <h2>Today’s schedule</h2>
          </div>
          {events.length ? <EventList events={events} timezone={timezone} tasks={workspace.tasks} /> : <Empty>No events on your schedule today.</Empty>}
        </section>

        <section className="card panel">
          <div className="panel-heading"><IconTile icon={Repeat2} tone="mint" /><h2>Daily routines</h2><button className="text-button" onClick={() => openRoutine()}>All routines <ChevronRight size={15} /></button></div>
          {routines.length ? <ul className="record-list">{routines.map((routine) => <li className="dashboard-routine" key={routine.id}>
            <button className="text-button routine-open" onClick={() => openRoutine(routine.routine_id, today)}>{routine.title}<ChevronRight size={15} /></button>
            <RoutineChecklist occurrence={routine} actions={routineActions} habits={workspace.habits} revisions={workspace.habitRevisions} compact />
          </li>)}</ul> : <Empty>No routine occurrences scheduled for today.</Empty>}
        </section>

        <section className="card panel">
          <div className="panel-heading"><IconTile icon={Flag} tone="peach" /><h2>Scheduled habits</h2><button className="text-button" onClick={openHabits}>All habits <ChevronRight size={15} /></button></div>
          {habits.length ? <ul className="record-list">{habits.map((habit) => <li className="dashboard-habit" key={habit.id}>
            <strong>{habit.title}</strong>
            <HabitCheckIn habit={habit} date={today} today={today} logs={workspace.habitLogs} revisions={workspace.habitRevisions} actions={habitActions} />
          </li>)}</ul> : <Empty>No habits scheduled for today.</Empty>}
        </section>

        <section className="card panel">
          <div className="panel-heading"><IconTile icon={CalendarDays} tone="peach" /><h2>Upcoming deadlines</h2></div>
          {deadlines.length ? <ul className="record-list">{deadlines.map((task) => <li className="summary-row" key={task.id}>
            <span>{task.title}</span><small>{task.due_date && displayDate(task.due_date)}</small>
          </li>)}</ul> : <Empty>No upcoming deadlines.</Empty>}
        </section>

        <section className="card panel">
          <div className="panel-heading">
            <IconTile icon={Target} /><h2>Goal progress</h2>
            <button className="text-button" onClick={() => openGoal()}>Goals <ChevronRight size={15} /></button>
          </div>
          {goals.length ? goals.map(goal => { const summary = goalSummary(goal, workspace, today); return <div className="goal-preview goal-today" key={goal.id}>
            <button className="text-button" onClick={() => openGoal(goal.id)}>{goal.title}<ChevronRight size={15} /></button>
            <p><span>{summary.next}</span><strong>{summary.percent}%</strong></p><Progress value={summary.percent} total={100} label={goal.title} />
          </div> }) : <Empty>No active goals saved yet.</Empty>}
        </section>
      </div>

      <div className="lower-grid">
        <button className="card shortcut" onClick={() => navigate('Wellness')}>
          <IconTile icon={Timer} /><span><strong>Focus</strong><small>{workspace.focusMinutes} min logged today</small></span><ArrowRight size={17} />
        </button>
        <button className="card shortcut" onClick={() => navigate('Wellness')}>
          <IconTile icon={Heart} tone="peach" /><span><strong>Mood check-in</strong><small>{workspace.mood ? `${workspace.mood} / 5 today` : 'No mood logged today'}</small></span><ArrowRight size={17} />
        </button>
        <button className="card shortcut suggestion" onClick={() => navigate('AI')}>
          <IconTile icon={Sparkles} /><span><strong>{demo ? 'Sample AI suggestion' : 'AI daily suggestion'}</strong>
            <small>{demo && nextTask ? `Start with ${nextTask.title.toLowerCase()}.` : 'No suggestion available yet.'}</small></span><ArrowRight size={17} />
        </button>
      </div>
    </>
  )
}
