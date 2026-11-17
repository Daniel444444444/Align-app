import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { AuthScreen, OnboardingScreen, PasswordRecovery } from './components/Forms'
import { Shell } from './components/Shell'
import { Wordmark } from './components/ui'
import { loadDemo, saveDemo } from './lib/demo'
import { demoEnabled } from './lib/features'
import { dateKey, type Onboarding, type Preferences, type Priority, type Task, type Workspace } from './lib/model'
import {
  errorMessage, finishOnboarding, insertTask, loadAccount, loadWorkspace,
  saveAccountPreferences, setTaskCompletion, supabase,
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
  const userId = session?.user.id
  const { preferences, activityDate } = workspace
  const today = dateKey(now, preferences.timezone)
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
          ...next, preferences: current.preferences, tasks: current.tasks, goals: current.goals,
          routines: userId ? next.routines : current.routines,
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

  async function toggle(task: Task) {
    if (pendingTask) return
    setPendingTask(task.id)
    const completed_at = task.completed_at ? null : new Date().toISOString()
    try {
      if (userId) await setTaskCompletion(userId, task.id, completed_at)
      update((current) => ({
        ...current, tasks: current.tasks.map((item) => item.id === task.id ? { ...item, completed_at } : item),
      }))
      setStatus(completed_at ? 'Task completed' : 'Task reopened')
    } catch (error) {
      setFailure(errorMessage(error))
    } finally {
      setPendingTask(null)
    }
  }

  async function add(title: string, priority: Priority, date: string | null) {
    const task: Task = {
      id: crypto.randomUUID(), title, priority, due_date: date, completed_at: null, category: '',
    }
    if (userId) await insertTask(userId, task)
    update((current) => ({ ...current, tasks: [...current.tasks, task] }))
    setStatus('Task added')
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

  async function saveDemoOnboarding(values: Onboarding) {
    const { firstGoal, firstRoutine, ...personal } = values
    const goal = firstGoal.trim()
    const routine = firstRoutine.trim()
    update((current) => ({
      ...current,
      preferences: { ...personal, name: personal.name.trim() },
      goals: goal ? [...current.goals.filter((item) => item.id !== 'demo-first-goal'), {
        id: 'demo-first-goal', title: goal, target_date: null, target_value: null, current_value: 0, completed_at: null,
      }] : current.goals,
      routines: routine ? [...current.routines.filter((item) => item.id !== `demo-first-routine-${today}`), {
        id: `demo-first-routine-${today}`, title: routine, occurrence_date: today, totalSteps: 0, doneSteps: 0, completed_at: null,
      }] : current.routines,
    }))
    window.location.hash = 'today'
    setDemoOnboarding(false)
  }

  if (demoOnboarding) return <OnboardingScreen demo preferences={preferences}
    save={saveDemoOnboarding} exit={() => setDemoOnboarding(false)} />

  return <Shell workspace={workspace} now={now} demo={!session} email={session?.user.email}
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
