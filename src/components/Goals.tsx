import { useEffect, useState } from 'react'
import { ArrowLeft, Check, ChevronRight, Plus, Sparkles, Target } from 'lucide-react'
import type { Goal, Task, Workspace } from '../lib/model'
import { dateKey, displayDate } from '../lib/model'
import { consistencyDates, goalState, goalSummary, milestoneProgress, newGoal, type GoalActions, type GoalMutation } from '../lib/goals'
import { normalizeTask, type TaskActions } from '../lib/tasks'
import { errorMessage } from '../lib/supabase'
import { Empty, IconTile, Modal, Progress } from './ui'
import { GoalBuilder } from './GoalBuilder'
import { TaskForm } from './Tasks'
import { HabitCheckIn } from './HabitCheckIn'
import { addHabitDays, type HabitActions } from '../lib/habits'

const number = (value: number) => new Intl.NumberFormat('en', { maximumFractionDigits: 4 }).format(value)
export function GoalsScreen({ workspace, now, initialId, select, actions, taskActions, habitActions, toggle, pendingTask, schedule, openRoutine, generate }: {
  workspace: Workspace; now: Date; initialId?: string; select: (id?: string) => void; actions: GoalActions; taskActions: TaskActions; habitActions: HabitActions;
  toggle: (task: Task) => void; pendingTask: string | null; schedule: (task: Task) => void; openRoutine: (id?: string, date?: string) => void;
  generate: () => void;
}) {
  const today = dateKey(now, workspace.preferences.timezone)
  const [selectedId, setSelectedId] = useState(initialId), [view, setView] = useState('Active'), [query, setQuery] = useState(''), [category, setCategory] = useState('')
  const [editor, setEditor] = useState<Goal | null>(null), [taskEditor, setTaskEditor] = useState<{ task: Task; isNew: boolean } | null>(null)
  const [taskId, setTaskId] = useState(''), [milestoneId, setMilestoneId] = useState(''), [confirmation, setConfirmation] = useState<'complete' | 'delete' | null>(null)
  const [entry, setEntry] = useState<{ id: string; value: string; notes: string } | null>(null), [removeEntry, setRemoveEntry] = useState<string | null>(null)
  const [busy, setBusy] = useState(false), [failure, setFailure] = useState('')
  useEffect(() => { setSelectedId(initialId); setTaskId(''); setMilestoneId(''); setFailure('') }, [initialId])
  const selected = workspace.goals.find(g => g.id === selectedId)
  const summary = selected ? goalSummary(selected, workspace, today) : null
  function open(id?: string) { setSelectedId(id); select(id); setFailure('') }
  async function act(action: GoalMutation['action'], data?: Record<string, unknown>) {
    if (!selected) return false
    setBusy(true); setFailure('')
    try { await actions.mutate({ action, goal: selected, data }); return true }
    catch (error) { setFailure(errorMessage(error)); return false } finally { setBusy(false) }
  }
  const goals = workspace.goals.filter(g => (view === 'All' || goalState(g) === view) && (!category || g.category === category) && `${g.title} ${g.description} ${g.motivation}`.toLowerCase().includes(query.toLowerCase()))
  const upcoming = workspace.goals.filter(g => goalState(g) === 'Active').flatMap(g => g.milestones.filter(m => !m.completed_at && m.target_date).map(m => ({ goal: g, milestone: m })))
    .sort((a, b) => a.milestone.target_date!.localeCompare(b.milestone.target_date!)).slice(0, 5)
  const progressDates = selected?.kind === 'consistency' ? consistencyDates(selected, workspace, selected.starts_on, addHabitDays(today, 1), today) : []
  return <>
    <section className="welcome task-page-heading routine-page-heading"><div><p className="date-label">Goals / Overview</p><h1>{selected?.title ?? 'Goals'}<span className="greeting-period">.</span></h1><p className="muted">{selected?.description || 'Connect the bigger picture to your next small action.'}</p></div>
      <div className="routine-actions">{!selected&&<button className="button secondary" onClick={generate}><Sparkles size={16}/>Create Goal with AI</button>}<button className="button primary" onClick={() => setEditor(selected ?? newGoal(today))}>{selected ? 'Edit goal' : <><Plus size={17} /> New goal</>}</button></div></section>
    {failure && <p role="alert" className="form-error">{failure}</p>}
    {selectedId && !selected && <section className="card panel"><Empty>This goal is unavailable.</Empty><button className="text-button" onClick={() => open()}>All goals</button></section>}
    {selected && summary ? <>
      <div className="routine-detail-toolbar"><button className="text-button" onClick={() => open()}><ArrowLeft size={15} /> All goals</button><div className="routine-actions">
        {selected.completed_at ? <button className="button secondary" disabled={busy} onClick={() => void act('reopen')}>Reopen goal</button> : <>
          <button className="button secondary" disabled={busy} onClick={() => void act(selected.paused_at ? 'resume' : 'pause')}>{selected.paused_at ? 'Resume goal' : 'Pause goal'}</button>
          <button className="button primary" disabled={busy} onClick={() => setConfirmation('complete')}>Mark achieved</button></>}
        <button className="button secondary" disabled={busy} onClick={() => void act(selected.archived_at ? 'restore' : 'archive')}>{selected.archived_at ? 'Restore goal' : 'Archive goal'}</button>
        <button className="text-button" disabled={busy} onClick={() => setConfirmation('delete')}>Delete goal</button></div></div>
      <div className="goal-detail-grid"><div className="goal-detail-main">
        <section className="card panel"><div className="panel-heading"><IconTile icon={Target} /><h2>Overview</h2><span className="mode-label">{goalState(selected)}</span></div>
          <p className="goal-numeric-progress"><strong>{summary.percent}%</strong><span>{selected.kind === 'numerical' ? `${number(summary.current)} / ${number(summary.target)} ${selected.unit || ''}`
            : selected.kind === 'consistency' ? `${summary.current} / ${summary.target} days this week` : 'Preparation progress'}</span></p>
          <Progress value={summary.percent} total={100} label={`${selected.title} progress`} />
          <p className="calendar-hint">Progress supports the goal. Only your explicit confirmation marks its real-world outcome as achieved.</p>
          <dl className="goal-overview"><div><dt>Success criteria</dt><dd>{selected.success_criteria || 'Add your success criteria when editing this goal.'}</dd></div>
            <div><dt>Why it matters</dt><dd>{selected.motivation || 'Add your personal motivation.'}</dd></div><div><dt>Category / target date</dt><dd>{selected.category || 'Uncategorized'} · {selected.target_date ? displayDate(selected.target_date) : 'No target date'}</dd></div></dl>
          <p className="goal-next-action">Suggested next action · {summary.next}</p>
          {selected.kind === 'numerical' && <button className="button secondary" disabled={busy} onClick={() => setEntry({ id: crypto.randomUUID(), value: '', notes: '' })}>Log progress</button>}
        </section>
        <section className="card panel"><div className="panel-heading"><h2>Milestones</h2><button className="text-button" onClick={() => setEditor(selected)}>Edit milestones</button></div>
          {selected.milestones.length ? <ul className="goal-milestones">{[...selected.milestones].sort((a, b) => a.position - b.position).map(m => { const progress = milestoneProgress(m, workspace.tasks); return <li key={m.id}>
            <button className={`task-check ${m.completed_at ? 'checked' : ''}`} role="checkbox" aria-checked={Boolean(m.completed_at)} aria-label={`Complete milestone ${m.title}`} disabled={busy} onClick={() => void act('milestone', { id: m.id, completed: !m.completed_at })}>{m.completed_at && <Check size={14} />}</button>
            <div className="record-copy"><strong>{m.title}</strong><small>{m.target_date ? displayDate(m.target_date) + ' · ' : ''}{progress.done}/{progress.total} linked tasks · {progress.percent}%</small><Progress value={progress.percent} total={100} label={`${m.title} progress`} /></div>
          </li> })}</ul> : <Empty>Add milestones to break the goal into manageable steps.</Empty>}
        </section>
        <section className="card panel"><div className="panel-heading"><h2>Linked tasks</h2><button className="text-button" onClick={() => setTaskEditor({ isNew: true, task: normalizeTask({ id: crypto.randomUUID(), title: '', category: selected.category, priority: 'Medium', due_date: today, completed_at: null, version: 0, goal_id: selected.id, milestone_id: milestoneId || null }) })}><Plus size={15} /> New goal task</button></div>
          <div className="goal-task-linker"><select aria-label="Existing task to link" value={taskId} onChange={e => setTaskId(e.target.value)}><option value="">Select existing task</option>{workspace.tasks.filter(t => !t.goal_id || t.goal_id === selected.id).map(t => <option value={t.id} key={t.id}>{t.title}{t.archived_at ? ' (archived)' : ''}</option>)}</select>
            <select aria-label="Task milestone" value={milestoneId} onChange={e => setMilestoneId(e.target.value)}><option value="">Goal only · no milestone</option>{selected.milestones.map(m => <option value={m.id} key={m.id}>{m.title}</option>)}</select>
            <button className="button secondary" disabled={busy || !taskId} onClick={() => { const task = workspace.tasks.find(t => t.id === taskId); if (task) void act('link_task', { task_id: task.id, task_version: task.version, milestone_id: milestoneId || null }) }}>Link task</button></div>
          <p className="calendar-hint">This reuses the original task. To move a task from another goal, unlink it there first. The milestone selector also applies to new goal tasks.</p>
          {workspace.tasks.some(t => t.goal_id === selected.id) ? <ul className="record-list">{workspace.tasks.filter(t => t.goal_id === selected.id).map(task => <li className="goal-task-row" key={task.id}>
            <button className={`task-check ${task.completed_at ? 'checked' : ''}`} role="checkbox" aria-label={task.title} aria-checked={Boolean(task.completed_at)} disabled={pendingTask !== null || Boolean(task.archived_at)} onClick={() => toggle(task)}>{task.completed_at && <Check size={14} />}</button>
            <div className="record-copy"><span className={task.completed_at ? 'completed-title' : ''}>{task.title}</span><small>{selected.milestones.find(m => m.id === task.milestone_id)?.title || 'Goal task'}{task.archived_at ? ' · Archived' : ''}{task.due_date ? ` · Due ${displayDate(task.due_date)}` : ''}</small></div>
            <div className="routine-actions"><button className="text-button" onClick={() => setTaskEditor({ task, isNew: false })}>Edit task</button><button className="text-button" onClick={() => schedule(task)}>Schedule</button><button className="text-button" disabled={busy} onClick={() => void act('unlink_task', { task_id: task.id, task_version: task.version })}>Unlink</button></div>
          </li>)}</ul> : <Empty>Link a task or create one here to turn this goal into daily actions.</Empty>}
        </section>
        <section className="card panel"><h2>Linked habits and routines</h2>
          {selected.habit_ids.map(id => { const habit = workspace.habits.find(h => h.id === id); return habit && <article className="goal-linked-record" key={id}><strong>{habit.title}</strong><HabitCheckIn habit={habit} date={today} today={today} logs={workspace.habitLogs} revisions={workspace.habitRevisions} actions={habitActions} /></article> })}
          {selected.routine_ids.map(id => { const routine = workspace.routineDefinitions.find(r => r.id === id), occurrence = workspace.routines.find(o => o.routine_id === id && o.occurrence_date === today); return routine && <article className="goal-linked-record" key={id}><strong>{routine.title}</strong><p className="muted">{occurrence ? `${occurrence.doneSteps}/${occurrence.totalSteps} steps today` : 'No saved checklist today'}</p><button className="text-button" onClick={() => openRoutine(id, today)}>Open routine <ChevronRight size={15} /></button></article> })}
          {!selected.habit_ids.length && !selected.routine_ids.length && <Empty>Link habits and routines in Edit goal. Consistency goals count completed local dates once, even when a routine and habit overlap.</Empty>}
          {selected.kind === 'consistency' && <p className="calendar-hint">This week uses your current links and full weekly target, counting dates on or after goal creation. Multiple completions on one day count once.</p>}
        </section>
        <section className="card panel"><div className="panel-heading"><h2>Notes</h2><button className="text-button" onClick={() => setEditor(selected)}>Edit notes</button></div><p className="goal-notes">{selected.notes || 'Capture thoughts, obstacles or ideas for your next step.'}</p></section>
      </div><aside className="card panel"><h2>Progress history</h2>
        {selected.history.length ? <ul className="goal-history">{[...selected.history].sort((a, b) => b.logged_at.localeCompare(a.logged_at)).map(log => <li key={log.id}><time>{new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: workspace.preferences.timezone }).format(new Date(log.logged_at))}</time>
          <p>{log.entry_kind === 'amount' ? `+${number(log.value)} ${log.unit || ''}` : log.notes}</p>{log.entry_kind === 'amount' && <><small>{log.notes}</small><button className="text-button" disabled={busy} onClick={() => setRemoveEntry(log.id)}>Remove entry</button></>}</li>)}</ul> : <Empty>No progress entries yet.</Empty>}
        {selected.kind === 'consistency' && <><h3>Completed consistency dates</h3>{progressDates.length ? <ul className="routine-history">{progressDates.map(date => <li key={date}>{date}</li>)}</ul> : <Empty>Linked check-ins will appear here as you complete them.</Empty>}</>}
      </aside></div>
    </> : !selectedId && <>
      <div className="task-tabs goal-tabs" role="group" aria-label="Goal views">{['Active', 'Paused', 'Completed', 'Archived', 'All'].map(state => <button key={state} className={view === state ? 'active' : ''} aria-pressed={view === state} onClick={() => setView(state)}>{state}</button>)}</div>
      <div className="routine-library-controls"><input type="search" aria-label="Search goals" placeholder="Search goals" value={query} onChange={e => setQuery(e.target.value)} /><select aria-label="Goal category" value={category} onChange={e => setCategory(e.target.value)}><option value="">All categories</option>{[...new Set(workspace.goals.map(g => g.category).filter(Boolean))].sort().map(c => <option key={c}>{c}</option>)}</select></div>
      {goals.length ? <div className="routine-library">{goals.map(goal => { const s = goalSummary(goal, workspace, today); return <article className="card panel routine-card" key={goal.id}><div className="panel-heading"><IconTile icon={Target} /><h2>{goal.title}</h2></div>
        <p className="muted">{goal.category || 'Uncategorized'} · {goalState(goal)}{goal.target_date ? ` · ${displayDate(goal.target_date)}` : ''}</p><strong>{s.percent}%</strong><Progress value={s.percent} total={100} label={`${goal.title} progress`} /><p className="muted">{s.next}</p><button className="button secondary" onClick={() => open(goal.id)}>Open goal <ChevronRight size={16} /></button></article> })}</div> : <section className="card panel"><Empty>{query || category ? 'No goals match these filters.' : `No ${view.toLowerCase()} goals yet. Create a goal that matters to you.`}</Empty></section>}
      <section className="card panel goal-upcoming"><h2>Upcoming milestones</h2>{upcoming.length ? <ul className="routine-history">{upcoming.map(({ goal, milestone }) => <li key={milestone.id}><button onClick={() => open(goal.id)}><span>{milestone.title}<small>{goal.title}</small></span><small>{milestone.target_date! < today ? 'Overdue · ' : ''}{displayDate(milestone.target_date!)}</small></button></li>)}</ul> : <Empty>Milestones with target dates will appear here.</Empty>}</section>
    </>}
    {editor && <GoalBuilder initial={editor} workspace={workspace} actions={actions} close={() => setEditor(null)} saved={id => { setView('Active'); setQuery(''); setCategory(''); open(id) }} />}
    {selected && taskEditor && <Modal title={taskEditor.isNew ? 'New goal task' : 'Edit goal task'} close={() => setTaskEditor(null)}><TaskForm task={taskEditor.task} workspace={workspace} save={async task => {
      if (taskEditor.isNew) await actions.mutate({ action: 'new_task', goal: selected, data: { task, milestone_id: task.milestone_id } }); else await taskActions.save(task)
      setTaskEditor(null)
    }} /></Modal>}
    {selected && entry && <Modal title="Log goal progress" close={() => { if (!busy) setEntry(null) }}><form className="form-stack" onSubmit={async e => { e.preventDefault(); if (await act('log', { ...entry, value: Number(entry.value) })) setEntry(null) }}>
      <label className="field">Progress amount<input data-initial-focus type="number" required min={0.001} max={1000000000000} step="any" value={entry.value} onChange={e => setEntry({ ...entry, value: e.target.value })} /></label>
      <label className="field">Entry note<input maxLength={10000} value={entry.notes} onChange={e => setEntry({ ...entry, notes: e.target.value })} /></label><p className="calendar-hint">Add an actual amount toward the target, not a replacement total. Unit: {selected.unit || 'amount'}.</p>
      {failure && <p className="form-error" role="alert">{failure}</p>}<button className="button primary" disabled={busy}>Save progress</button></form></Modal>}
    {selected && (confirmation || removeEntry) && <Modal title={removeEntry ? 'Remove progress entry?' : confirmation === 'delete' ? 'Delete goal?' : 'Confirm goal achieved?'} close={() => { if (!busy) { setConfirmation(null); setRemoveEntry(null) } }}>
      <p>{removeEntry ? 'Remove this amount from the logged total? Other entries are kept.' : confirmation === 'delete' ? 'Delete this goal, its milestones and progress history? Linked tasks, habits, routines and calendar events are kept.'
        : `Confirm the actual outcome is achieved: ${selected.success_criteria || selected.title}. Preparation tasks alone do not establish this.`}</p>
      {failure && <p className="form-error" role="alert">{failure}</p>}<div className="form-actions"><button className="button secondary" disabled={busy} onClick={() => { setConfirmation(null); setRemoveEntry(null) }}>Cancel</button>
        <button className={`button ${confirmation === 'complete' ? 'primary' : 'danger-button'}`} disabled={busy} onClick={async () => { const action = removeEntry ? 'remove_log' : confirmation!; if (await act(action, removeEntry ? { id: removeEntry } : undefined)) { if (action === 'delete') open(); setConfirmation(null); setRemoveEntry(null) } }}>{removeEntry ? 'Remove amount entry' : confirmation === 'delete' ? 'Delete goal and history' : 'Confirm achieved'}</button></div>
    </Modal>}
  </>
}
