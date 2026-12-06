import { useEffect, useState } from 'react'
import { ArrowLeft, BookOpen, ChevronLeft, ChevronRight, Droplets, Dumbbell, Moon, Plus, Repeat2, RotateCcw, Sparkles, Sun } from 'lucide-react'
import type { Routine, Workspace } from '../lib/model'
import { dateKey, displayDate } from '../lib/model'
import { addDays } from '../lib/calendar'
import { copyRoutine, fromTemplate, newRoutine, routineColors, routineTemplates, scheduled, snapshot, stepsOnDate, weekday, weekdays, type RoutineActions } from '../lib/routines'
import { errorMessage } from '../lib/supabase'
import { Empty, Modal, Progress } from './ui'
import { RoutineBuilder } from './RoutineBuilder'
import { RoutineChecklist } from './RoutineChecklist'

const icons = { sun: Sun, moon: Moon, sparkles: Sparkles, droplets: Droplets, book: BookOpen, dumbbell: Dumbbell, reset: RotateCcw }
function RoutineIcon({ routine }: { routine: Routine }) {
  const Icon = icons[routine.icon as keyof typeof icons] ?? Repeat2
  return <span className={`icon-tile ${routineColors.includes(routine.color) ? routine.color : 'violet'}`}><Icon size={20} /></span>
}
function duration(routine: Routine, date: string) {
  const minutes = routine.estimated_minutes ?? stepsOnDate(routine, date).reduce((total, step) => total + (step.estimated_minutes ?? 0), 0)
  return minutes ? `${minutes} min` : 'No estimate'
}
export function RoutinesScreen({ workspace, now, actions, initialId, initialDate, select, generate }: {
  workspace: Workspace; now: Date; actions: RoutineActions; initialId?: string; initialDate?: string;
  select: (id?: string, date?: string) => void;
  generate: () => void;
}) {
  const today = dateKey(now, workspace.preferences.timezone)
  const [date, setDate] = useState(initialDate ?? today)
  const [selectedId, setSelectedId] = useState(initialId)
  const [builder, setBuilder] = useState<Routine | null>(null)
  const [templates, setTemplates] = useState(false)
  const [archived, setArchived] = useState(false)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  useEffect(() => { setSelectedId(initialId); setDate(initialDate ?? today) }, [initialId, initialDate, today])
  const selected = workspace.routineDefinitions.find(item => item.id === selectedId)
  function open(id?: string, nextDate = today) { setSelectedId(id); setDate(nextDate); setFailure(''); select(id, nextDate) }
  async function mutate(action: 'archive' | 'restore' | 'delete') {
    if (!selected) return
    setBusy(true); setFailure('')
    try { await actions.save({ action, routine: selected }); setDeleting(false); if (action === 'delete') open() }
    catch (error) { setFailure(errorMessage(error)) } finally { setBusy(false) }
  }
  const existing = selected && workspace.routines.find(item => item.routine_id === selected.id && item.occurrence_date === date)
  const occurrence = existing || (selected && date >= today && scheduled(selected, date) ? snapshot(selected, date, workspace.preferences.timezone) : null)
  const preview = !existing || date > today
  const cards = workspace.routineDefinitions.filter(item => Boolean(item.archived_at) === archived && (!category || item.category === category) &&
    `${item.title} ${item.description} ${item.category}`.toLowerCase().includes(query.toLowerCase()))
  const history = selected ? workspace.routines.filter(item => item.routine_id === selected.id && item.occurrence_date <= today)
    .sort((a, b) => b.occurrence_date.localeCompare(a.occurrence_date)) : []
  return <>
    <section className="welcome task-page-heading routine-page-heading"><div><p className="date-label">Goals / Routines</p><h1>{selected ? selected.title : 'Routines'}<span className="greeting-period">.</span></h1>
      <p>{selected ? selected.description || 'A little structure, one step at a time.' : 'Build a rhythm that works for you.'}</p></div>
      <div className="routine-actions">{selected ? <button className="button primary" onClick={() => setBuilder(selected)}>Edit routine</button> : <>
        <button className="button secondary" onClick={generate}><Sparkles size={16} /> Routine example preview</button>
        <button className="button secondary" onClick={() => setTemplates(true)}>Routine starting points</button>
        <button className="button primary" onClick={() => setBuilder(newRoutine(today))}><Plus size={17} /> New routine</button></>}</div>
    </section>
    {failure && <p role="alert" className="form-error">{failure}</p>}
    {selectedId && !selected && <section className="card panel"><Empty>This routine is unavailable.</Empty><button className="text-button" onClick={() => open()}>Back to routines</button></section>}
    {selected ? <>
      <div className="routine-detail-toolbar"><button className="text-button" onClick={() => open()}><ArrowLeft size={16} /> All routines</button>
        <div className="routine-actions"><button className="button secondary" onClick={() => setBuilder(copyRoutine(selected, today))}>Duplicate</button>
          <button className="button secondary" disabled={busy} onClick={() => void mutate(selected.archived_at ? 'restore' : 'archive')}>{selected.archived_at ? 'Restore' : 'Archive'}</button>
          <button className="text-button" disabled={busy} onClick={() => setDeleting(true)}>Delete routine</button></div></div>
      <div className="routine-detail-grid"><section className="card panel">
        <div className="panel-heading"><RoutineIcon routine={selected} /><h2>{displayDate(date)}</h2></div>
        <div className="routine-date-controls"><button className="icon-button" aria-label="Previous routine week" onClick={() => open(selected.id, addDays(date, -7))}><ChevronLeft size={18} /></button>
          <button className="button secondary" onClick={() => open(selected.id, today)}>Today</button>
          <label className="field">Checklist date<input type="date" value={date} onChange={event => { if (event.target.value) open(selected.id, event.target.value) }} /></label>
          <button className="icon-button" aria-label="Next routine week" onClick={() => open(selected.id, addDays(date, 7))}><ChevronRight size={18} /></button></div>
        <div className="routine-week-selector" role="group" aria-label="Routine weekday">{Array.from({ length: 7 }, (_, index) => {
          const dayDate = addDays(date, index - weekday(date))
          return <button className={`button secondary ${dayDate === date ? 'selected' : ''}`} aria-pressed={dayDate === date} key={dayDate}
            onClick={() => open(selected.id, dayDate)}><span>{weekdays[index]}</span><small>{Number(dayDate.slice(-2))}</small></button>
        })}</div>
        {occurrence ? <>
          {preview && <p className="calendar-hint">{existing
            ? 'This saved date is in the future in your current timezone. Complete it on its scheduled date.'
            : 'Preview · future checklists can change when you edit the routine. Complete them on their scheduled date.'}</p>}
          {existing && existing.definition.version !== selected.version && <p className="calendar-hint">This checklist keeps its saved steps from an earlier routine version.</p>}
          {existing && existing.timezone !== workspace.preferences.timezone && <p className="calendar-hint">This checklist was saved before your timezone changed. Its original date is preserved.</p>}
          <RoutineChecklist key={occurrence.routine_id + date} occurrence={occurrence} actions={actions} habits={workspace.habits} revisions={workspace.habitRevisions} preview={preview} />
        </> : <Empty>{date < today ? 'No saved checklist for this date. Past checklists are not created retroactively.' : 'This routine is not scheduled for this date.'}</Empty>}
      </section><aside className="card panel"><h2>Completion history</h2>
        {history.length ? <ul className="routine-history">{history.map(item => <li key={item.id}><button onClick={() => open(selected.id, item.occurrence_date)}>
          <span>{displayDate(item.occurrence_date)}</span><small>{item.skipped_at ? 'Skipped' : item.completed_at ? 'Complete' : `${item.doneSteps}/${item.totalSteps} steps`}</small>
        </button></li>)}</ul> : <Empty>No saved checklists yet.</Empty>}
      </aside></div>
    </> : !selectedId && <>
      <div className="routine-library-controls"><input type="search" aria-label="Search routines" placeholder="Search routines" value={query} onChange={event => setQuery(event.target.value)} />
        <select aria-label="Routine category" value={category} onChange={event => setCategory(event.target.value)}><option value="">All categories</option>{[...new Set(workspace.routineDefinitions.map(item => item.category).filter(Boolean))].sort().map(value => <option key={value}>{value}</option>)}</select>
        <button className="button secondary" aria-pressed={archived} onClick={() => setArchived(!archived)}>{archived ? 'Show active' : 'Show archived'}</button></div>
      {cards.length ? <div className="routine-library">{cards.map(routine => {
        const current = workspace.routines.find(item => item.routine_id === routine.id && item.occurrence_date === today)
        return <article className="card panel routine-card" key={routine.id}><div className="panel-heading"><RoutineIcon routine={routine} /><div><h2>{routine.title}</h2><small className="muted">{routine.category || 'Uncategorized'}</small></div></div>
          <p className="muted">{routine.scheduled_days.length === 7 ? 'Every day' : routine.scheduled_days.map(day => weekdays[day]).join(' · ')}{routine.preferred_time ? ` · ${routine.preferred_time.slice(0, 5)}` : ''}</p>
          <p className="muted">{duration(routine, today)}</p>
          <div className="routine-card-progress"><span>{current ? current.skipped_at ? 'Skipped today' : `${current.doneSteps}/${current.totalSteps} steps today` : 'Not scheduled today'}</span>
            <Progress value={current?.doneSteps ?? 0} total={current?.totalSteps ?? 0} label={`${routine.title} today`} /></div>
          <button className="button secondary" onClick={() => open(routine.id)}>Open checklist <ChevronRight size={16} /></button>
        </article>
      })}</div> : <section className="card panel"><Empty>{query || category ? 'No routines match these filters.' : archived ? 'No archived routines.' : 'No routines yet. Create your own or start with a template.'}</Empty></section>}
    </>}
    {builder && <RoutineBuilder initial={builder} categories={workspace.categories} habits={workspace.habits} actions={actions} close={() => setBuilder(null)}
      saved={() => { if (!builder.version) { setArchived(false); setQuery(''); setCategory('') } }} />}
    {templates && <Modal title="Routine starting points" close={() => setTemplates(false)}><p className="muted">Real AI personalization is coming soon. Choose a premade starting point and customize its days, instructions and steps to make it your own. Nothing is saved until you confirm.</p>
      <div className="routine-template-list">{routineTemplates.map(template => <button className="button secondary" key={template.key} onClick={() => { setTemplates(false); setBuilder(fromTemplate(template.key, today)) }}><strong>{template.title}</strong><small>{template.description}</small></button>)}</div>
    </Modal>}
    {deleting && selected && <Modal title="Delete routine?" close={() => { if (!busy) setDeleting(false) }}><p>This permanently deletes {selected.title} and its entire completion history. Archive it to keep the history.</p>
      <div className="form-actions"><button className="button secondary" disabled={busy} onClick={() => setDeleting(false)}>Keep routine</button><button className="button danger-button" disabled={busy} onClick={() => void mutate('delete')}>Delete routine and history</button></div>
      {failure && <p role="alert" className="form-error">{failure}</p>}
    </Modal>}
  </>
}
