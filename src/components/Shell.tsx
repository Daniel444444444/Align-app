import { lazy, Suspense, useEffect, useState } from 'react'
import {
  Bell, CalendarDays, ChevronRight, CircleHelp, Heart, LayoutGrid, LogIn, LogOut,
  Plus, Search, Settings2, Sparkles, Target, UserRound,
} from 'lucide-react'
import { dateKey, eventTime, todayRecords, type Preferences, type Priority, type Task, type Workspace } from '../lib/model'
import { Dashboard, type Section } from './Dashboard'
import { PreferencesForm, QuickAddForm } from './Forms'
import { Sections, taskView, type PlanView } from './Sections'
import { normalizeTask, type TaskActions } from '../lib/tasks'
import { Empty, IconTile, Modal, Wordmark } from './ui'

const TasksScreen = lazy(() => import('./Tasks').then((module) => ({ default: module.TasksScreen })))

const navigation = [
  { label: 'Today', icon: LayoutGrid },
  { label: 'Plan', icon: CalendarDays },
  { label: 'Goals', icon: Target },
  { label: 'Wellness', icon: Heart },
  { label: 'AI', icon: Sparkles },
] as const

function currentSection(): Section {
  return navigation.find(({ label }) => `#${label.toLowerCase()}` === window.location.hash)?.label ?? 'Today'
}

interface ShellProps {
  taskActions: TaskActions
  workspace: Workspace
  now: Date
  demo: boolean
  email?: string
  pendingTask: string | null
  status: string
  failure: string
  toggle: (task: Task) => void
  add: (title: string, priority: Priority, date: string | null) => Promise<void>
  updatePreferences: (preferences: Preferences) => Promise<void>
  account: () => void
  previewOnboarding?: () => void
}

function SearchPanel({ workspace, now, openResult }: {
  workspace: Workspace; now: Date; openResult: (section: Section, view?: PlanView) => void
}) {
  const [query, setQuery] = useState('')
  const { events, today } = todayRecords(workspace, now)
  const records = [
    ...workspace.tasks.map((task) => ({ ...task, kind: 'Task', section: 'Plan' as const, view: taskView(task, today) })),
    ...events.map((event) => ({ ...event, kind: 'Event', section: 'Today' as const })),
    ...workspace.goals.map((goal) => ({ ...goal, kind: 'Goal', section: 'Goals' as const })),
  ]
  const term = query.trim().toLowerCase()
  const matches = term ? records.filter((item) => item.title.toLowerCase().includes(term)).slice(0, 12) : []
  return <div className="form-stack">
    <label className="search-field"><Search size={19} /><input data-initial-focus type="search" value={query}
      aria-label="Search tasks, today's events and goals" placeholder="Search tasks, today’s events and goals"
      onChange={(event) => setQuery(event.target.value)} /></label>
    {term && (matches.length ? <ul className="search-results">
      {matches.map((item) => <li key={item.id}><button onClick={() => openResult(item.section, 'view' in item ? item.view : undefined)}>
        <span>{item.title}</span><small>{item.kind}</small><ChevronRight size={16} />
      </button></li>)}
    </ul> : <Empty>No matching records.</Empty>)}
  </div>
}

export function Shell(props: ShellProps) {
  const { workspace, now, demo, email, pendingTask, status, failure, toggle, add, updatePreferences, account, previewOnboarding } = props
  const [section, setSection] = useState(currentSection)
  const [planView, setPlanView] = useState<PlanView>('Today')
  const [planReset, setPlanReset] = useState(0)
  const [modal, setModal] = useState<'search' | 'add' | 'notifications' | 'settings' | null>(null)
  const timezone = workspace.preferences.timezone
  const name = workspace.preferences.name || (demo ? 'Demo workspace' : 'My account')
  const initials = (workspace.preferences.name || email || 'A').split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('')

  useEffect(() => {
    function change() {
      setSection(currentSection())
      window.scrollTo(0, 0)
    }
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        if (!document.querySelector('dialog[open]')) setModal('search')
      }
    }
    window.addEventListener('hashchange', change)
    window.addEventListener('keydown', shortcut)
    return () => {
      window.removeEventListener('hashchange', change)
      window.removeEventListener('keydown', shortcut)
    }
  }, [])

  useEffect(() => {
    document.title = `Align · ${section}`
  }, [section])

  function navigate(next: Section, view?: PlanView) {
    if (view) setPlanView(view)
    if (next === 'Plan' && view) setPlanReset((current) => current + 1)
    window.location.hash = next.toLowerCase()
    if (next === section) window.scrollTo(0, 0)
  }

  function menu(mobile: boolean) {
    return <nav className={mobile ? 'mobile-nav' : 'sidebar-nav'} aria-label={mobile ? 'Mobile navigation' : 'Main navigation'}>
      {navigation.map(({ label, icon: Icon }) => <a href={`#${label.toLowerCase()}`} className={section === label ? 'active' : ''}
        aria-current={section === label ? 'page' : undefined} key={label}>
        <Icon size={20} strokeWidth={1.85} /><span>{label === 'AI' && !mobile ? 'Align AI' : label}</span>
        {!mobile && section === label && <ChevronRight className="nav-arrow" size={15} />}
      </a>)}
    </nav>
  }

  const close = () => setModal(null)

  return <div className="app-shell">
    <aside className="sidebar">
      <a className="brand-link" href="#today" aria-label="Align Today"><Wordmark /></a>
      <p className="nav-label">Workspace</p>
      {menu(false)}
      <div className="sidebar-bottom">
        {demo && <div className="demo-card">
          <IconTile icon={CircleHelp} />
          <strong>Demo workspace</strong>
          <p>Explore with sample data saved on this device.</p>
          <button className="text-button" onClick={account}>Account access <ChevronRight size={14} /></button>
        </div>}
        <button className="profile-button" onClick={() => setModal('settings')} aria-label="Profile and settings">
          <span className="avatar">{initials}</span>
          <span><strong>{name}</strong><small>Settings</small></span>
          <Settings2 className="profile-gear" size={17} />
        </button>
      </div>
    </aside>

    <div className="workspace">
      <header className="topbar">
        <div className="topbar-inner">
          <a className="mobile-brand brand-link" href="#today" aria-label="Align Today"><Wordmark /></a>
          <div className="breadcrumb"><span>Workspace</span><ChevronRight size={13} /><strong>{section === 'AI' ? 'Align AI' : section}</strong></div>
          {demo && <span className="demo-badge"><i /> Demo mode</span>}
          <div className="top-actions">
            <button className="search-button" onClick={() => setModal('search')} aria-label="Search workspace">
              <Search size={17} /><span>Search</span><kbd>Ctrl K</kbd>
            </button>
            <button className="icon-button notification-button" onClick={() => setModal('notifications')} aria-label="Notifications">
              <Bell size={19} />{workspace.reminders.length > 0 && <i />}
            </button>
            <button className="icon-button mobile-settings" onClick={() => setModal('settings')} aria-label="Profile and settings"><UserRound size={19} /></button>
            <button className="button primary quick-button" onClick={() => setModal('add')} aria-label="Quick add"><Plus size={18} /><span>Quick add</span></button>
          </div>
        </div>
      </header>
      <main className="main-content" id="main-content">
        {failure && <p role="alert" className="app-notice form-error">{failure}</p>}
        <div role="status" className={status ? 'app-notice form-status' : 'sr-only'}>{status}</div>
        {section === 'Today' ? <Dashboard workspace={workspace} now={now} demo={demo} navigate={navigate} toggle={toggle} pendingTask={pendingTask} />
          : section === 'Plan' ? <Suspense fallback={<p className="muted" role="status">Loading tasks…</p>}>
            <TasksScreen key={planReset} workspace={workspace} now={now} view={planView}
              selectView={setPlanView} toggle={toggle} pendingTask={pendingTask} actions={props.taskActions} />
          </Suspense>
          : <Sections section={section} workspace={workspace} demo={demo} />}
      </main>
    </div>
    {menu(true)}

    {modal === 'search' && <Modal title="Search workspace" close={close}>
      <SearchPanel workspace={workspace} now={now} openResult={(next, view) => { navigate(next, view); close() }} />
    </Modal>}
    {modal === 'add' && <Modal title="Quick add task" close={close}>
      <QuickAddForm date={dateKey(now, timezone)} save={async (title, priority, date) => {
        await add(title, priority, date)
        const view = taskView(normalizeTask({ id: '', title, priority, due_date: date, category: '', completed_at: null }), dateKey(now, timezone))
        if (view !== 'Today' || section !== 'Today') navigate('Plan', view)
        close()
      }} />
    </Modal>}
    {modal === 'notifications' && <Modal title="Notifications" close={close}>
      {workspace.reminders.length ? <ul className="record-list">{workspace.reminders.map((reminder) =>
        <li className="summary-row" key={reminder.id}><span>{reminder.title}</span><small>{eventTime(reminder.remind_at, timezone)}</small></li>
      )}</ul> : <Empty>You’re all caught up. There are no new reminders.</Empty>}
    </Modal>}
    {modal === 'settings' && <Modal title="Profile and settings" close={close}>
      {email && <p className="account-email">{email}</p>}
      <PreferencesForm values={workspace.preferences} save={async (preferences) => {
        await updatePreferences(preferences)
        close()
      }} />
      <div className="settings-footer">
        {previewOnboarding && <button className="text-button" onClick={previewOnboarding}>Preview onboarding</button>}
        <button className="text-button" onClick={() => { close(); account() }}>
          {demo ? <LogIn size={17} /> : <LogOut size={17} />}{demo ? 'Account access' : 'Sign out'}
        </button>
      </div>
    </Modal>}
  </div>
}
