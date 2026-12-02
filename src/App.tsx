import { useEffect, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { AuthScreen, OnboardingScreen, PasswordRecovery } from './components/Forms'
import { Shell } from './components/Shell'
import { Wordmark } from './components/ui'
import { loadDemo, saveDemo } from './lib/demo'
import { demoEnabled } from './lib/features'
import { dateKey, type Onboarding, type Preferences, type Priority, type Project, type Task, type Workspace } from './lib/model'
import { nextOccurrence, normalizeTask, type TaskMutation, type TaskActions } from './lib/tasks'
import { type CalendarMutation } from './lib/calendar'
import { applyDemoRoutine, applyDemoCompletion, ensureDemoDay, newRoutine, type RoutineActions, type RoutineData } from './lib/routines'
import { applyDemoHabit, syncDemoHabit, syncDemoRoutineHabits, reconcileDemoHabits, type HabitActions, type HabitData } from './lib/habits'
import { applyDemoGoal, normalizeGoal, type GoalActions } from './lib/goals'
import { applyDemoDashboard, emptyDashboard, type DashboardMutation } from './lib/dashboard'
import { updateDemoTaskFacts } from './lib/analytics'
import { accountProposals, demoGeneration, changeDemoProposal, type ProposalActions } from './lib/ai-plans'
import {accountScheduling,demoScheduleContext,generateDemoSchedule,changeDemoSchedule,defaultWorkSettings,type SchedulingActions}from'./lib/scheduling'
import { accountFeedback, demoFeedbackFacts, demoFeedback, defaultFeedbackSettings, type FeedbackActions } from './lib/feedback'
import { accountFocus, demoFocusClient, demoFocusKey } from './lib/focus-client'
import { activeFocus, mergeFocusData, focusStatistics, type FocusActions, type FocusData } from './lib/focus'
import { accountWellness, demoWellnessClient, demoWellnessKey } from './lib/wellness-client'
import type { WellnessActions, WellnessData } from './lib/wellness'
import {
  errorMessage, finishOnboarding, loadAccount, loadWorkspace, mutateTask, mutateCalendar, persistProject, deleteProject,
  saveAccountPreferences, supabase, persistRoutine, persistRoutineCompletion, persistHabit, persistHabitCheck, persistGoal, persistDashboard,
} from './lib/supabase'

function Feedback({ failure, retry }: { failure?: string; retry?: () => void }) {
  return <main className="setup-page">
    <div className="setup-brand"><Wordmark /></div>
    <div className="card setup-card">
      {failure ? <>
        <h1>Workspace unavailable</h1><p className="form-error" role="alert">{failure}</p>
        <button className="button primary" onClick={retry}>Try again</button>
      </> : <p className="muted" role="status">Loading your workspace…</p>}
    </div>
  </main>
}

function useTheme(theme: Preferences['theme'] | undefined) {
  useEffect(() => {
    if (!theme) return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    function update() {
      const dark = theme === 'dark' || (theme === 'system' && media.matches)
      document.documentElement.dataset.theme = dark ? 'dark' : 'light'
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0F172A' : '#F8FAFC')
    }
    media.addEventListener('change', update)
    update()
    return () => media.removeEventListener('change', update)
  }, [theme])
}

function WorkspaceScreen({ initial, session, account }: {
  initial: Workspace; session?: Session; account: () => Promise<void>
}) {
  const [workspace, setWorkspace] = useState(initial)
  const [now, setNow] = useState(() => new Date())
  const [status, setStatus] = useState('')
  const [failure, setFailure] = useState('')
  const [pendingTask, setPendingTask] = useState<string | null>(null)
  const [demoOnboarding, setDemoOnboarding] = useState(false)
  const mutationLock = useRef(false)
  const userId = session?.user.id
  const { preferences, activityDate } = workspace
  const today = dateKey(now, preferences.timezone)
  const wellnessClient = useRef(userId ? accountWellness : demoWellnessClient(preferences.timezone))
  wellnessClient.current = userId ? accountWellness : demoWellnessClient(preferences.timezone)
  function applyWellness(data: WellnessData) { setWorkspace(current => current.wellness && current.wellness.revision > data.revision ? current : { ...current, wellness: data, mood: data.checkins.find(e => e.log_date === data.today)?.mood ?? null }) }
  const wellnessActions: WellnessActions = {
    refresh: async () => applyWellness(await wellnessClient.current.read()), checkin: async (action, entry) => applyWellness(await wellnessClient.current.checkin(action, entry)), preferences: async settings => applyWellness(await wellnessClient.current.preferences(settings)),
    journals: (query, before) => wellnessClient.current.journals(query, before), journal: (action, entry) => wellnessClient.current.journal(action, entry), reports: () => wellnessClient.current.reports(), support: (input, signal) => wellnessClient.current.support(input, signal),
  }
  useEffect(() => {
    let active = true
    const refresh = () => { if (document.hidden) return; void wellnessClient.current.read().then(data => { if (active) applyWellness(data) }).catch(error => { if (active && location.hash.startsWith('#wellness')) setFailure(errorMessage(error)) }) }
    const storage = (e: StorageEvent) => { if (!userId && e.key === demoWellnessKey) refresh() }
    refresh(); window.addEventListener('focus', refresh); document.addEventListener('visibilitychange', refresh); window.addEventListener('storage', storage)
    return () => { active = false; window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); window.removeEventListener('storage', storage) }
  }, [userId, preferences.timezone])
  const focusClient = useRef(userId ? accountFocus : demoFocusClient(workspace))
  focusClient.current = userId ? accountFocus : demoFocusClient(workspace)
  const focusDataRef = useRef(workspace.focus); focusDataRef.current = workspace.focus
  function applyFocus(data: FocusData) { setWorkspace(current => { const focus = mergeFocusData(current.focus, data), date = dateKey(new Date(focus.server_now), current.preferences.timezone); return { ...current, focus, focusMinutes: Math.floor(focusStatistics(focus.sessions, date, date, current.preferences.timezone).seconds / 60) } }) }
  const focusBusy = useRef(false)
  const focusActions: FocusActions = {
    refresh: async () => applyFocus(await focusClient.current.read()),
    mutate: async command => { if (focusBusy.current) throw Error('A focus change is saving. Try again shortly.'); focusBusy.current = true; try { applyFocus(await focusClient.current.mutate(command)) } catch (error) { void focusClient.current.read().then(applyFocus).catch(() => {}); throw error } finally { focusBusy.current = false } },
    saveDay: async day => applyFocus(await focusClient.current.day(day)),
    savePlan: async plan => applyFocus(await focusClient.current.plan(plan)),
  }
  useEffect(() => {
    let active = true
    const refresh = () => { if (document.visibilityState === 'hidden') return; void focusClient.current.read().then(data => { if (active) applyFocus(data) }).catch(error => { if (active && (activeFocus(focusDataRef.current) || location.hash.startsWith('#wellness'))) setFailure(errorMessage(error)) }) }
    const storage = (event: StorageEvent) => { if (!userId && event.key === demoFocusKey) refresh() }
    refresh(); const timer = window.setInterval(() => { if (activeFocus(focusDataRef.current)) refresh() }, 15000)
    window.addEventListener('focus', refresh); document.addEventListener('visibilitychange', refresh); window.addEventListener('storage', storage)
    return () => { active = false; clearInterval(timer); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); window.removeEventListener('storage', storage) }
  }, [userId])
  useTheme(preferences.theme)

  useEffect(() => {
    const update = () => setNow(new Date())
    const timer = window.setInterval(update, 30_000)
    window.addEventListener('focus', update)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update) }
  }, [])

  useEffect(() => {
    if (!status) return
    const timer = window.setTimeout(() => setStatus(''), 3300)
    return () => window.clearTimeout(timer)
  }, [status])

  useEffect(() => {
    if (!userId) saveDemo(workspace)
  }, [userId, workspace])

  useEffect(() => {
    if (activityDate === today || pendingTask) return
    let active = true
    const date = new Date()
    const result = userId ? loadWorkspace(userId, preferences, date) : Promise.resolve(loadDemo(date))
    result.then((next) => {
      if (active) {
        setWorkspace((current) => ({
          ...next, preferences: current.preferences,
          focus: next.focus ? mergeFocusData(current.focus, next.focus) : current.focus,
          wellness: next.wellness && (!current.wellness || next.wellness.revision >= current.wellness.revision) ? next.wellness : current.wellness,
          routines: next.routines,
        }))
        setFailure('')
      }
    }).catch((error: unknown) => {
      if (active) setFailure(errorMessage(error))
    })
    return () => { active = false }
  }, [today, activityDate, pendingTask, preferences, userId, now])

  function update(next: (current: Workspace) => Workspace) {
    setWorkspace(next)
    setFailure('')
  }

  async function changeTask(mutation: TaskMutation) {
    if (mutationLock.current) throw new Error('Another change is saving. Please try again in a moment.')
    mutationLock.current = true
    setPendingTask(mutation.task.id)
    try {
      if (userId) {
        const data = await mutateTask(mutation)
        const tasks = data.tasks
        update((current) => ({ ...current, tasks, goals: data.goals, taskFacts: data.task_facts ?? current.taskFacts,
          events: current.events.map((event) => mutation.action === 'delete' && event.task_id === mutation.task.id ? { ...event, task_id: null } : event),
          categories: [...new Set([...current.categories, ...tasks.map((task: Task) => task.category).filter(Boolean)])] }))
      } else {
        const { task, action } = mutation
        const timestamp = new Date().toISOString()
        let tasks = workspace.tasks.filter((item) => item.id !== task.id)
        let changed = { ...task, version: task.version + 1 }
        if (action === 'save') {
          const previous = workspace.tasks.find((item) => item.id === task.id)
          const dueDay = task.due_date ? Number(task.due_date.slice(-2)) : null
          changed = { ...changed,
            recurrence_id: task.recurrence_rule ? task.recurrence_id ?? task.id : null,
            recurrence_day: task.recurrence_rule
              ? previous?.due_date === task.due_date ? previous.recurrence_day ?? dueDay : dueDay
              : null,
          }
        }
        if (action === 'complete') changed = { ...changed, completed_at: mutation.completed ? timestamp : null }
        if (action === 'archive') changed = { ...changed, archived_at: mutation.completed ? timestamp : null }
        if (action === 'step') changed = { ...changed, steps: task.steps.map((step) =>
          step.id === mutation.stepId ? { ...step, completed_at: mutation.completed ? timestamp : null } : step) }
        if (action !== 'delete') tasks.push(changed)
        if (action === 'complete' && mutation.completed) {
          const next = nextOccurrence(task)
          if (next && !tasks.some((item) => item.recurrence_id === next.recurrence_id && item.due_date === next.due_date)) tasks.push(next)
        }
        update((current) => ({ ...current, tasks, taskFacts: updateDemoTaskFacts(current, tasks),
          goals: current.goals.map(goal => action === 'complete' && goal.id === task.goal_id && Boolean(task.completed_at) !== Boolean(changed.completed_at)
            ? { ...goal, history: [...goal.history, { id: crypto.randomUUID(), value: 0, notes: `${changed.completed_at ? 'Task completed: ' : 'Task reopened: '}${task.title}`, logged_at: timestamp, entry_kind: 'event' as const, unit: null }] } : goal),
          events: current.events.map((event) => action === 'delete' && event.task_id === task.id ? { ...event, task_id: null } : event),
          categories: [...new Set([...current.categories, task.category].filter(Boolean))] }))
      }
      setStatus('Task ' + ({ save: 'saved', delete: 'deleted', archive: 'updated', complete: 'updated', step: 'updated' }[mutation.action]))
    } finally {
      mutationLock.current = false
      setPendingTask(null)
    }
  }

  async function changeCalendar(mutation: CalendarMutation) {
    if (mutationLock.current) throw new Error('Another change is saving. Please try again in a moment.')
    mutationLock.current = true
    try {
      if (userId) {
        const events = await mutateCalendar(mutation)
        update((current) => ({ ...current, events,
          categories: [...new Set([...current.categories, ...events.map((event: import('./lib/model').CalendarEvent) => event.category).filter(Boolean)])] }))
      } else {
        const { event, originalDate, scope, action } = mutation
        const base = workspace.events.find((item) => item.id === event.id)
        let events = workspace.events
        if (scope === 'occurrence' && base?.recurrence_rule && originalDate) {
          const existing = events.find((item) => item.series_id === base.id && item.occurrence_date === originalDate)
          events = events.filter((item) => item.id !== existing?.id).map((item) => item.id === base.id ? { ...item, version: item.version + 1 } : item)
          events.push({ ...event, id: existing?.id ?? crypto.randomUUID(), series_id: base.id,
            occurrence_date: originalDate, recurrence_rule: null, recurrence_until: null,
            cancelled: action === 'delete', version: (existing?.version ?? 0) + 1 })
        } else {
          events = events.filter((item) => item.id !== event.id && item.series_id !== event.id)
          if (action === 'save') events.push({ ...event, version: event.version + 1 })
        }
        update((current) => ({ ...current, events,
          categories: [...new Set([...current.categories, event.category].filter(Boolean))] }))
      }
      setStatus(mutation.action === 'delete' ? 'Calendar event deleted' : 'Calendar event saved')
    } finally {
      mutationLock.current = false
    }
  }

  async function toggle(task: Task) {
    try {
      await changeTask({ action: 'complete', task, completed: !task.completed_at })
    } catch (error) {
      setFailure(errorMessage(error))
    }
  }

  async function add(title: string, priority: Priority, date: string | null) {
    const task = normalizeTask({
      id: crypto.randomUUID(), title, priority, due_date: date, completed_at: null, category: '',
      version: 0,
    })
    await changeTask({ action: 'save', task })
  }

  const taskActions: TaskActions = {
    save: (task) => changeTask({ action: 'save', task }),
    archive: (task) => changeTask({ action: 'archive', task, completed: !task.archived_at }),
    remove: (task) => changeTask({ action: 'delete', task }),
    step: (task, step) => changeTask({ action: 'step', task, stepId: step.id, completed: !step.completed_at }),
    saveProject: async (project: Project) => {
      const saved = userId ? await persistProject(project) : { ...project, version: project.version + 1 }
      update((current) => ({ ...current, projects: [...current.projects.filter((item) => item.id !== project.id), saved] }))
      setStatus('Project saved')
    },
    removeProject: async (project: Project) => {
      if (mutationLock.current) throw new Error('Another change is saving. Please try again in a moment.')
      mutationLock.current = true
      try {
        if (userId) {
          const data = await deleteProject(project)
          update(current => ({ ...current, ...data }))
        } else {
          update(current => {
            const ids = new Set(current.tasks.filter(task => task.project_id === project.id).map(task => task.id))
            return { ...current, projects: current.projects.filter(item => item.id !== project.id),
              tasks: current.tasks.filter(task => !ids.has(task.id)),
              events: current.events.map(event => event.task_id && ids.has(event.task_id) ? { ...event, task_id: null } : event) }
          })
        }
        setStatus('Project and its tasks deleted')
      } finally { mutationLock.current = false }
    },
  }
  function updateRoutineData(data: RoutineData) {
    update(current => ({ ...current, routineDefinitions: data.definitions, routines: data.occurrences,
      goals: current.goals.map(goal => ({ ...goal, routine_ids: goal.routine_ids.filter(id => data.definitions.some(r => r.id === id)),
        habit_ids: data.habitData ? goal.habit_ids.filter(id => data.habitData!.habits.some(h => h.id === id)) : goal.habit_ids })),
      ...(data.habitData ? { habits: data.habitData.habits, habitLogs: data.habitData.logs, habitRevisions: data.habitData.revisions } : {}),
      categories: [...new Set([...current.categories, ...data.definitions.map(item => item.category).filter(Boolean)])] }))
  }
  function currentHabitData(): HabitData { return { habits: workspace.habits, logs: workspace.habitLogs, revisions: workspace.habitRevisions } }
  function currentRoutineData(): RoutineData { return { definitions: workspace.routineDefinitions, occurrences: workspace.routines } }
  function updateHabitData(data: HabitData) {
    update(current => ({ ...current, habits: data.habits, habitLogs: data.logs, habitRevisions: data.revisions,
      goals: current.goals.map(goal => ({ ...goal, habit_ids: goal.habit_ids.filter(id => data.habits.some(h => h.id === id)),
        routine_ids: data.routineData ? goal.routine_ids.filter(id => data.routineData!.definitions.some(r => r.id === id)) : goal.routine_ids })),
      ...(data.routineData ? { routines: data.routineData.occurrences, routineDefinitions: data.routineData.definitions } : {}),
      categories: [...new Set([...current.categories, ...data.habits.map(h => h.category).filter(Boolean)])] }))
  }
  const habitActions: HabitActions = {
    save: async mutation => {
      if (mutationLock.current) throw new Error('Another change is saving. Please try again in a moment.')
      mutationLock.current = true
      try {
        if (userId) updateHabitData(await persistHabit(mutation))
        else {
          const data = applyDemoHabit(currentHabitData(), mutation, today)
          const definitions = workspace.routineDefinitions.map(r => ({ ...r, steps: r.steps.map(s => mutation.action === 'delete' && s.habit_id === mutation.habit.id ? { ...s, habit_id: null } : s) }))
          updateHabitData({ ...data, routineData: { definitions, occurrences: reconcileDemoHabits(data, workspace.routines) } })
        }
        setStatus(mutation.action === 'delete' ? 'Habit and history deleted' : 'Habit saved')
      } finally { mutationLock.current = false }
    },
    check: async check => {
      if (mutationLock.current) throw new Error('Another change is saving. Please try again in a moment.')
      mutationLock.current = true
      try {
        updateHabitData(userId ? await persistHabitCheck(check) : syncDemoHabit(currentHabitData(), currentRoutineData(), check, today, new Date().toISOString()))
        setStatus('Habit check-in saved')
      } finally { mutationLock.current = false }
    },
  }
  const schedulingActions: SchedulingActions = {
    settings:()=>userId?accountScheduling.settings():Promise.resolve(workspace.workSettings??defaultWorkSettings()),
    saveSettings:async settings=>{if(userId)await accountScheduling.saveSettings(settings);else{const next={...workspace,workSettings:settings};saveDemo(next);update(()=>next)}},
    context:input=>userId?accountScheduling.context(input):Promise.resolve().then(()=>demoScheduleContext(workspace,input)),
    list:()=>userId?accountScheduling.list():Promise.resolve(workspace.scheduleProposals??[]),
    generate:async(input,signal)=>{if(userId)return accountScheduling.generate(input,signal);if(signal.aborted)throw Error('Planning stopped.');const next=generateDemoSchedule(workspace,input);saveDemo(next.workspace);update(()=>next.workspace);return next.proposal},
    change:async(proposal,action,plan)=>{
      if(mutationLock.current)throw Error('Another change is saving. Try again shortly.');mutationLock.current=true
      try{if(!userId){const next=changeDemoSchedule(workspace,proposal,action,plan);saveDemo(next.workspace);update(()=>next.workspace);return next.proposal}
        const result=await accountScheduling.change(proposal,action,plan)
        if(action==='approve'){try{const fresh=await loadWorkspace(userId,preferences,new Date());update(()=>fresh)}catch{setFailure('Schedule saved, but planner refresh failed. Refresh Align to load the saved records.')}}return result
      }finally{mutationLock.current=false}
    },
  }
  const feedbackActions: FeedbackActions = {
    preferences: () => userId ? accountFeedback.preferences() : Promise.resolve(workspace.feedbackSettings ?? defaultFeedbackSettings()),
    save: async settings => {
      if (userId) return accountFeedback.save(settings)
      if (settings.version !== (workspace.feedbackSettings?.version ?? 0)) throw Error('Feedback settings changed. Reload.')
      const saved = { ...settings, version: settings.version + 1 }, next = { ...workspace, feedbackSettings: saved }
      saveDemo(next); update(() => next); return saved
    },
    facts: week => userId ? accountFeedback.facts(week) : Promise.resolve().then(() => demoFeedbackFacts(workspace, week)),
    history: () => userId ? accountFeedback.history() : Promise.resolve(workspace.feedbackReports ?? []),
    generate: async (request, signal) => {
      if (userId) return accountFeedback.generate(request, signal)
      if (signal.aborted) throw Error('Reflection stopped.')
      const result = demoFeedback(workspace, request); saveDemo(result.workspace); update(() => result.workspace); return result.report
    },
  }
  const proposalActions: ProposalActions = {
    list: () => userId ? accountProposals.list() : Promise.resolve(workspace.aiProposals ?? []),
    generate: async (input, signal) => {
      if (userId) return accountProposals.generate(input, signal)
      if (signal.aborted) throw new Error('Generation stopped.')
      const result = demoGeneration(workspace, input)
      saveDemo(result.workspace); update(() => result.workspace)
      return result.proposal
    },
    change: async (proposal, action, plan) => {
      if (mutationLock.current) throw new Error('Another change is saving. Please try again in a moment.')
      mutationLock.current = true
      try {
        if (!userId) {
          const result = changeDemoProposal(workspace, proposal, action, plan, today)
          saveDemo(result.workspace); update(() => result.workspace)
          return result.proposal
        }
        const result = await accountProposals.change(proposal, action, plan)
        if (action === 'approve' || action === 'undo') {
          try { const fresh = await loadWorkspace(userId, preferences, new Date()); update(() => fresh) }
          catch { setFailure('The proposal was saved, but the planner could not refresh. Refresh Align to see the saved records.') }
        }
        return result
      } finally { mutationLock.current = false }
    },
  }
  const goalActions: GoalActions = {
    mutate: async mutation => {
      if (mutationLock.current) throw new Error('Another change is saving. Please try again in a moment.')
      mutationLock.current = true
      try {
        const data = userId ? await persistGoal(mutation) : applyDemoGoal(workspace.goals, workspace.tasks, mutation, today, new Date().toISOString())
        update(current => ({ ...current, goals: data.goals, tasks: data.tasks,
          categories: [...new Set([...current.categories, ...data.goals.map(g => g.category).filter(Boolean)])] }))
        setStatus(mutation.action === 'delete' ? 'Goal deleted; linked work kept' : 'Goal saved')
      } finally { mutationLock.current = false }
    },
  }
  const routineActions: RoutineActions = {
    save: async mutation => {
      if (mutationLock.current) throw new Error('Another change is saving. Please try again in a moment.')
      mutationLock.current = true
      try {
        const data = { definitions: workspace.routineDefinitions, occurrences: workspace.routines }
        if (userId) updateRoutineData(await persistRoutine(mutation))
        else {
          const next = applyDemoRoutine(data, mutation, today, preferences.timezone)
          updateRoutineData({ ...next, occurrences: reconcileDemoHabits(currentHabitData(), next.occurrences) })
        }
        setStatus(mutation.action === 'delete' ? 'Routine and history deleted' : 'Routine saved')
      } finally { mutationLock.current = false }
    },
    complete: async mutation => {
      if (mutationLock.current) throw new Error('Another change is saving. Please try again in a moment.')
      mutationLock.current = true
      try {
        if (userId) updateRoutineData(await persistRoutineCompletion(mutation))
        else {
          const timestamp = new Date().toISOString()
          const next = applyDemoCompletion(currentRoutineData(), mutation, timestamp, preferences.timezone)
          updateHabitData(syncDemoRoutineHabits(currentHabitData(), next, mutation, today, timestamp))
        }
        setStatus('Checklist updated')
      } finally { mutationLock.current = false }
    },
  }
  async function savePreferences(values: Preferences) {
    const unchanged = (Object.keys(values) as (keyof Preferences)[])
      .every((key) => values[key] === preferences[key])
    if (unchanged) {
      setStatus('Preferences saved')
      return
    }
    if (userId) {
      await saveAccountPreferences(values)
    }
    update((current) => ({ ...current, preferences: values }))
    // The existing date rollover effect refreshes records when the local day changes.
    // Other profile edits do not require another dashboard query.
    setStatus('Preferences saved')
  }

  async function saveDashboard(mutation: DashboardMutation) {
    if (mutationLock.current) throw new Error('Another change is saving. Please try again in a moment.')
    mutationLock.current = true
    try {
      const dashboard = userId ? await persistDashboard(mutation) : applyDemoDashboard(workspace.dashboard ?? emptyDashboard(), mutation)
      update(current => ({ ...current, dashboard }))
      setStatus('Dashboard saved')
    } finally { mutationLock.current = false }
  }

  async function saveDemoOnboarding(values: Onboarding) {
    const { firstGoal, firstRoutine, ...personal } = values
    const goal = firstGoal.trim()
    const routine = firstRoutine.trim()
    update((current) => ({
      ...current,
      preferences: { ...personal, name: personal.name.trim() },
      goals: goal ? [...current.goals.filter((item) => item.id !== 'demo-first-goal'), normalizeGoal({ id: 'demo-first-goal', title: goal }, today)] : current.goals,
      ...(routine ? (() => {
        const definition = { ...newRoutine(today), title: routine, steps: [] }
        const data = ensureDemoDay({ definitions: [...current.routineDefinitions, definition], occurrences: current.routines }, today, personal.timezone)
        return { routineDefinitions: data.definitions, routines: data.occurrences }
      })() : {}),
    }))
    window.location.hash = 'today'
    setDemoOnboarding(false)
  }

  if (demoOnboarding) return <OnboardingScreen demo preferences={preferences}
    save={saveDemoOnboarding} exit={() => setDemoOnboarding(false)} />

  return <Shell workspace={workspace} now={now} demo={!session} email={session?.user.email}
    wellnessActions={wellnessActions} wellnessScope={userId ?? 'demo'}
    focusActions={focusActions}
    feedbackActions={feedbackActions}
    schedulingActions={schedulingActions}
    proposalActions={proposalActions}
    saveDashboard={saveDashboard}
    taskActions={taskActions}
    routineActions={routineActions}
    habitActions={habitActions}
    goalActions={goalActions}
    changeCalendar={changeCalendar}
    pendingTask={pendingTask} failure={failure} status={status} toggle={(task) => void toggle(task)} add={add}
    updatePreferences={savePreferences} account={() => {
      void account().catch((error: unknown) => setFailure(errorMessage(error)))
    }} previewOnboarding={userId ? undefined : () => setDemoOnboarding(true)} />
}

function AccountScreen({ session, signOut }: { session: Session; signOut: () => Promise<void> }) {
  const [account, setAccount] = useState<Awaited<ReturnType<typeof loadAccount>> | null>(null)
  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  const [failure, setFailure] = useState('')
  const [attempt, setAttempt] = useState(0)
  const userId = session.user.id

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const state = await loadAccount(userId)
        const data = state.onboarded ? await loadWorkspace(userId, state.preferences, new Date()) : null
        if (active) {
          setAccount(state)
          setWorkspace(data)
        }
      } catch (error) {
        if (active) setFailure(errorMessage(error))
      }
    }
    void load()
    return () => { active = false }
  }, [attempt, userId])

  if (failure || !account) return <Feedback failure={failure} retry={() => { setFailure(''); setAttempt(attempt + 1) }} />
  if (!account.onboarded) return <OnboardingScreen demo={false} preferences={account.preferences} save={async (data) => {
    await finishOnboarding(data)
    window.location.hash = 'today'
    setAccount(null)
    setAttempt(attempt + 1)
  }} exit={() => { void signOut().catch((error: unknown) => setFailure(errorMessage(error))) }} />
  if (!workspace) return <Feedback />
  return <WorkspaceScreen session={session} initial={workspace} account={signOut} />
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(!supabase)
  const [demo, setDemo] = useState(() => demoEnabled &&
    (!supabase || sessionStorage.getItem('align:demo-active') === 'true'))
  const [demoWorkspace, setDemoWorkspace] = useState<Workspace | null>(null)
  const [recovery, setRecovery] = useState(false)
  useTheme(session || demo ? undefined : 'system')

  useEffect(() => {
    if (!supabase) return
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next)
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      if (event === 'SIGNED_OUT') setRecovery(false)
      if (next) {
        sessionStorage.removeItem('align:demo-active')
        setDemo(false)
      }
      setReady(true)
    })
    return () => subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (demo) setDemoWorkspace(loadDemo(new Date()))
  }, [demo])

  if (!ready) return <Feedback />
  if (recovery && session) return <PasswordRecovery finish={() => setRecovery(false)} />
  if (session) return <AccountScreen key={session.user.id} session={session} signOut={async () => {
    const result = await supabase?.auth.signOut({ scope: 'local' })
    if (result?.error) throw result.error
    window.location.hash = 'today'
  }} />
  if (demo) return demoWorkspace ? <WorkspaceScreen initial={demoWorkspace} account={async () => {
    sessionStorage.removeItem('align:demo-active')
    setDemo(false)
  }} /> : <Feedback />
  return <AuthScreen demo={demoEnabled ? () => {
    sessionStorage.setItem('align:demo-active', 'true')
    window.location.hash = 'today'
    setDemo(true)
  } : undefined} />
}
