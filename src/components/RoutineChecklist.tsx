import { useState } from 'react'
import { Check } from 'lucide-react'
import type { RoutineOccurrence } from '../lib/model'
import type { RoutineActions, RoutineCompletion } from '../lib/routines'
import { errorMessage } from '../lib/supabase'
import { Progress } from './ui'

export function RoutineChecklist({ occurrence, actions, preview = false, compact = false }: {
  occurrence: RoutineOccurrence; actions: RoutineActions; preview?: boolean; compact?: boolean;
}) {
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  async function change(action: RoutineCompletion['action'], stepId?: string, completed?: boolean) {
    setBusy(true); setFailure('')
    try { await actions.complete({ occurrence, action, stepId, completed }) }
    catch (error) { setFailure(errorMessage(error)) } finally { setBusy(false) }
  }
  const percent = occurrence.totalSteps ? Math.round(100 * occurrence.doneSteps / occurrence.totalSteps) : 0
  return <div className="routine-checklist" aria-busy={busy}>
    <div className="routine-progress-label"><span>{occurrence.skipped_at ? 'Skipped' : `${occurrence.doneSteps} of ${occurrence.totalSteps} steps`}</span><strong>{percent}%</strong></div>
    <Progress value={occurrence.doneSteps} total={occurrence.totalSteps} label={`${occurrence.title} completion`} />
    <ul className="routine-checklist-steps">{occurrence.steps.map(step => <li key={step.id}>
      <button type="button" role="checkbox" aria-label={step.title} aria-checked={Boolean(step.completed_at)}
        className={`task-check ${step.completed_at ? 'checked' : ''}`} disabled={busy || preview || Boolean(occurrence.skipped_at)}
        onClick={() => void change('step', step.id, !step.completed_at)}>{step.completed_at && <Check size={14} />}</button>
      <div className="record-copy"><span className={step.completed_at ? 'completed-title' : ''}>{step.title}</span>
        {!compact && step.instructions && <small className="routine-instructions">{step.instructions}</small>}
        {step.estimated_minutes && <small>{step.estimated_minutes} min</small>}</div>
    </li>)}</ul>
    {!occurrence.steps.length && <p className="muted">No steps in this checklist. Edit the routine to add them.</p>}
    {!preview && <div className="routine-actions">
      {occurrence.skipped_at ? <button className="button secondary" disabled={busy} onClick={() => void change('reopen')}>Resume routine</button> : <>
        <button className="button secondary" disabled={busy || !occurrence.totalSteps || Boolean(occurrence.completed_at)} onClick={() => void change('complete')}>Complete all</button>
        <button className="text-button" disabled={busy} onClick={() => void change('skip')}>Skip routine</button>
      </>}
    </div>}
    {busy && <p role="status" className="muted">Saving checklist…</p>}
    {failure && <p role="alert" className="form-error">{failure}</p>}
  </div>
}
