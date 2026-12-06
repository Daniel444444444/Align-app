import { liveAIEnabled } from '../lib/features'
import { runRequest } from '../lib/request'
import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Sparkles } from 'lucide-react'
import { dateKey, type Workspace } from '../lib/model'
import { addHabitDays } from '../lib/habits'
import { demoFeedbackFacts, weekStart, summarizeFeedback, reviewQuestions, mergeFeedbackPreferences, type FeedbackSettings, type FeedbackActions, type FeedbackSummary, type FeedbackReport, type FeedbackRequest } from '../lib/feedback'
import type { ScheduleAction } from '../lib/scheduling'

interface FeedbackProps {
  actions: FeedbackActions; preferences: FeedbackSettings | null
  saved: (settings: FeedbackSettings) => void
  timezone: string; now: Date; plan: (action: ScheduleAction, date?: string) => void; revision: Workspace
}
const percent = (value: number | null) => value === null ? 'Not enough eligible records' : `${value}%`

export function FeedbackScreen({ actions, preferences, saved, timezone, now, plan, revision }: FeedbackProps) {
  const today = dateKey(now, timezone), currentWeek = weekStart(today)
  const [week, setWeek] = useState(currentWeek), [summary, setSummary] = useState<FeedbackSummary | null>(null)
  const [settings, setSettings] = useState(preferences), [reports, setReports] = useState<FeedbackReport[]>([]), [report, setReport] = useState<FeedbackReport | null>(null)
  const [question, setQuestion] = useState<string>(() => new URLSearchParams(window.location.hash.split('?')[1]).get('daily') === '1' ? 'What is one manageable next step today?' : reviewQuestions[3]), [useAI, setUseAI] = useState(false)
  const [busy, setBusy] = useState(false), [saving, setSaving] = useState(false), [loading, setLoading] = useState(true), [error, setError] = useState(''), [notice, setNotice] = useState(''), [reload, setReload] = useState(0)
  const [last, setLast] = useState<FeedbackRequest | null>(null)
  const client = useRef(actions), controller = useRef<AbortController | null>(null)
  const draftSettings = useRef(settings), canonicalSettings = useRef(preferences)
  draftSettings.current = settings
  function adoptPreferences(prefs: FeedbackSettings) {
    if (canonicalSettings.current && prefs.version < canonicalSettings.current.version) return
    const next = mergeFeedbackPreferences(draftSettings.current, canonicalSettings.current, prefs)
    canonicalSettings.current = prefs; draftSettings.current = next; setSettings(next)
    if (!prefs.share_analytics || !next.share_analytics) setUseAI(false)
  }
  const preferencesDirty = Boolean(settings && preferences && (['proactive', 'daily', 'weekly', 'share_analytics'] as const).some(key => settings[key] !== preferences[key]))
  client.current = actions
  useEffect(() => { if (preferences) adoptPreferences(preferences) }, [preferences])
  useEffect(() => {
    let active = true; setLoading(true); setSummary(null); setError('')
    Promise.all([client.current.facts(week), client.current.history(), client.current.preferences()]).then(([facts, history, prefs]) => {
      if (!active) return
      setSummary(summarizeFeedback(facts)); setReports(history); adoptPreferences(prefs); saved(prefs)
    }).catch(e => { if (active) setError(e.message) }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
    // Caller methods follow workspace changes through the ref; explicit refresh reloads canonical facts.
  }, [week, reload, today, revision])
  useEffect(() => () => controller.current?.abort(), [])
  async function save() {
    if (!settings) return
    setSaving(true); setError(''); setNotice('')
    try { const result = await actions.save(settings); canonicalSettings.current = result; draftSettings.current = result; saved(result); setSettings(result); setLast(null); setNotice('Feedback preferences saved.') }
    catch (e) { setError(e instanceof Error ? e.message : 'Preferences could not be saved. Your edits are kept for retry.') }
    finally { setSaving(false) }
  }
  async function generate(retry = false) {
    if (!settings || !summary) return
    const request: FeedbackRequest = retry && last ? last : { operation: 'feedback', conversation_id: crypto.randomUUID(), request_id: crypto.randomUUID(), week, question, use_ai: useAI, settings_version: settings.version }
    const abort = new AbortController(); controller.current = abort; setBusy(true); setError(''); setLast(request)
    try { const result = await runRequest(signal=>actions.generate(request,signal),abort.signal); setReport(result); setReports(old => [result, ...old.filter(r => r.id !== result.id)]); setLast(null) }
    catch (e) { setError(abort.signal.aborted ? 'Reflection stopped. Retry uses the same request to recover a completed result.' : e instanceof Error ? e.message : 'Reflection unavailable. Try again.') }
    finally { controller.current = null; setBusy(false) }
  }
  function chooseWeek(value: string) { controller.current?.abort(); setWeek(value); setReport(null); setLast(null) }
  return <div className="feedback-page">
    <header className="welcome task-page-heading"><div><p className="date-label">Reflection, at your pace</p><h1>Weekly review</h1><p className="muted">Your actual records, room for context, and one manageable next step.</p></div></header>
    <section className="card panel form-stack" aria-label="Review dates">
      <div className="form-actions"><button className="icon-button" aria-label="Previous review week" disabled={busy || loading || addHabitDays(week, -7) < addHabitDays(today, -91)} onClick={() => chooseWeek(addHabitDays(week, -7))}><ChevronLeft size={18} /></button>
        <label className="field">Week containing<input type="date" value={week} max={today} min={addHabitDays(today, -91)} disabled={busy} onChange={e => { if (e.target.value) chooseWeek(weekStart(e.target.value)) }} /></label>
        <button className="icon-button" aria-label="Next review week" disabled={busy || loading || week >= currentWeek} onClick={() => chooseWeek(addHabitDays(week, 7))}><ChevronRight size={18} /></button>
        <button className="button secondary" disabled={busy || saving} onClick={() => { setReport(null); setReload(n => n + 1) }}>Refresh review</button></div>
      <p className="calendar-hint">Monday–Sunday using your saved local time. Current weeks remain in progress. Upcoming deadlines and goal progress show current saved state even when reviewing an earlier week.</p>
    </section>
    {loading && <p role="status">Loading recorded activity…</p>}
    {summary && <>
      <p>{summary.from} through {summary.to}{summary.partial ? ' · Week in progress' : ' · Finished week'}</p>
      <div className="feedback-metrics">
        <section className="card panel"><h2>Completed tasks</h2><strong className="feedback-number">{summary.tasks.length}</strong><p className="calendar-hint">Saved completion facts. Reopening or deleting a task retracts its fact.</p><details><summary>View completed tasks</summary>{summary.tasks.length ? <ul>{summary.tasks.map(t => <li key={t.id}><a href={`#plan/tasks?task=${t.id}`}>{t.title}</a> · {t.date}</li>)}</ul> : <p>No completion records in this week.</p>}</details></section>
        <section className="card panel"><h2>Routine consistency</h2><strong className="feedback-number">{percent(summary.routines.percent)}</strong><p>{summary.routines.done} of {summary.routines.total} recorded steps · {summary.routines.skipped} skipped checklists</p><p className="calendar-hint">Non-skipped saved checklists only; includes today's saved steps. Missing occurrences are unknown.</p><a href="#goals/routines">Open routines</a></section>
        <section className="card panel"><h2>Habit progress</h2><strong className="feedback-number">{percent(summary.habits.percent)}</strong><p>{summary.habits.done} of {summary.habits.total} required check-ins in finished periods</p><p className="calendar-hint">{summary.habits.pending} observed completions in open periods, shown separately. Rest days create no requirement; weekly quotas count sessions rather than every day.</p><details><summary>Habit breakdown</summary><ul>{summary.habits.rows.map(h => <li key={h.id}>{h.title}: {h.done}/{h.total} finished-period check-ins · {h.pending} in open periods</li>)}</ul></details><a href="#goals/habits">Open habits</a></section>
        <section className="card panel"><h2>Milestones achieved</h2><strong className="feedback-number">{summary.milestones.length}</strong><p className="calendar-hint">Explicit milestone checks in this week. Completed preparation does not confirm a goal's outcome.</p><ul>{summary.milestones.map(m => <li key={m.id}><a href={`#goals/detail?goal=${m.goal_id}`}>{m.title}</a> · {m.date}</li>)}</ul><a href="#goals">Open goals</a></section>
      </div>
      <section className="card panel"><h2>Goals · current saved progress</h2>{summary.goals.length ? <ul className="record-list">{summary.goals.map(g => <li key={g.id}><a href={`#goals/detail?goal=${g.id}`}>{g.title}</a><p>{g.current.toLocaleString()} / {g.target.toLocaleString()} · {g.kind} · {g.achieved ? 'Explicitly achieved' : 'Outcome not confirmed'}</p></li>)}</ul> : <p>No goals saved yet.</p>}<p className="calendar-hint">Numerical goals use logged amounts. Consistency goals count distinct linked dates this current week. Milestone goals show preparation, not proof of an outcome.</p></section>
      <section className="card panel"><h2>Upcoming deadlines</h2>{summary.deadlines.length ? <ul>{summary.deadlines.map(d => <li key={d.kind + d.id}><a href={d.kind === 'task' ? `#plan/tasks?task=${d.id}` : '#goals'}>{d.title}</a> · {d.date} · {d.kind}</li>)}</ul> : <p>No saved deadlines in the next seven dates.</p>}</section>
      <section className="card panel"><h2>Where support may help</h2><p className="calendar-hint">Rules-based observations from saved records. They do not explain why something happened.</p>{summary.support.length ? <ul>{summary.support.map((s, i) => <li key={i}>{s}</li>)}</ul> : <p>No clear support pattern in these limited records. You can still reflect on what felt difficult.</p>}<h3>Experiments for next week</h3><ul>{summary.adjustments.map((s, i) => <li key={i}>{s}</li>)}</ul><div className="form-actions"><button className="button secondary" onClick={() => plan('week', addHabitDays(currentWeek, 7))}>Preview next week's plan</button><button className="button secondary" onClick={() => plan('simplify')}>Preview a lighter schedule</button><button className="button secondary" onClick={() => plan('breakdown')}>Break a task into steps</button><a href="#goals/routines">Review a routine</a></div><p className="calendar-hint">These open the existing planner/editor. Choose dates and tasks, review individual suggestions, and explicitly approve. Nothing is changed by opening a suggestion.</p></section>
      <section className="card panel form-stack"><h2><Sparkles size={19} /> Ask about your progress</h2><div className="ai-prompts">{reviewQuestions.map(q => <button className="button secondary" key={q} disabled={busy} onClick={() => setQuestion(q)}>{q}</button>)}</div><label className="field">Reflection question<textarea aria-label="Reflection question" rows={3} maxLength={1000} value={question} disabled={busy} onChange={e => { setQuestion(e.target.value); setLast(null) }} /></label>
        <label className="check-label"><input type="checkbox" checked={useAI} disabled={!liveAIEnabled || busy || !settings?.share_analytics} onChange={e => { setUseAI(e.target.checked); setLast(null) }} />Live AI coming soon</label><p className="calendar-hint">Rules-based reflection works without a provider. Live feedback needs saved permission below and shares your typed question and bounded review evidence, including task, goal and routine titles/dates. Private notes, journals, wellness and sleep settings are excluded. No background paid requests run.</p>
        {preferencesDirty && <p role="status">Save your feedback preferences before generating a reflection.</p>}<div className="form-actions"><button className="button primary" disabled={busy || saving || preferencesDirty || !settings || !question.trim()} onClick={() => void generate()}>{busy ? 'Preparing reflection…' : 'Generate reflection'}</button>{last && !busy && <button className="button secondary" onClick={() => void generate(true)}>Retry reflection</button>}{busy && <button className="button secondary" onClick={() => controller.current?.abort()}>Stop reflection</button>}</div>
        {report && <article className="feedback-answer"><h3>{report.mode === 'live' ? 'AI-generated reflection' : 'Rules-based reflection · no live AI called'}</h3><p>{report.question}</p><p className="calendar-hint">Saved snapshot: {report.summary.from}–{report.summary.to}. Refresh the review for newer records. No planner changes were made.</p>{report.insights.map((i, n) => <div key={n}><p>{i.text}</p><details><summary>Supporting evidence</summary><p>{report.summary.evidence.find(e => e.key === i.evidence_key)?.text ?? 'Evidence unavailable'}</p></details></div>)}</article>}
      </section>
    </>}
    <section className="card panel form-stack"><h2>Feedback preferences</h2><p>Choose what appears inside Align. These options do not send notifications or automatically call paid AI.</p>{settings ? <fieldset className="routine-form-fields" disabled={saving || busy}>{(['proactive', 'daily', 'weekly', 'share_analytics'] as const).map(key => <label className="check-label" key={key}><input type="checkbox" checked={settings[key]} onChange={e => { setSettings({ ...settings, [key]: e.target.checked }); setLast(null); if (key === 'share_analytics' && !e.target.checked) setUseAI(false) }} />{{ proactive: 'Enable proactive feedback inside Align', daily: 'Show daily suggestions on Today', weekly: 'Show weekly review invitations', share_analytics: 'Allow review evidence to be shared when I explicitly request live feedback' }[key]}</label>)}<button className="button primary" onClick={() => void save()}>Save feedback preferences</button></fieldset> : <p>Preferences unavailable. Refresh the review to retry.</p>}<p className="calendar-hint">Turn off proactive feedback to hide daily suggestions and weekly invitations. Manual reviews remain available. Revoking sharing applies to future requests; it does not erase already saved reflections.</p></section>
    <details className="card panel"><summary>Recent saved reflections</summary>{reports.length ? reports.map(r => <button className="button secondary schedule-saved" key={r.id} disabled={busy} onClick={() => { setReport(r); setWeek(r.summary.from) }}>{r.summary.from} · {r.question} · {r.mode === 'live' ? 'AI' : 'Rules-based'}</button>) : <p>No saved reflections yet.</p>}</details>
    {notice && <p role="status" className="form-status">{notice}</p>}{error && <p role="alert" className="form-error">{error}</p>}
  </div>
}

export function DailyFeedback({ workspace, now, preferences, plan }: { workspace: Workspace; now: Date; preferences: FeedbackSettings | null; plan: (action: ScheduleAction) => void }) {
  if (!preferences?.proactive || (!preferences.daily && !preferences.weekly)) return null
  const today = dateKey(now, workspace.preferences.timezone)
  if (window.location.hash.includes('date=') && new URLSearchParams(window.location.hash.split('?')[1]).get('date') !== today) return null
  const summary = summarizeFeedback(demoFeedbackFacts(workspace, weekStart(today), now))
  return <section className="card panel daily-feedback" aria-label="Daily feedback">
    {preferences.daily && <><h2><Sparkles size={18} /> One manageable next step</h2><p className="calendar-hint">Daily suggestion · rules-based from current saved records · no live AI called</p><p>{summary.deadlines.length ? `You have ${summary.deadlines.length} upcoming deadlines. Try protecting one realistic work block, with room for a break.` : 'Choose one useful next step today. A small plan can leave room for rest and unexpected work.'}</p><button className="button secondary" onClick={() => plan('day')}>Preview a manageable day</button></>}
    {preferences.daily && <p><a href="#ai/review?daily=1">Ask about today</a> · Review the evidence before choosing live AI.</p>}
    {preferences.weekly && <p><a href="#ai/review">Your weekly review is available</a> · Reflect when you are ready.</p>}<a href="#ai/review">Feedback preferences</a>
  </section>
}
