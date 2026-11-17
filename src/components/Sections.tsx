import { CalendarDays, Heart, Sparkles, Target, Timer } from 'lucide-react'
import { displayDate, goalPercent, todayRecords, type Task, type Workspace } from '../lib/model'
import { EventList, TaskList, type Section } from './Dashboard'
import { Empty, IconTile, Progress } from './ui'

export type PlanView = 'Inbox' | 'Today' | 'Upcoming' | 'Completed'
const planViews: PlanView[] = ['Inbox', 'Today', 'Upcoming', 'Completed']

export function taskView(task: Task, today: string): PlanView {
  if (task.completed_at) return 'Completed'
  if (!task.due_date || task.due_date < today) return 'Inbox'
  return task.due_date === today ? 'Today' : 'Upcoming'
}

export function Sections({ section, workspace, now, demo, view, selectView, toggle, pendingTask }: {
  section: Exclude<Section, 'Today'>; workspace: Workspace; now: Date; demo: boolean;
  view: PlanView; selectView: (view: PlanView) => void; toggle: (task: Task) => void; pendingTask: string | null;
}) {
  const { today, events } = todayRecords(workspace, now)
  if (section === 'Plan') {
    const tasks = workspace.tasks.filter((task) => taskView(task, today) === view)
    return <>
      <section className="welcome"><h1>Plan<span className="greeting-period">.</span></h1><p>Tasks and time blocks in one place.</p></section>
      <div className="dashboard-grid">
        <section className="card panel">
          <h2 className="section-title">Tasks</h2>
          <div className="segmented" aria-label="Task view" role="group">{planViews.map((item) =>
            <button key={item} className={view === item ? 'selected' : ''} aria-pressed={view === item} onClick={() => selectView(item)}>{item}</button>
          )}</div>
          {tasks.length ? <TaskList tasks={tasks} toggle={toggle} pendingTask={pendingTask} /> : <Empty>No tasks in this view.</Empty>}
        </section>
        <section className="card panel">
          <div className="panel-heading"><IconTile icon={CalendarDays} tone="blue" /><h2>Today’s schedule</h2></div>
          {events.length ? <EventList events={events} timezone={workspace.preferences.timezone} /> : <Empty>No events on your schedule today.</Empty>}
        </section>
      </div>
    </>
  }
  if (section === 'Goals') return <>
    <section className="welcome"><h1>Goals<span className="greeting-period">.</span></h1><p>Follow the outcomes you’re working toward.</p></section>
    {workspace.goals.length ? <div className="dashboard-grid">{workspace.goals.map((goal) =>
      <article className="card panel" key={goal.id}>
        <div className="panel-heading"><IconTile icon={Target} /><h2>{goal.title}</h2></div>
        <div className="goal-preview"><p>{goal.target_date ? `Target · ${displayDate(goal.target_date)}` : 'No target date'}<strong>{goalPercent(goal)}%</strong></p>
          <Progress value={goalPercent(goal)} total={100} label={goal.title} /></div>
      </article>
    )}</div> : <section className="card panel"><Empty>No goals saved yet. The goal builder arrives in Stage 3.</Empty></section>}
  </>
  if (section === 'Wellness') return <>
    <section className="welcome"><h1>Wellness<span className="greeting-period">.</span></h1><p>See today’s focus and mood records.</p></section>
    <div className="dashboard-grid">
      <section className="card panel"><div className="panel-heading"><IconTile icon={Timer} /><h2>Focus time</h2></div>
        <p className="wellness-value">{workspace.focusMinutes} <span>min today</span></p><Empty>The focus timer arrives in Stage 5.</Empty></section>
      <section className="card panel"><div className="panel-heading"><IconTile icon={Heart} tone="peach" /><h2>Mood check-in</h2></div>
        <p className="wellness-value">{workspace.mood ? `${workspace.mood} / 5` : 'No mood logged today'}</p><Empty>Daily check-ins arrive in Stage 5.</Empty></section>
    </div>
  </>
  return <>
    <section className="welcome"><h1>Align AI<span className="greeting-period">.</span></h1><p>Daily planning, task breakdown and goal support.</p></section>
    <section className="card panel assistant-panel">
      <div className="panel-heading"><IconTile icon={Sparkles} /><h2>{demo ? 'Sample suggestion' : 'Assistant setup'}</h2></div>
      <p className="muted">{demo
        ? 'Try using a short block of time for your highest-priority task. Leave room before your next event to take a break.'
        : 'The AI assistant and approval-based actions arrive in Stage 4.'}</p>
      {demo && <p className="mode-label">Demo content</p>}
    </section>
  </>
}
