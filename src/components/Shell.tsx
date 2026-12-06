import { lazy, Suspense, useEffect, useState } from 'react'
import {
  Bell, CalendarDays, ChevronRight, CircleHelp, Heart, LayoutGrid, LogIn, LogOut,
  Plus, Search, Settings2, Sparkles, Target, Timer, UserRound,
} from 'lucide-react'
import { dateKey, todayRecords, type Preferences, type Priority, type Task, type Workspace } from '../lib/model'
import { Dashboard, type Section } from './Dashboard'
import { PreferencesForm } from './Forms'
import { Sections, taskView, type PlanView } from './Sections'
import { normalizeTask, type TaskActions } from '../lib/tasks'
import { Dismissible, Empty, IconTile, Modal, Wordmark } from './ui'
import { addDays, type CalendarMutation } from '../lib/calendar'
import type { RoutineActions } from '../lib/routines'
import type { HabitActions } from '../lib/habits'
import type { GoalActions } from '../lib/goals'
import type { DashboardMutation } from '../lib/dashboard'
import type { PlanKind, ProposalActions } from '../lib/ai-plans'
import type {ScheduleAction,SchedulingActions}from'../lib/scheduling'
import type { FeedbackActions, FeedbackSettings } from '../lib/feedback'
import { activeFocus, type FocusActions } from '../lib/focus'
import type { WellnessActions } from '../lib/wellness'
import { useNotifications } from '../lib/notification-client'
import { InstallHelp } from './MobileSupport'
import { AccountPrivacy } from './AccountPrivacy'

const NotificationCenter = lazy(() => import('./Notifications').then(module => ({ default: module.NotificationCenter })))
const QuickAdd = lazy(() => import('./QuickAdd').then(module => ({ default: module.QuickAdd })))
const TasksScreen = lazy(() => import('./Tasks').then((module) => ({ default: module.TasksScreen })))
const CalendarScreen = lazy(() => import('./Calendar').then((module) => ({ default: module.CalendarScreen })))
const RoutinesScreen = lazy(() => import('./Routines').then((module) => ({ default: module.RoutinesScreen })))
const HabitsScreen = lazy(() => import('./Habits').then((module) => ({ default: module.HabitsScreen })))
const GoalsScreen = lazy(() => import('./Goals').then((module) => ({ default: module.GoalsScreen })))
const AnalyticsScreen = lazy(() => import('./Analytics').then((module) => ({ default: module.AnalyticsScreen })))
const AIAssistant = lazy(() => import('./AIAssistant').then((module) => ({ default: module.AIAssistant })))
const AIPlanGenerator = lazy(() => import('./AIPlanGenerator').then(module => ({ default: module.AIPlanGenerator })))
const SmartPlanner=lazy(()=>import('./SmartPlanner').then(module=>({default:module.SmartPlanner})))
const FeedbackScreen = lazy(() => import('./Feedback').then(module => ({ default: module.FeedbackScreen })))
const DailyFeedback = lazy(() => import('./Feedback').then(module => ({ default: module.DailyFeedback })))
const ScreenTimeScreen = lazy(() => import('./Focus').then(module => ({ default: module.ScreenTimeScreen })))
const FocusScreen = lazy(() => import('./Focus').then(module => ({ default: module.FocusScreen })))
const WellnessScreen = lazy(() => import('./Wellness').then(module => ({ default: module.WellnessScreen })))
const TodayWellness = lazy(() => import('./Wellness').then(module => ({ default: module.TodayWellness })))

function calendarHashDate() {
  const date = new URLSearchParams(window.location.hash.split('?')[1]).get('date')
  try { return date ? addDays(date, 0) : undefined } catch { return undefined }
}

const navigation = [
  { label: 'Today', icon: LayoutGrid },
  { label: 'Plan', icon: CalendarDays },
  { label: 'Goals', icon: Target },
  { label: 'Wellness', icon: Heart },
  { label: 'AI', icon: Sparkles },
] as const

function currentSection(): Section {
  if (window.location.hash.startsWith('#plan/')) return 'Plan'
  if (window.location.hash.startsWith('#goals/')) return 'Goals'
  if (window.location.hash.startsWith('#ai/')) return 'AI'
  if (window.location.hash.startsWith('#wellness/')) return 'Wellness'
  return navigation.find(({ label }) => `#${label.toLowerCase()}` === window.location.hash)?.label ?? 'Today'
}

interface ShellProps {
  wellnessActions: WellnessActions
  wellnessScope: string
  focusActions: FocusActions
  feedbackActions: FeedbackActions
  schedulingActions: SchedulingActions
  proposalActions: ProposalActions
  saveDashboard: (mutation: DashboardMutation) => Promise<void>
  goalActions: GoalActions
  habitActions: HabitActions
  routineActions: RoutineActions
  changeCalendar: (mutation: CalendarMutation) => Promise<void>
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
  workspace: Workspace; now: Date; openResult: (section: Section, view?: PlanView, calendarDate?: string, goalId?: string) => void
}) {
  const [query, setQuery] = useState('')
  const { today } = todayRecords(workspace, now)
  const records = [
    ...workspace.tasks.map((task) => ({ ...task, kind: 'Task', section: 'Plan' as const, view: taskView(task, today) })),
    ...workspace.events.filter((event) => !event.cancelled).map((event) => ({ ...event, kind: 'Event', section: 'Plan' as const,
      calendarDate: event.all_day ? event.start_date! : dateKey(new Date(event.starts_at), workspace.preferences.timezone) })),
    ...workspace.goals.map((goal) => ({ ...goal, kind: 'Goal', section: 'Goals' as const, goalId: goal.id })),
  ]
  const term = query.trim().toLowerCase()
  const matches = term ? records.filter((item) => item.title.toLowerCase().includes(term)).slice(0, 12) : []
  return <div className="form-stack">
    <label className="search-field"><Search size={19} /><input data-initial-focus type="search" value={query}
      aria-label="Search tasks, events and goals" placeholder="Search tasks, events and goals"
      onChange={(event) => setQuery(event.target.value)} /></label>
    {term && (matches.length ? <ul className="search-results">
      {matches.map((item) => <li key={item.id}><button onClick={() => openResult(item.section, 'view' in item ? item.view : undefined,
        'calendarDate' in item ? item.calendarDate : undefined, 'goalId' in item ? item.goalId : undefined)}>
        <span>{item.title}</span><small>{item.kind}</small><ChevronRight size={16} />
      </button></li>)}
    </ul> : <Empty>No matching records.</Empty>)}
  </div>
}

export function Shell(props: ShellProps) {
  const [wellnessView, setWellnessView] = useState(() => location.hash.startsWith('#wellness/screen-time') ? 'screen-time' : location.hash.startsWith('#wellness/focus') ? 'focus' : location.hash.startsWith('#wellness/overwhelm') ? 'overwhelm' : 'dashboard')
  const [plannerTasks, setPlannerTasks] = useState<string[]>([]), [plannerCapacity, setPlannerCapacity] = useState<number | undefined>()
  const [focusTask, setFocusTask] = useState(() => location.hash.startsWith('#wellness') ? new URLSearchParams(location.hash.split('?')[1]).get('task') ?? undefined : undefined)
  const [focusGoal, setFocusGoal] = useState(() => location.hash.startsWith('#wellness') ? new URLSearchParams(location.hash.split('?')[1]).get('goal') ?? undefined : undefined)
  const [schedulerDate, setSchedulerDate] = useState<string | undefined>()
  const [feedbackPreferences, setFeedbackPreferences] = useState<FeedbackSettings | null>(null)
  const [reviewOpen, setReviewOpen] = useState(() => window.location.hash.startsWith('#ai/review'))
  useEffect(() => {
    let active = true
    void props.feedbackActions.preferences().then(p => { if (active) setFeedbackPreferences(current => current && current.version > p.version ? current : p) }).catch(() => { /* The manual review shows setup/retry errors without blocking the workspace. */ })
    const route = () => setReviewOpen(window.location.hash.startsWith('#ai/review'))
    window.addEventListener('hashchange', route)
    return () => { active = false; window.removeEventListener('hashchange', route) }
  }, [])
  const[scheduler,setScheduler]=useState<ScheduleAction|null>(null)
  const [generator, setGenerator] = useState<PlanKind | null>(null)
  const { workspace, now, demo, email, pendingTask, status, failure, toggle, add, updatePreferences, account, previewOnboarding } = props
  const [section, setSection] = useState(currentSection)
  const [planView, setPlanView] = useState<PlanView>(()=>new URLSearchParams(window.location.hash.split('?')[1]).get('view')==='all'?'All Tasks':'Today')
  const [planReset, setPlanReset] = useState(0)
  const [planTab, setPlanTab] = useState<'tasks' | 'calendar'>(() => window.location.hash.startsWith('#plan/calendar') ? 'calendar' : 'tasks')
  const [goalsTab, setGoalsTab] = useState<'goals' | 'routines' | 'habits' | 'analytics'>(() => window.location.hash.startsWith('#goals/analytics') ? 'analytics' : window.location.hash.startsWith('#goals/habits') ? 'habits' : window.location.hash.startsWith('#goals/routines') ? 'routines' : 'goals')
  const [routineFocus, setRoutineFocus] = useState(() => new URLSearchParams(window.location.hash.split('?')[1]).get('routine') ?? undefined)
  const [routineDate, setRoutineDate] = useState(() => calendarHashDate())
  const [habitFocus, setHabitFocus] = useState(() => new URLSearchParams(window.location.hash.split('?')[1]).get('habit') ?? undefined)
  const [goalFocus, setGoalFocus] = useState(() => new URLSearchParams(window.location.hash.split('?')[1]).get('goal') ?? undefined)
  const [calendarTask, setCalendarTask] = useState(() => new URLSearchParams(window.location.hash.split('?')[1]).get('task') ?? undefined)
  const [calendarFocus, setCalendarFocus] = useState(() => (window.location.hash.startsWith('#plan/calendar') ? calendarHashDate() : undefined) ?? dateKey(now, workspace.preferences.timezone))
  const [calendarReset, setCalendarReset] = useState(0)
  const [modal, setModal] = useState<'search' | 'add' | 'notifications' | 'settings' | null>(null)
  const [privacyBusy, setPrivacyBusy] = useState(false)
  const [notificationSettingsOpen, setNotificationSettingsOpen] = useState(false)
  const notifications = useNotifications(workspace, demo, props.wellnessScope, () => { setNotificationSettingsOpen(false); setModal('notifications') })
  const timezone = workspace.preferences.timezone
  const name = workspace.preferences.name || (demo ? 'Demo workspace' : 'My account')
  const initials = (workspace.preferences.name || email || 'A').split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('')

  useEffect(() => {
    function change() {
      setWellnessView(location.hash.startsWith('#wellness/screen-time') ? 'screen-time' : location.hash.startsWith('#wellness/focus') ? 'focus' : location.hash.startsWith('#wellness/overwhelm') ? 'overwhelm' : 'dashboard')
      setFocusTask(location.hash.startsWith('#wellness') ? new URLSearchParams(location.hash.split('?')[1]).get('task') ?? undefined : undefined)
      setFocusGoal(location.hash.startsWith('#wellness') ? new URLSearchParams(location.hash.split('?')[1]).get('goal') ?? undefined : undefined)
      setSection(currentSection())
      setPlanTab(window.location.hash.startsWith('#plan/calendar') ? 'calendar' : 'tasks')
      if(window.location.hash.startsWith('#plan/tasks?view=all')){setPlanView('All Tasks');setPlanReset(current=>current+1)}
      setGoalsTab(window.location.hash.startsWith('#goals/analytics') ? 'analytics' : window.location.hash.startsWith('#goals/habits') ? 'habits' : window.location.hash.startsWith('#goals/routines') ? 'routines' : 'goals')
      if (window.location.hash.startsWith('#plan/tasks?task=')) setPlanReset(current => current + 1)
      setRoutineFocus(new URLSearchParams(window.location.hash.split('?')[1]).get('routine') ?? undefined)
      setRoutineDate(calendarHashDate())
      setHabitFocus(new URLSearchParams(window.location.hash.split('?')[1]).get('habit') ?? undefined)
      setGoalFocus(new URLSearchParams(window.location.hash.split('?')[1]).get('goal') ?? undefined)
      const nextTask = window.location.hash.startsWith('#plan/calendar') ? new URLSearchParams(window.location.hash.split('?')[1]).get('task') ?? undefined : undefined
      setCalendarTask(nextTask)
      const calendarDate = window.location.hash.startsWith('#plan/calendar') ? calendarHashDate() : undefined
      if (calendarDate || nextTask) { if (calendarDate) setCalendarFocus(calendarDate); setCalendarReset((current) => current + 1) }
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
    if (next === 'Plan') setPlanTab('tasks')
    window.location.hash = next.toLowerCase()
    if (next === section) window.scrollTo(0, 0)
  }
  function openRoutine(id?: string, date?: string) {
    const query = new URLSearchParams()
    if (id) query.set('routine', id)
    if (date) query.set('date', date)
    window.location.hash = 'goals/routines' + (query.size ? '?' + query.toString() : '')
  }
  function openGoal(id?: string) { window.location.hash = id ? 'goals/detail?goal=' + encodeURIComponent(id) : 'goals' }
  function scheduleGoalTask(task: Task) { window.location.hash = `plan/calendar?date=${dateKey(now, workspace.preferences.timezone)}&task=${encodeURIComponent(task.id)}` }

  function menu(mobile: boolean) {
    return <nav className={mobile ? 'mobile-nav' : 'sidebar-nav'} aria-label={mobile ? 'Mobile navigation' : 'Main navigation'}>
      {navigation.map(({ label, icon: Icon }) => <a href={`#${label.toLowerCase()}`} className={section === label ? 'active' : ''}
        aria-current={section === label ? 'page' : undefined} key={label}>
        <Icon size={20} strokeWidth={1.85} /><span>{label === 'AI' && !mobile ? 'Align AI' : label}</span>
        {!mobile && section === label && <ChevronRight className="nav-arrow" size={15} />}
      </a>)}
    </nav>
  }

  const close = () => { if (!privacyBusy) setModal(null) }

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
      <header className={`topbar ${demo?'demo-topbar':''}`}>
        <div className="topbar-inner">
          <a className="mobile-brand brand-link" href="#today" aria-label="Align Today"><Wordmark /></a>
          <div className="breadcrumb"><span>Workspace</span><ChevronRight size={13} /><strong>{section === 'AI' ? 'Align AI' : section}</strong></div>
          {demo && <span className="demo-badge"><i /> Demo mode</span>}
          <div className="top-actions">
            <button className="icon-button"aria-label="Quick capture"title="Quick capture"onClick={()=>setScheduler('capture')}><Sparkles size={18}/></button>
            <button className="search-button" onClick={() => setModal('search')} aria-label="Search workspace">
              <Search size={17} /><span>Search</span><kbd>Ctrl K</kbd>
            </button>
            <span className="sr-only" id="notification-unread-count">{notifications.data.unread_count} unread reminders</span>
            <button className="icon-button notification-button" onClick={() => { setNotificationSettingsOpen(false); setModal('notifications') }} aria-label="Notifications" aria-describedby="notification-unread-count">
              <Bell size={19} />{notifications.data.unread_count > 0 && <i />}
            </button>
            <button className="icon-button mobile-settings" onClick={() => setModal('settings')} aria-label="Profile and settings"><UserRound size={19} /></button>
            <button className="button primary quick-button" onClick={() => setModal('add')} aria-label="Quick add"><Plus size={18} /><span>Quick add</span></button>
          </div>
        </div>
      </header>
      <main className="main-content" id="main-content">
        {activeFocus(workspace.focus) && <a className="button secondary focus-active-link" href="#wellness/focus"><Timer size={15} />{activeFocus(workspace.focus)!.status === 'paused' ? 'Focus paused · return' : 'Session active · return'}</a>}
        {section === 'Today' && <>{!workspace.dashboard?.settings.hidden.includes('future') && <Dismissible label="Hide wellness shortcut" dismiss={() => props.saveDashboard({ kind: 'settings', hidden: [...(workspace.dashboard?.settings.hidden ?? []), 'future'], collapsed: workspace.dashboard?.settings.collapsed ?? [], version: workspace.dashboard?.settings.version ?? 0 })}><a className="button secondary wellness-today-shortcut" href="#wellness/overwhelm">Overwhelm Mode · choose a smaller next step</a></Dismissible>}{workspace.wellness?.settings.show_today && <Dismissible label="Hide mood check-in" dismiss={() => props.wellnessActions.preferences({ ...workspace.wellness!.settings, show_today: false })}><Suspense fallback={null}><TodayWellness workspace={workspace} actions={props.wellnessActions} /></Suspense></Dismissible>}</>}
        {section === 'Today' && feedbackPreferences?.proactive && (feedbackPreferences.daily || feedbackPreferences.weekly) && <Dismissible label="Hide daily suggestions and weekly review" dismiss={async () => { const saved = await props.feedbackActions.save({ ...feedbackPreferences, daily: false, weekly: false }); setFeedbackPreferences(saved) }}><Suspense fallback={null}><DailyFeedback workspace={workspace} now={now} preferences={feedbackPreferences} plan={setScheduler} /></Suspense></Dismissible>}
        {section === 'AI' && <div className="plan-switch" role="group" aria-label="AI section"><a className={!reviewOpen ? 'active' : ''} href="#ai">Assistant</a><a className={reviewOpen ? 'active' : ''} href="#ai/review">Weekly review</a></div>}
        {section === 'Wellness' && <div className="plan-switch" role="group" aria-label="Wellness section"><a className={wellnessView === 'dashboard' ? 'active' : ''} href="#wellness">Wellness</a><a className={wellnessView === 'focus' ? 'active' : ''} href="#wellness/focus">Focus</a><a className={wellnessView === 'screen-time' ? 'active' : ''} href="#wellness/screen-time">Screen time</a><a className={wellnessView === 'overwhelm' ? 'active' : ''} href="#wellness/overwhelm">Overwhelm Mode</a></div>}
        {failure && <p role="alert" className="app-notice form-error">{failure}</p>}
        <div role="status" className={status ? 'app-notice form-status' : 'sr-only'}>{status}</div>
        {section === 'Plan' && <div className="plan-switch" role="group" aria-label="Plan section">
          <button aria-pressed={planTab === 'tasks'} className={planTab === 'tasks' ? 'active' : ''} onClick={() => { setPlanTab('tasks'); window.location.hash = 'plan/tasks' }}>Tasks</button>
          <button aria-pressed={planTab === 'calendar'} className={planTab === 'calendar' ? 'active' : ''} onClick={() => { setPlanTab('calendar'); window.location.hash = 'plan/calendar' }}>Calendar</button>
        </div>}
        {section === 'Goals' && <div className="plan-switch" role="group" aria-label="Goals section">
          <button aria-pressed={goalsTab === 'goals'} className={goalsTab === 'goals' ? 'active' : ''} onClick={() => { setGoalsTab('goals'); window.location.hash = 'goals' }}>Goals</button>
          <button aria-pressed={goalsTab === 'routines'} className={goalsTab === 'routines' ? 'active' : ''} onClick={() => openRoutine()}>Routines</button>
          <button aria-pressed={goalsTab === 'habits'} className={goalsTab === 'habits' ? 'active' : ''} onClick={() => { window.location.hash = 'goals/habits' }}>Habits</button>
          <button aria-pressed={goalsTab === 'analytics'} className={goalsTab === 'analytics' ? 'active' : ''} onClick={() => { window.location.hash = 'goals/analytics' }}>Analytics</button>
        </div>}
        {section === 'Today' ? <Dashboard workspace={workspace} now={now} navigate={navigate} saveDashboard={props.saveDashboard} quickAdd={() => setModal('add')} toggle={toggle} pendingTask={pendingTask} routineActions={props.routineActions} openRoutine={openRoutine} habitActions={props.habitActions} openHabits={() => { window.location.hash = 'goals/habits' }} openGoal={openGoal} />
          : section === 'Wellness' && wellnessView === 'screen-time' ? <Suspense fallback={<p role="status">Loading screen time…</p>}><ScreenTimeScreen workspace={workspace} actions={props.focusActions} /></Suspense>
          : section === 'Wellness' && wellnessView === 'focus' ? <Suspense fallback={<p role="status">Loading focus…</p>}><FocusScreen workspace={workspace} actions={props.focusActions} initialTask={focusTask} initialGoal={focusGoal} /></Suspense>
          : section === 'Wellness' ? <Suspense fallback={<p role="status">Loading wellness…</p>}><WellnessScreen workspace={workspace} actions={props.wellnessActions} scope={props.wellnessScope} overwhelm={wellnessView === 'overwhelm'} plan={(action, ids, capacity) => { setPlannerTasks(ids); setPlannerCapacity(capacity); setSchedulerDate(dateKey(now, timezone)); setScheduler(action) }} /></Suspense>
          : section === 'Plan' ? <Suspense fallback={<p className="muted" role="status">Loading your plan…</p>}>
            {planTab === 'calendar' ? <CalendarScreen key={calendarReset} workspace={workspace} now={now} initialDate={calendarFocus} initialTaskId={calendarTask} onDateChange={setCalendarFocus} save={props.changeCalendar} />
              : <TasksScreen key={planReset} workspace={workspace} now={now} view={planView}
                selectView={setPlanView} toggle={toggle} pendingTask={pendingTask} actions={props.taskActions} />}
          </Suspense>
          : section === 'Goals' && goalsTab === 'analytics' ? <Suspense fallback={<p className="muted" role="status">Loading analytics…</p>}>
            <AnalyticsScreen workspace={workspace} now={now} />
          </Suspense>
          : section === 'Goals' && goalsTab === 'goals' ? <Suspense fallback={<p className="muted" role="status">Loading goals…</p>}>
            <GoalsScreen workspace={workspace} now={now} initialId={goalFocus} select={openGoal} actions={props.goalActions} taskActions={props.taskActions} habitActions={props.habitActions} toggle={toggle} pendingTask={pendingTask} schedule={scheduleGoalTask} openRoutine={openRoutine} generate={() => setGenerator('goal')} />
          </Suspense>
          : section === 'Goals' && goalsTab === 'habits' ? <Suspense fallback={<p className="muted" role="status">Loading habits…</p>}>
            <HabitsScreen key={(habitFocus ?? 'library') + '@' + (routineDate ?? '')} workspace={workspace} now={now} actions={props.habitActions} />
          </Suspense>
          : section === 'Goals' && goalsTab === 'routines' ? <Suspense fallback={<p className="muted" role="status">Loading routines…</p>}>
            <RoutinesScreen workspace={workspace} now={now} actions={props.routineActions} initialId={routineFocus} initialDate={routineDate} select={openRoutine} generate={() => setGenerator('routine')} />
          </Suspense>
          : section === 'AI' && reviewOpen ? <Suspense fallback={<p role="status">Loading your weekly review…</p>}><FeedbackScreen revision={workspace} actions={props.feedbackActions} preferences={feedbackPreferences} saved={setFeedbackPreferences} timezone={timezone} now={now} plan={(action, date) => { setSchedulerDate(date); setScheduler(action) }} /></Suspense>
          : section === 'AI' ? <Suspense fallback={<p className="muted" role="status">Loading your assistant…</p>}><AIAssistant demo={demo} plan={setScheduler} /></Suspense>
          : <Sections section={section} workspace={workspace} demo={demo} />}
      </main>
    </div>
    {menu(true)}

    {modal === 'search' && <Modal title="Search workspace" close={close}>
      <SearchPanel workspace={workspace} now={now} openResult={(next, view, calendarDate, goalId) => {
        if (goalId) openGoal(goalId)
        else if (calendarDate) {
          setCalendarFocus(calendarDate); setCalendarReset((current) => current + 1); setPlanTab('calendar')
          window.location.hash = 'plan/calendar'
        } else navigate(next, view)
        close()
      }} />
    </Modal>}
    {modal === 'add' && <Suspense fallback={<p role="status">Loading quick add…</p>}><QuickAdd workspace={workspace} saveEvent={props.changeCalendar} close={close} date={section === 'Today' ? calendarHashDate() ?? dateKey(now, timezone) : dateKey(now, timezone)} add={async (title, priority, date) => {
        await add(title, priority, date)
        const view = taskView(normalizeTask({ id: '', title, priority, due_date: date, category: '', completed_at: null }), dateKey(now, timezone))
        if (section !== 'Today' || date !== (calendarHashDate() ?? dateKey(now, timezone))) navigate('Plan', view)
        close()
      }} /></Suspense>}
    {generator && <Suspense fallback={<p role="status">Loading plan generator…</p>}><AIPlanGenerator kind={generator} demo={demo} actions={props.proposalActions} close={() => setGenerator(null)} /></Suspense>}
    {scheduler&&<Suspense fallback={<p role="status">Loading smart planner…</p>}><SmartPlanner initial={scheduler} initialDate={schedulerDate} initialTaskIds={plannerTasks} initialCapacity={plannerCapacity} timezone={timezone} actions={props.schedulingActions}close={()=>{setScheduler(null);setSchedulerDate(undefined);setPlannerTasks([]);setPlannerCapacity(undefined)}}/></Suspense>}
    {modal === 'notifications' && <Suspense fallback={<p role="status">Loading notifications…</p>}><NotificationCenter host={notifications} timezone={timezone} settingsInitially={notificationSettingsOpen} close={close} /></Suspense>}
    {modal === 'settings' && <Modal title="Profile and settings" close={close}>
      <fieldset disabled={privacyBusy} className="settings-controls">
      {email && <p className="account-email">{email}</p>}
      <PreferencesForm values={workspace.preferences} save={async (preferences) => {
        await updatePreferences(preferences)
        close()
      }} />
      <div className="settings-footer">
        <button className="text-button" onClick={() => { setNotificationSettingsOpen(true); setModal('notifications') }}>Notifications and reminder preferences <ChevronRight size={15} /></button>
        <button className="text-button" onClick={() => { close(); window.location.hash = 'goals/analytics' }}>Analytics <ChevronRight size={15} /></button>
        <button className="text-button" onClick={() => { close(); window.location.hash = 'ai/review' }}>Weekly review and feedback preferences <ChevronRight size={15} /></button>
        {previewOnboarding && <button className="text-button" onClick={previewOnboarding}>Preview onboarding</button>}
        <button className="text-button" onClick={() => { close(); account() }}>
          {demo ? <LogIn size={17} /> : <LogOut size={17} />}{demo ? 'Account access' : 'Sign out'}
        </button>
      </div>
      <InstallHelp />
      </fieldset>
      <AccountPrivacy demo={demo} onBusyChange={setPrivacyBusy} />
    </Modal>}
  </div>
}
