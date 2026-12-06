import { useEffect, useId, useState, type FormEvent } from 'react'
import { Archive, ArrowLeft, Check, Folder, FolderPlus, Pencil, Plus, Repeat2, Search, Trash2, X } from 'lucide-react'
import { dateKey, displayDate, eventTime, type Project, type Task, type Workspace } from '../lib/model'
import { addDays, expandEvents } from '../lib/calendar'
import { matchesView, normalizeTask, planViews, sortedTasks, type PlanView, type TaskActions } from '../lib/tasks'
import { errorMessage } from '../lib/supabase'
import { Empty, IconTile, Modal, Progress } from './ui'

export function TaskForm({ task, workspace, save }: { task: Task; workspace: Workspace; save: (task: Task) => Promise<void> }) {
  const [draft, setDraft] = useState(task)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const categoryList = useId()
  const descriptionId = useId()
  function change<K extends keyof Task>(field: K, value: Task[K]) {
    setDraft((current) => ({ ...current, [field]: value }))
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    setFailure('')
    if (!draft.title.trim()) { setFailure('Enter a task title.'); return }
    if (draft.recurrence_rule && !draft.due_date) { setFailure('Choose a due date for a recurring task.'); return }
    if (draft.steps.some((step) => !step.title.trim())) { setFailure('Give each subtask a name or remove the empty subtask.'); return }
    setBusy(true)
    try {
      await save({ ...draft, title: draft.title.trim(), category: draft.category.trim(),
        steps: draft.steps.map((step, position) => ({ ...step, title: step.title.trim(), position })) })
    } catch (error) {
      setFailure(errorMessage(error))
    } finally { setBusy(false) }
  }
  return <form className="form-stack task-editor" onSubmit={submit}>
    <label className="field">Task title<input data-initial-focus required maxLength={160} value={draft.title}
      onChange={(event) => change('title', event.target.value)} placeholder="What needs to get done?" /></label>
    <div className="field"><label htmlFor={descriptionId}>Description</label>
      <textarea id={descriptionId} rows={3} maxLength={10000} value={draft.description}
        onChange={(event) => change('description', event.target.value)} placeholder="Add a little context…" /></div>
    <div className="form-grid">
      <label className="field">Due date<input type="date" value={draft.due_date ?? ''} onChange={(event) => change('due_date', event.target.value || null)} /></label>
      <div className="field"><label htmlFor="task-priority">Priority</label><select id="task-priority" value={draft.priority} onChange={(event) => change('priority', event.target.value as Task['priority'])}>
        <option>High</option><option>Medium</option><option>Low</option>
      </select></div>
      <label className="field">Category<input list={categoryList} maxLength={80} value={draft.category}
        onChange={(event) => change('category', event.target.value)} placeholder="e.g. School" /></label>
      <datalist id={categoryList}>{workspace.categories.map((category) => <option key={category} value={category} />)}</datalist>
      <label className="field">Estimated minutes<input type="number" min={1} max={10080} step={1} value={draft.estimated_minutes ?? ''}
        onChange={(event) => change('estimated_minutes', event.target.value ? Number(event.target.value) : null)} /></label>
      <div className="field"><label htmlFor="task-project">Project</label><select id="task-project" value={draft.project_id ?? ''} onChange={(event) => change('project_id', event.target.value || null)}>
        <option value="">No project</option>{workspace.projects.map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}
      </select></div>
      <div className="field"><label htmlFor="task-repeat">Repeat</label><select id="task-repeat" value={draft.recurrence_rule ?? ''} onChange={(event) => change('recurrence_rule', event.target.value || null)}>
        <option value="">Does not repeat</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option>
      </select></div>
    </div>
    {draft.recurrence_rule && <p className="muted task-hint">Completing this occurrence creates the next one with fresh subtasks. Changes apply to this occurrence and the next one it creates.</p>}
    <fieldset className="subtask-editor">
      <legend>Subtasks</legend>
      {draft.steps.map((step, index) => <div className="subtask-input" key={step.id}>
        <input aria-label={`Subtask ${index + 1}`} maxLength={160} value={step.title}
          onChange={(event) => change('steps', draft.steps.map((item) => item.id === step.id ? { ...item, title: event.target.value } : item))} />
        <button type="button" className="icon-button" aria-label={`Remove subtask ${index + 1}`}
          onClick={() => change('steps', draft.steps.filter((item) => item.id !== step.id))}><X size={16} /></button>
      </div>)}
      <button type="button" className="text-button" onClick={() => change('steps', [...draft.steps, {
        id: crypto.randomUUID(), title: '', position: draft.steps.length, completed_at: null,
      }])}><Plus size={15} /> Add subtask</button>
    </fieldset>
    {failure && <p className="form-error" role="alert">{failure}</p>}
    <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save task'}</button>
  </form>
}

function ProjectForm({ project, save }: { project: Project; save: (project: Project) => Promise<void> }) {
  const notesId = useId()
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const title = String(data.get('title')).trim()
    if (!title) { setFailure('Enter a project name.'); return }
    setBusy(true); setFailure('')
    try {
      await save({ ...project, title, notes: String(data.get('notes')), due_date: String(data.get('date')) || null })
    } catch (error) { setFailure(errorMessage(error)) } finally { setBusy(false) }
  }
  return <form className="form-stack" onSubmit={submit}>
    <label className="field">Project name<input data-initial-focus required maxLength={160} name="title" defaultValue={project.title} /></label>
    <label className="field">Project deadline<input type="date" name="date" defaultValue={project.due_date ?? ''} /></label>
    <div className="field"><label htmlFor={notesId}>Project notes</label>
      <textarea id={notesId} name="notes" rows={4} maxLength={10000} defaultValue={project.notes} /></div>
    {failure && <p className="form-error" role="alert">{failure}</p>}
    <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save project'}</button>
  </form>
}

export function TasksScreen({ workspace, now, view, selectView, toggle, pendingTask, actions }: {
  workspace: Workspace; now: Date; view: PlanView; selectView: (view: PlanView) => void;
  toggle: (task: Task) => void; pendingTask: string | null; actions: TaskActions;
}) {
  const [projectId, setProjectId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [priority, setPriority] = useState('')
  const [sort, setSort] = useState('Due date')
  const [editor, setEditor] = useState<Task | null>(() => workspace.tasks.find(task => task.id === new URLSearchParams(location.hash.split('?')[1]).get('task')) ?? null)
  useEffect(() => {
    const query = new URLSearchParams(location.hash.split('?')[1]); if (!query.has('task')) return
    query.delete('task'); history.replaceState(null, '', '#plan/tasks' + (query.size ? '?' + query.toString() : ''))
  }, [])
  const [projectEditor, setProjectEditor] = useState<Project | null>(null)
  const [deletingProject, setDeletingProject] = useState<Project | null>(null)
  const [deleting, setDeleting] = useState<Task | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const today = dateKey(now, workspace.preferences.timezone)
  const scheduleEnd = addDays(today, 32)
  const distantDates = [...new Set(workspace.events.filter((event) => !event.cancelled)
    .map((event) => event.all_day ? event.start_date! : dateKey(new Date(event.starts_at), workspace.preferences.timezone))
    .filter((date) => date >= scheduleEnd))]
  const scheduled = [...new Map([
    ...expandEvents(workspace.events, today, scheduleEnd, workspace.preferences.timezone),
    ...distantDates.flatMap((date) => expandEvents(workspace.events, date, addDays(date, 1), workspace.preferences.timezone)),
  ].map((event) => [event.key, event])).values()]
  const project = workspace.projects.find((item) => item.id === projectId)
  const projectTasks = workspace.tasks.filter((task) => !projectId || task.project_id === projectId)
  const activeProjectTasks = projectTasks.filter((task) => !task.archived_at)
  const done = activeProjectTasks.filter((task) => task.completed_at).length
  const term = query.trim().toLowerCase()
  const tasks = sortedTasks(projectTasks.filter((task) =>
    matchesView(task, today, view) && (!priority || task.priority === priority) && (!category || task.category === category) &&
    (!term || [task.title, task.description, task.category, ...task.steps.map((step) => step.title)].join(' ').toLowerCase().includes(term))), sort)
  async function act(operation: () => Promise<void>) {
    setBusy(true); setFailure('')
    try { await operation() } catch (error) { setFailure(errorMessage(error)) } finally { setBusy(false) }
  }
  function newTask() {
    setEditor(normalizeTask({ id: crypto.randomUUID(), title: '', category: '', priority: 'Medium',
      completed_at: null, due_date: view === 'Today' ? today : null, project_id: projectId, version: 0 }))
  }
  return <>
    <section className="welcome task-page-heading">
      <div><p className="date-label">Plan / Tasks</p><h1>{project?.title ?? 'Tasks'}<span className="greeting-period">.</span></h1>
        <p className="muted">{project ? 'A clear view of the work ahead.' : 'Make space for what matters. One task at a time.'}</p></div>
      <button className="button primary" onClick={newTask}><Plus size={17} /> New task</button>
    </section>
    <div className="task-layout">
      <aside className="card task-sidebar">
        <button className={!projectId ? 'project-link selected' : 'project-link'} onClick={() => setProjectId(null)}>
          <IconTile icon={Folder} /><strong>All projects</strong>
        </button>
        <div className="project-label"><h2>Projects</h2><button className="icon-button" aria-label="New project"
          onClick={() => setProjectEditor({ id: crypto.randomUUID(), title: '', notes: '', due_date: null, version: 0 })}><FolderPlus size={17} /></button></div>
        {workspace.projects.length ? workspace.projects.map((item) => <button key={item.id}
          className={projectId === item.id ? 'project-link selected' : 'project-link'} onClick={() => {
            setProjectId(item.id); selectView('All Tasks'); setQuery(''); setCategory(''); setPriority('')
          }}><Folder size={17} /><span>{item.title}</span><small>{workspace.tasks.filter((task) => task.project_id === item.id && !task.archived_at && !task.completed_at).length}</small></button>)
          : <Empty>Create a project to group related tasks.</Empty>}
      </aside>
      <div className="task-main">
        {project && <section className="card panel project-detail">
          <div className="panel-heading"><button className="text-button" onClick={() => setProjectId(null)}><ArrowLeft size={15} /> All projects</button>
            <div className="routine-actions"><button className="text-button" onClick={() => setProjectEditor(project)}><Pencil size={14} /> Edit project</button>
              <button className="text-button" onClick={() => { setFailure(''); setDeletingProject(project) }}><Trash2 size={14} /> Delete project</button></div></div>
          {project.notes && <p className="project-notes">{project.notes}</p>}
          <p className="project-progress">{done} of {activeProjectTasks.length} tasks complete{project.due_date && ` · Due ${displayDate(project.due_date)}`}</p>
          <Progress value={done} total={activeProjectTasks.length} label="Project progress" />
        </section>}
        <section className="card task-board">
          <div className="task-tabs" role="group" aria-label="Task views">{planViews.map((item) => <button key={item}
            aria-pressed={view === item} className={view === item ? 'active' : ''} onClick={() => selectView(item)}>{item}
            <small>{projectTasks.filter((task) => matchesView(task, today, item)).length}</small></button>)}</div>
          <div className="task-filters">
            <label className="search-field"><Search size={17} /><input type="search" aria-label="Search tasks" placeholder="Search tasks…" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
            <select aria-label="Filter priority" value={priority} onChange={(event) => setPriority(event.target.value)}><option value="">All priorities</option><option>High</option><option>Medium</option><option>Low</option></select>
            <select aria-label="Filter category" value={category} onChange={(event) => setCategory(event.target.value)}><option value="">All categories</option>{workspace.categories.map((item) => <option key={item}>{item}</option>)}</select>
            <select aria-label="Sort tasks" value={sort} onChange={(event) => setSort(event.target.value)}>{['Due date', 'Priority', 'Title', 'Newest'].map((item) => <option key={item}>{item}</option>)}</select>
          </div>
          <div className="task-list-heading"><h2>{view}</h2><span>{tasks.length} {tasks.length === 1 ? 'task' : 'tasks'}</span></div>
          {failure && <p className="form-error" role="alert">{failure}</p>}
          {tasks.length ? <ul className="managed-tasks">{tasks.map((task) => <li key={task.id} className="managed-task">
            <div className="managed-task-top">
              <button type="button" className={`task-check ${task.completed_at ? 'checked' : ''}`} role="checkbox"
                aria-label={task.title} aria-checked={Boolean(task.completed_at)} disabled={pendingTask !== null || busy || Boolean(task.archived_at)} onClick={() => toggle(task)}>
                {task.completed_at && <Check size={14} />}</button>
              <button className={`task-title-button ${task.completed_at ? 'completed-title' : ''}`} onClick={() => setEditor(task)}>{task.title}</button>
              <span className={`priority ${task.priority.toLowerCase()}`}><i />{task.priority}</span>
            </div>
            {task.description && <p className="task-description">{task.description}</p>}
            <div className="task-meta">
              {task.due_date && <span className={task.due_date < today && !task.completed_at ? 'overdue' : ''}>{task.due_date < today && !task.completed_at ? 'Overdue · ' : ''}{displayDate(task.due_date)}</span>}
              {task.category && <span>{task.category}</span>}
              {task.estimated_minutes && <span>{task.estimated_minutes} min</span>}
              {!projectId && task.project_id && <span>{workspace.projects.find((item) => item.id === task.project_id)?.title}</span>}
              {task.goal_id && <a href={`#goals/detail?goal=${task.goal_id}`}>{workspace.goals.find(goal => goal.id === task.goal_id)?.title || 'Linked goal'}</a>}
              {task.recurrence_rule && <span><Repeat2 size={12} />{task.recurrence_rule}</span>}
              {scheduled.filter((event) => event.task_id === task.id).slice(0, 2).map((event) =>
                <a className="task-scheduled" key={event.key} href={`#plan/calendar?date=${event.all_day ? event.start_date : dateKey(new Date(event.starts_at), workspace.preferences.timezone)}`}>Scheduled · {event.all_day ? event.start_date
                  : `${displayDate(dateKey(new Date(event.starts_at), workspace.preferences.timezone))} ${eventTime(event.starts_at, workspace.preferences.timezone)}`}</a>)}
              {!task.archived_at && !task.completed_at && <a className="text-button" href={`#plan/calendar?date=${today}&task=${encodeURIComponent(task.id)}`}>Schedule</a>}
              <div className="task-row-actions">
                <button className="icon-button" aria-label={`Edit ${task.title}`} onClick={() => setEditor(task)}><Pencil size={15} /></button>
                <button className="icon-button" aria-label={`${task.archived_at ? 'Restore' : 'Archive'} ${task.title}`} disabled={busy || pendingTask !== null}
                  onClick={() => void act(() => actions.archive(task))}><Archive size={15} /></button>
                <button className="icon-button" aria-label={`Delete ${task.title}`} onClick={() => setDeleting(task)}><Trash2 size={15} /></button>
              </div>
            </div>
            {task.steps.length > 0 && <details className="task-subtasks"><summary>Subtasks · {task.steps.filter((step) => step.completed_at).length} / {task.steps.length}</summary>
              {task.steps.map((step) => <label key={step.id} className="subtask-check"><input type="checkbox" checked={Boolean(step.completed_at)}
                disabled={busy || pendingTask !== null || Boolean(task.archived_at)} onChange={() => void act(() => actions.step(task, step))} />
                <span className={step.completed_at ? 'completed-title' : ''}>{step.title}</span></label>)}</details>}
          </li>)}</ul> : <div className="tasks-empty"><IconTile icon={Check} /><h3>{query || priority || category ? 'No matching tasks' : 'A little breathing room'}</h3>
            <p>{query || priority || category ? 'Try another search or adjust your filters.' : 'Tasks in this view will appear here.'}</p>
            <button className="text-button" onClick={newTask}><Plus size={15} /> Add a task</button></div>}
        </section>
      </div>
    </div>
    {editor && <Modal title={editor.version ? 'Edit task' : 'New task'} close={() => setEditor(null)}>
      {editor.version > 0 && <a className="button secondary" href={`#wellness/focus?task=${encodeURIComponent(editor.id)}`}>Start Focus</a>}
      {editor.version > 0 && !editor.archived_at && <a className="button secondary" href={`#plan/calendar?date=${today}&task=${encodeURIComponent(editor.id)}`}>Schedule on calendar</a>}
      <TaskForm task={editor} workspace={workspace} save={async (task) => { await actions.save(task); setEditor(null) }} />
    </Modal>}
    {projectEditor && <Modal title={projectEditor.version ? 'Edit project' : 'New project'} close={() => setProjectEditor(null)}>
      <ProjectForm project={projectEditor} save={async (record) => {
        await actions.saveProject(record); setProjectId(record.id); selectView('All Tasks'); setProjectEditor(null)
      }} />
    </Modal>}
    {deleting && <Modal title="Delete task?" close={() => { if (!busy) setDeleting(null) }}>
      <p className="muted">Delete “{deleting.title}” and its subtasks? This removes this occurrence permanently.</p>
      {failure && <p className="form-error" role="alert">{failure}</p>}
      <div className="form-actions"><button className="button secondary" disabled={busy} onClick={() => setDeleting(null)}>Keep task</button>
        <button className="button danger-button" disabled={busy} onClick={() => void act(async () => { await actions.remove(deleting); setDeleting(null) })}>Delete task</button></div>
    </Modal>}
    {deletingProject && <Modal title="Delete project and all its tasks?" close={() => { if (!busy) setDeletingProject(null) }}>
      <p className="muted">Permanently delete “{deletingProject.title}” and every task in this project, including completed and archived tasks, plus their subtasks? This cannot be undone.</p>
      <p className="calendar-hint">Linked calendar events stay on your calendar without their task links. Other projects and their tasks are kept.</p>
      {failure && <p className="form-error" role="alert">{failure}</p>}
      <div className="form-actions"><button className="button secondary" disabled={busy} onClick={() => setDeletingProject(null)}>Keep project</button>
        <button className="button danger-button" disabled={busy} onClick={() => void act(async () => {
          await actions.removeProject(deletingProject); setDeletingProject(null); setProjectId(null); selectView('All Tasks'); setQuery(''); setCategory(''); setPriority('')
        })}>{busy ? 'Deleting…' : 'Delete project and all tasks'}</button></div>
    </Modal>}
  </>
}
