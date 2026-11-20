import { useId, useState, type FormEvent } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import type { Goal, Workspace } from '../lib/model'
import { newMilestone, type GoalActions } from '../lib/goals'
import { errorMessage } from '../lib/supabase'
import { Modal } from './ui'

export function GoalBuilder({ initial, workspace, actions, close, saved }: { initial: Goal; workspace: Workspace; actions: GoalActions; close: () => void; saved: (id: string) => void }) {
  const [goal, setGoal] = useState(() => structuredClone(initial)), [starting, setStarting] = useState('0'), [busy, setBusy] = useState(false), [failure, setFailure] = useState('')
  const id = useId(), fixedType = initial.history.some(log => log.entry_kind === 'amount')
  function change<K extends keyof Goal>(key: K, value: Goal[K]) { setGoal(g => ({ ...g, [key]: value })) }
  function move(index: number, direction: number) { const list = [...goal.milestones]; [list[index], list[index + direction]] = [list[index + direction], list[index]]; change('milestones', list) }
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setFailure('')
    try {
      if (!goal.title.trim() || !goal.success_criteria.trim()) throw new Error('Enter a goal title and measurable success criteria.')
      if (goal.milestones.some(m => !m.title.trim())) throw new Error('Give every milestone a name or remove the empty milestone.')
      await actions.mutate({ action: 'save', goal: { ...goal, title: goal.title.trim(), milestones: goal.milestones.map((m, position) => ({ ...m, title: m.title.trim(), position })) }, data: { starting_value: Number(starting) } })
      saved(goal.id); close()
    } catch (error) { setFailure(errorMessage(error)) } finally { setBusy(false) }
  }
  return <Modal title={initial.version ? 'Edit goal' : 'Create goal'} close={() => { if (!busy) close() }}><form className="form-stack" onSubmit={submit}>
    <fieldset className="routine-form-fields" disabled={busy}>
      <label className="field">Goal title<input data-initial-focus required maxLength={160} value={goal.title} onChange={e => change('title', e.target.value)} /></label>
      <div className="field"><label htmlFor={id + 'description'}>Description</label><textarea id={id + 'description'} rows={2} maxLength={10000} value={goal.description} onChange={e => change('description', e.target.value)} /></div>
      <div className="field"><label htmlFor={id + 'motivation'}>Personal motivation</label><textarea id={id + 'motivation'} rows={2} maxLength={10000} value={goal.motivation} onChange={e => change('motivation', e.target.value)} /></div>
      <div className="form-grid"><label className="field">Category<input maxLength={80} value={goal.category} onChange={e => change('category', e.target.value)} /></label>
        <label className="field">Target date<input type="date" value={goal.target_date ?? ''} onChange={e => change('target_date', e.target.value || null)} /></label></div>
      <div className="field"><label htmlFor={id + 'kind'}>Goal type</label><select id={id + 'kind'} disabled={fixedType} value={goal.kind} onChange={e => {
        const kind = e.target.value as Goal['kind']; setGoal(g => ({ ...g, kind, target_value: kind === 'milestone' ? null : kind === 'consistency' ? 4 : g.target_value ?? 1, unit: kind === 'consistency' ? 'days per week' : null }))
      }}><option value="milestone">Milestone-based outcome</option><option value="numerical">Numerical goal</option><option value="consistency">Consistency goal</option></select></div>
      <div className="field"><label htmlFor={id + 'criteria'}>Measurable success criteria</label><textarea id={id + 'criteria'} required rows={2} maxLength={10000} placeholder="What must actually happen for this goal to be achieved?" value={goal.success_criteria} onChange={e => change('success_criteria', e.target.value)} /></div>
      {goal.kind !== 'milestone' && <label className="field">{goal.kind === 'consistency' ? 'Completed days per week' : 'Target value'}<input type="number" min={goal.kind === 'consistency' ? 1 : 0.001} max={goal.kind === 'consistency' ? 7 : 1000000000000} step={goal.kind === 'consistency' ? 1 : 'any'} required value={goal.target_value ?? ''} onChange={e => change('target_value', Number(e.target.value))} /></label>}
      {goal.kind === 'numerical' && <>
        <label className="field">Unit<input maxLength={40} disabled={fixedType} placeholder="USD, books, km…" value={goal.unit ?? ''} onChange={e => change('unit', e.target.value || null)} /></label>
        {!initial.version && <label className="field">Starting progress<input type="number" step="any" min={0} max={1000000000000} value={starting} onChange={e => setStarting(e.target.value)} /></label>}
        <p className="calendar-hint">Starting progress is saved as an opening entry. Later progress comes from actual amount entries. Once amounts are logged, create a separate goal to change its type or unit.</p>
      </>}
      {goal.kind === 'consistency' && <p className="calendar-hint">Each local date with a completed linked habit or routine counts once in a Monday–Sunday week, starting from this goal's creation date. Multiple links on the same day are not added together. Link editing recalculates from the currently linked records.</p>}
      <div className="panel-heading"><h3>Milestones</h3><button type="button" className="text-button" disabled={goal.milestones.length >= 100} onClick={() => change('milestones', [...goal.milestones, newMilestone()])}><Plus size={15} /> Add milestone</button></div>
      {goal.milestones.map((m, index) => <section className="routine-step-editor" key={m.id}><div className="routine-step-toolbar"><strong>Milestone {index + 1}</strong><div>
        <button type="button" className="icon-button" aria-label={`Move milestone ${index + 1} up`} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={16} /></button>
        <button type="button" className="icon-button" aria-label={`Move milestone ${index + 1} down`} disabled={index === goal.milestones.length - 1} onClick={() => move(index, 1)}><ArrowDown size={16} /></button>
        <button type="button" className="icon-button" aria-label={`Remove milestone ${index + 1}`} onClick={() => change('milestones', goal.milestones.filter(item => item.id !== m.id))}><Trash2 size={16} /></button></div></div>
        <label className="field">Milestone {index + 1} title<input required maxLength={160} value={m.title} onChange={e => change('milestones', goal.milestones.map(item => item.id === m.id ? { ...item, title: e.target.value } : item))} /></label>
        <label className="field">Milestone {index + 1} date<input type="date" value={m.target_date ?? ''} onChange={e => change('milestones', goal.milestones.map(item => item.id === m.id ? { ...item, target_date: e.target.value || null } : item))} /></label>
      </section>)}
      <p className="calendar-hint">Removing a milestone keeps its tasks linked to the goal. Completing preparation tasks never automatically confirms the goal's outcome.</p>
      <fieldset className="goal-link-options"><legend>Linked habits</legend>{workspace.habits.map(h => <label className="check-label" key={h.id}><input type="checkbox" checked={goal.habit_ids.includes(h.id)} onChange={e => change('habit_ids', e.target.checked ? [...goal.habit_ids, h.id] : goal.habit_ids.filter(value => value !== h.id))} />{h.title}{h.archived_at ? ' (archived)' : ''}</label>)}{!workspace.habits.length && <p className="muted">Create habits in the Habits tab to link them here.</p>}</fieldset>
      <fieldset className="goal-link-options"><legend>Linked routines</legend>{workspace.routineDefinitions.map(r => <label className="check-label" key={r.id}><input type="checkbox" checked={goal.routine_ids.includes(r.id)} onChange={e => change('routine_ids', e.target.checked ? [...goal.routine_ids, r.id] : goal.routine_ids.filter(value => value !== r.id))} />{r.title}{r.archived_at ? ' (archived)' : ''}</label>)}{!workspace.routineDefinitions.length && <p className="muted">Create routines in the Routines tab to link them here.</p>}</fieldset>
      <div className="field"><label htmlFor={id + 'notes'}>Notes</label><textarea id={id + 'notes'} rows={3} maxLength={10000} value={goal.notes} onChange={e => change('notes', e.target.value)} /></div>
    </fieldset>
    {failure && <p className="form-error" role="alert">{failure}</p>}
    <div className="form-actions"><button type="button" className="button secondary" disabled={busy} onClick={close}>Cancel</button><button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save goal'}</button></div>
  </form></Modal>
}
