import { useId, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, CalendarDays, Check, Compass, LockKeyhole, Target } from 'lucide-react'
import { defaultPreferences, type Onboarding, type Preferences, type Priority } from '../lib/model'
import { errorMessage, supabase } from '../lib/supabase'
import { IconTile, Wordmark } from './ui'
import { InstallHelp } from './MobileSupport'

const lifestyleOptions = ['Student', 'Working', 'Working and studying', 'Other']
const priorityOptions = ['Study and focus', 'Health and wellness', 'Personal organization', 'Personal growth']
const challengeOptions = ['Getting started', 'Managing time', 'Staying consistent', 'Feeling overwhelmed']
const scheduleOptions = ['Mornings', 'Afternoons', 'Evenings', 'Flexible']

function SelectField({ label, value, options, change }: {
  label: string; value: string; options: string[]; change: (value: string) => void
}) {
  const id = useId()
  return <div className="field"><label htmlFor={id}>{label}</label>
    <select id={id} value={value} onChange={(event) => change(event.target.value)}>
      <option value="">Choose an option</option>
      {options.map((option) => <option key={option}>{option}</option>)}
    </select>
  </div>
}

export function AuthScreen({ demo }: { demo?: () => void }) {
  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [status, setStatus] = useState('')
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const signup = mode === 'signup'
  const reset = mode === 'reset'

  function switchMode(next: typeof mode) {
    setMode(next)
    setStatus('')
    setFailure('')
    setPassword('')
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const client = supabase
    if (!client) return
    setBusy(true)
    setFailure('')
    setStatus('')
    try {
      if (reset) {
        const { error } = await client.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin })
        if (error) throw error
        setStatus('If an account matches this address, you’ll receive a password reset link.')
      } else if (signup) {
        const { data, error } = await client.auth.signUp({
          email: email.trim(), password, options: { emailRedirectTo: window.location.origin },
        })
        if (error) throw error
        if (!data.session) setStatus('Check your inbox for a link to verify your email and sign in.')
      } else {
        const { error } = await client.auth.signInWithPassword({ email: email.trim(), password })
        if (error) throw error
      }
    } catch (error) {
      setFailure(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return <main className="setup-page">
    <div className="setup-brand"><Wordmark /></div>
    <section className="card setup-card">
      <IconTile icon={LockKeyhole} />
      <h1>{reset ? 'Reset your password' : signup ? 'Create your account' : 'Sign in to Align'}</h1>
      {supabase ? <form className="form-stack" onSubmit={submit}>
        <label className="field">Email<input type="email" autoComplete="email" required value={email}
          onChange={(event) => setEmail(event.target.value)} /></label>
        {!reset && <label className="field">Password<input type="password" autoComplete={signup ? 'new-password' : 'current-password'}
          minLength={signup ? 8 : undefined} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>}
        {failure && <p className="form-error" role="alert">{failure}</p>}
        {status && <p className="form-status" role="status">{status}</p>}
        <button className="button primary" disabled={busy}>{busy ? 'Please wait…' : reset ? 'Send reset link' : signup ? 'Create account' : 'Sign in'}</button>
        <div className="auth-switch">
          <button type="button" className="text-button" disabled={busy} onClick={() => switchMode(mode === 'signin' ? 'signup' : 'signin')}>
            {mode === 'signin' ? 'Create an account' : 'Back to sign in'}
          </button>
          {mode === 'signin' && <button type="button" className="text-button" disabled={busy} onClick={() => switchMode('reset')}>Forgot password?</button>}
        </div>
      </form> : <p className="muted">{demo
        ? 'Accounts are available once Align is connected to a Supabase project. You can explore the demo now.'
        : 'Account access is temporarily unavailable. Please try again later.'}</p>}
      {demo && <details className="development-demo"><summary>Development preview tools</summary><p className="calendar-hint">Local testing only. This option is excluded from production.</p><button className="button secondary w-full" onClick={demo}>Open demo workspace <ArrowRight size={16} /></button></details>}
      <details className="install-auth"><summary>Install Align on this device</summary><InstallHelp /></details>
    </section>
  </main>
}

export function PasswordRecovery({ finish }: { finish: () => void }) {
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const password = String(new FormData(event.currentTarget).get('password'))
    setBusy(true)
    setFailure('')
    try {
      const result = await supabase?.auth.updateUser({ password })
      if (result?.error) throw result.error
      finish()
    } catch (error) {
      setFailure(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }
  return <main className="setup-page">
    <div className="setup-brand"><Wordmark /></div>
    <section className="card setup-card">
      <IconTile icon={LockKeyhole} /><h1>Choose a new password</h1>
      <form className="form-stack" onSubmit={submit}>
        <label className="field">New password<input name="password" type="password" autoComplete="new-password" required minLength={8} /></label>
        {failure && <p className="form-error" role="alert">{failure}</p>}
        <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
      </form>
    </section>
  </main>
}

const steps = [
  { title: 'Tell us a little about you', icon: Compass, description: 'Set a name and choose what fits your life right now.' },
  { title: 'Find your rhythm', icon: CalendarDays, description: 'Choose the challenges and schedule you want to plan around.' },
  { title: 'Start with one thing', icon: Target, description: 'You can add a first goal, a first routine, or both.' },
]

export function OnboardingScreen({ preferences = defaultPreferences, save, exit, demo }: {
  preferences?: Preferences; save: (data: Onboarding) => Promise<void>; exit: () => void; demo: boolean
}) {
  const [values, setValues] = useState<Onboarding>({ ...preferences, firstGoal: '', firstRoutine: '' })
  const [step, setStep] = useState(0)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const current = steps[step]
  const last = step === steps.length - 1
  function change(field: keyof Onboarding, value: string) {
    setValues((previous) => ({ ...previous, [field]: value }))
  }

  async function advance(skip: boolean) {
    setFailure('')
    const fields = [{ name: '', lifestyle: '', priority: '' }, { challenge: '', schedule: '' }, { firstGoal: '', firstRoutine: '' }]
    const next = skip ? { ...values, ...fields[step] } : values
    if (!last) {
      setValues(next)
      setStep(step + 1)
      return
    }
    setBusy(true)
    try {
      await save(next)
    } catch (error) {
      setFailure(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }
  return <main className="setup-page">
    <div className="setup-brand"><Wordmark /><button type="button" className="text-button" onClick={exit} disabled={busy}>
      {demo ? 'Back to demo' : 'Sign out'}
    </button></div>
    <section className="card setup-card">
      <div className="onboarding-progress" aria-label={`Step ${step + 1} of ${steps.length}`}>
        {steps.map((item, index) => <span key={item.title} className={index <= step ? 'active' : ''} />)}
      </div>
      {demo && <p className="mode-label">Demo setup</p>}
      <IconTile icon={current.icon} />
      <h1>{current.title}</h1><p className="muted">{current.description}</p>
      <form className="form-stack" onSubmit={(event) => { event.preventDefault(); void advance(false) }}>
        {step === 0 && <>
          <label className="field">Preferred name<input maxLength={80} value={values.name} onChange={(event) => change('name', event.target.value)} /></label>
          <SelectField label="Lifestyle" value={values.lifestyle} options={lifestyleOptions} change={(value) => change('lifestyle', value)} />
          <SelectField label="Main priority" value={values.priority} options={priorityOptions} change={(value) => change('priority', value)} />
        </>}
        {step === 1 && <>
          <SelectField label="Biggest challenge" value={values.challenge} options={challengeOptions} change={(value) => change('challenge', value)} />
          <SelectField label="Preferred schedule" value={values.schedule} options={scheduleOptions} change={(value) => change('schedule', value)} />
        </>}
        {last && <>
          <label className="field">First goal<input maxLength={160} value={values.firstGoal} onChange={(event) => change('firstGoal', event.target.value)} placeholder="Read 10 books this semester" /></label>
          <label className="field">First routine<input maxLength={160} value={values.firstRoutine} onChange={(event) => change('firstRoutine', event.target.value)} placeholder="Evening wind-down" /></label>
        </>}
        {failure && <p className="form-error" role="alert">{failure}</p>}
        <div className="form-actions">
          {step > 0 && <button type="button" className="text-button" disabled={busy} onClick={() => setStep(step - 1)}><ArrowLeft size={16} /> Back</button>}
          <button type="button" className="text-button ml-auto" disabled={busy} onClick={() => void advance(true)}>Skip this step</button>
          <button className="button primary" disabled={busy}>{busy ? 'Saving…' : last ? 'Go to Today' : 'Continue'} {last ? <Check size={16} /> : <ArrowRight size={16} />}</button>
        </div>
      </form>
    </section>
  </main>
}

export function PreferencesForm({ values, save }: { values: Preferences; save: (data: Preferences) => Promise<void> }) {
  const appearanceId = useId()
  const [draft, setDraft] = useState(values)
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  function change(field: keyof Preferences, value: string) {
    setDraft((previous) => ({ ...previous, [field]: value }))
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setFailure('')
    try {
      let timezone: string
      try {
        timezone = new Intl.DateTimeFormat('en', { timeZone: draft.timezone.trim() }).resolvedOptions().timeZone
      } catch {
        throw new Error('Enter a timezone such as America/Los_Angeles or Europe/London.')
      }
      await save({ ...draft, name: draft.name.trim(), timezone })
    } catch (error) {
      setFailure(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }
  return <form className="form-stack" onSubmit={submit}>
    <label className="field">Preferred name<input maxLength={80} value={draft.name} onChange={(event) => change('name', event.target.value)} /></label>
    <div className="form-grid">
      <SelectField label="Lifestyle" value={draft.lifestyle} options={lifestyleOptions} change={(value) => change('lifestyle', value)} />
      <SelectField label="Main priority" value={draft.priority} options={priorityOptions} change={(value) => change('priority', value)} />
      <SelectField label="Biggest challenge" value={draft.challenge} options={challengeOptions} change={(value) => change('challenge', value)} />
      <SelectField label="Preferred schedule" value={draft.schedule} options={scheduleOptions} change={(value) => change('schedule', value)} />
      <div className="field"><label htmlFor={appearanceId}>Appearance</label>
        <select id={appearanceId} value={draft.theme} onChange={(event) => change('theme', event.target.value)}>
        <option value="system">Use device setting</option><option value="light">Light</option><option value="dark">Dark</option>
      </select></div>
      <label className="field">Timezone<input value={draft.timezone} required maxLength={80}
        placeholder="America/Los_Angeles" onChange={(event) => change('timezone', event.target.value)} /></label>
    </div>
    {failure && <p className="form-error" role="alert">{failure}</p>}
    <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save preferences'}</button>
  </form>
}

export function QuickAddForm({ date, save }: {
  date: string; save: (title: string, priority: Priority, dueDate: string | null) => Promise<void>
}) {
  const priorityId = useId()
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const title = String(form.get('title')).trim()
    if (!title) {
      setFailure('Enter a task name.')
      return
    }
    setBusy(true)
    setFailure('')
    try {
      await save(title, form.get('priority') as Priority, String(form.get('date')) || null)
    } catch (error) {
      setFailure(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }
  return <form className="form-stack" onSubmit={submit}>
    <label className="field">Task name<input data-initial-focus name="title" placeholder="What do you need to do?" maxLength={160} required /></label>
    <div className="form-grid">
      <label className="field">Due date<input name="date" type="date" defaultValue={date} /></label>
      <div className="field"><label htmlFor={priorityId}>Priority</label>
        <select id={priorityId} name="priority" defaultValue="Medium"><option>High</option><option>Medium</option><option>Low</option></select>
      </div>
    </div>
    {failure && <p className="form-error" role="alert">{failure}</p>}
    <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Add task'}</button>
  </form>
}
