import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Check, ChevronDown, LoaderCircle, Plus, Send, ShieldCheck, Sparkles, Square, Trash2 } from 'lucide-react'
import { accountAI, demoAI, defaultContext, contextKeys, type AIConversation, type AIMessage, type ContextOptions } from '../lib/ai'
import { Empty, Modal } from './ui'
import { runRequest } from '../lib/request'
import {scheduleActions,type ScheduleAction}from'../lib/scheduling'
const labels = { preferences: 'Basic preferences', tasks: 'Tasks (titles, dates and priorities)', calendar: 'Calendar (titles and times)', routines: 'Routine schedules', habits: 'Habit targets and schedules', goals: 'Goal titles and targets', history: 'Earlier messages in this conversation' }
const suggestions = ['Help me choose a manageable next step.', 'How can I leave more breathing room in my day?', 'Help me think through a sustainable routine.']
export function AIAssistant({ demo,plan }: { demo: boolean;plan:(action:ScheduleAction)=>void }) {
  const client = useMemo(() => demo ? demoAI : accountAI, [demo])
  const [conversations, setConversations] = useState<AIConversation[]>([]), [selected, setSelected] = useState<AIConversation | null>(null), [messages, setMessages] = useState<AIMessage[]>([]), [hasMore, setHasMore] = useState(false)
  const [options, setOptions] = useState<ContextOptions>(defaultContext), [draft, setDraft] = useState(''), [partial, setPartial] = useState('')
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [saving, setSaving] = useState(false), [failure, setFailure] = useState(''), [serviceFailure, setServiceFailure] = useState('')
  const [privacyBlocked, setPrivacyBlocked] = useState(false)
  const [mode, setMode] = useState<'live' | 'demo' | 'unknown'>('unknown'), [model, setModel] = useState<string | null>(null)
  const [pending, setPending] = useState<{ requestId: string; content: string } | null>(null), [failed, setFailed] = useState<{ requestId: string; content: string } | null>(null), [deleting, setDeleting] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(() => !matchMedia('(max-width: 760px)').matches)
  const selectedRef = useRef<string | null>(null), controller = useRef<AbortController | null>(null), input = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null), followReply = useRef(true)
  useEffect(() => { if (followReply.current && log.current) log.current.scrollTop = log.current.scrollHeight }, [messages, partial, pending])
  async function open(row: AIConversation) {
    selectedRef.current = row.id; followReply.current = true; setSelected(row); setOptions(row.context_options); setPrivacyBlocked(true); setMessages([]); setHasMore(false); setFailure(''); setPartial(''); setPending(null); setFailed(null); setLoading(true)
    if (matchMedia('(max-width: 760px)').matches) setHistoryOpen(false)
    try {
      const [rows, page] = await Promise.all([client.list(), client.messages(row.id)])
      if (selectedRef.current === row.id) {
        const fresh = rows.find(item => item.id === row.id)
        if (!fresh) throw new Error('This conversation is unavailable. Reload the conversation list.')
        setConversations(rows); setSelected(fresh); setOptions(fresh.context_options); setMessages(page.messages); setHasMore(page.has_more); setPrivacyBlocked(false)
        return fresh
      }
    } catch (error) { if (selectedRef.current === row.id) setFailure(error instanceof Error ? error.message : 'Could not load this conversation.') } finally { if (selectedRef.current === row.id) setLoading(false) }
    return null
  }
  useEffect(() => {
    let active = true
    runRequest(()=>client.list(),undefined,20000).then(rows => { if (active) { setConversations(rows); setLoading(false) } }).catch(error => { if (active) { setFailure(error.message); setLoading(false) } })
    runRequest(()=>client.status(),undefined,20000).then(status => { if (active) { setMode(status.mode); setModel(status.model); setServiceFailure('') } }).catch(error => { if (active) setServiceFailure(error.message) })
    return () => { active = false; controller.current?.abort() }
  }, [client])
  async function refresh(id: string) {
    const [rows, page] = await Promise.all([client.list(), client.messages(id)])
    setConversations(rows)
    if (selectedRef.current === id) { setMessages(page.messages); setHasMore(page.has_more); setSelected(rows.find(row => row.id === id) ?? null) }
  }
  async function create() {
    setSaving(true); setFailure('')
    try { const row = await client.create(crypto.randomUUID()); setConversations(rows => [row, ...rows]); return await open(row) } catch (error) { setFailure(error instanceof Error ? error.message : 'Could not start a conversation.'); return null } finally { setSaving(false) }
  }
  async function savePrivacy(next: ContextOptions) {
    if (!selected) return
    const previous = options
    setOptions(next); setSaving(true); setFailure('')
    try { const row = await client.privacy(selected.id, next); setOptions(row.context_options); setPrivacyBlocked(false); setSelected(row); setConversations(rows => rows.map(old => old.id === row.id ? row : old)) } catch (error) { setOptions(previous); setPrivacyBlocked(true); setFailure('Sharing settings were not saved. Retry the change or reload this conversation before sending. ' + (error instanceof Error ? error.message : '')) } finally { setSaving(false) }
  }
  async function send(event?: FormEvent, retry?: { requestId: string; content: string }) {
    event?.preventDefault(); if (busy || saving || loading || privacyBlocked) return
    const content = (retry?.content ?? draft).trim(); if (!content || content.length > 4000) { setFailure('Enter a message of 1–4,000 characters.'); return }
    const row = selected ?? await create(); if (!row) return
    const requestId = retry?.requestId ?? crypto.randomUUID(), abort = new AbortController(); controller.current = abort
    followReply.current = true; setBusy(true); setFailure(''); setFailed(null); setPartial(''); setPending({ requestId, content }); if (!retry) setDraft('')
    try {
      await runRequest(signal=>client.send(row.id, requestId, content, value => {
        if (value.type === 'start') { setMode(value.mode); setServiceFailure('') }
        if (value.type === 'delta') setPartial(text => text + value.text)
        if (value.type === 'done') setMessages(old => [...old.filter(message => message.id !== value.message.id), value.message].sort((a, b) => a.position - b.position))
      }, signal),abort.signal)
      await refresh(row.id)
    } catch (error) {
      setFailure(abort.signal.aborted ? 'Reply stopped. Your message can be retried.' : error instanceof Error ? error.message : 'Reply unavailable. Retry your message.')
      setFailed({ requestId, content }); await refresh(row.id).catch(() => {})
    } finally { setBusy(false); setPending(null); setPartial(''); controller.current = null }
  }
  const lastUnfinished = [...messages].reverse().find(message => message.role === 'assistant' && message.status !== 'complete')
  const retryMessage = failed ?? (lastUnfinished?.request_id ? { requestId: lastUnfinished.request_id, content: messages.find(message => message.role === 'user' && message.request_id === lastUnfinished.request_id)?.content ?? '' } : null)
  return <>
    <section className="welcome task-page-heading"><div><p className="date-label">Your planning companion</p><h1>Align AI<span className="greeting-period">.</span></h1><p className="muted">Think things through, one manageable step at a time.</p></div><span className="mode-label">{mode === 'live' ? 'AI-generated replies' : mode === 'demo' ? 'Real AI · coming soon' : serviceFailure ? 'AI service unavailable' : 'Checking AI service'}</span></section>
    {demo && <p className="ai-notice">Demo workspace: sample replies only. These conversations stay in this browser and are separate from real accounts.</p>}
    {mode === 'demo' && <p className="ai-notice">Real AI is in progress and coming soon. For now, explore premade examples and rules-based planning. Example replies do not analyze your records.</p>}
    <details className="card panel ai-planning-tools"><summary>Planning tools · rules-based</summary><p className="calendar-hint">Open a separate editable scheduling preview. Rules-based availability and capture work without live AI; chat itself does not save planner changes.</p><div className="planning-actions">{Object.entries(scheduleActions).map(([key,label])=><button className="button secondary"key={key}onClick={()=>plan(key as ScheduleAction)}>{label}</button>)}</div></details>
    {serviceFailure && <div className="form-error" role="status"><p>{serviceFailure}</p><button className="text-button" disabled={busy} onClick={() => { void runRequest(()=>client.status(),undefined,20000).then(status => { setMode(status.mode); setModel(status.model); setServiceFailure('') }).catch(error => setServiceFailure(error.message)) }}>Check service again</button></div>}
    <div className="ai-layout"><aside className="card panel ai-history"><div className="panel-heading"><button className="text-button" aria-expanded={historyOpen} aria-controls="ai-history-list" onClick={() => setHistoryOpen(!historyOpen)}>Conversations <ChevronDown size={15} /></button><button className="icon-button" aria-label="New conversation" disabled={busy || saving || loading} onClick={() => void create()}><Plus size={18} /></button></div>
      {historyOpen && <div id="ai-history-list">{conversations.length ? <ul>{conversations.map(row => <li key={row.id}><button disabled={busy || saving || loading} aria-current={selected?.id === row.id ? 'page' : undefined} onClick={() => void open(row)}><strong>{row.title || 'New conversation'}</strong><small>{new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(new Date(row.updated_at))}</small></button></li>)}</ul> : <Empty>Your saved conversations will appear here.</Empty>}</div>}
    </aside><section className="card panel ai-chat" aria-label="AI conversation"><div className="panel-heading"><Sparkles size={18} /><h2>{selected?.title || 'A little clarity for your day'}</h2>{selected && <button className="icon-button" aria-label="Delete conversation" disabled={busy || saving || loading} onClick={() => setDeleting(true)}><Trash2 size={16} /></button>}</div>
      <details className="ai-privacy"><summary><ShieldCheck size={15} /> Sharing settings for this conversation</summary><p className="muted">Planning sources are off by default. Titles may contain personal information. Descriptions, notes, journal entries and wellness logs are never retrieved. Messages you type here are shared when live AI is active.</p>
        {!selected && <p className="calendar-hint">Start a conversation to choose its sharing settings.</p>}
        <div className="ai-sharing-options">{contextKeys.map(key => <label className="check-label" key={key}><input type="checkbox" checked={options[key]} disabled={!selected || busy || saving || loading} onChange={event => void savePrivacy({ ...options, [key]: event.target.checked })} />{labels[key]}</label>)}</div>
        <p className="calendar-hint">History is limited to recent messages. Replies that used a now-disabled source are left out of future history. To exclude earlier chat content entirely, turn history off or start a new conversation. Changing settings does not erase already-saved messages.</p>
        {saving && <p role="status">Saving sharing settings…</p>}
      </details>
      <div ref={log} onScroll={event => { const element = event.currentTarget; followReply.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80 }} className="ai-messages" role="log" aria-live="polite" aria-relevant="additions" aria-label="Conversation messages">
        {loading && <p className="muted" role="status">Loading conversations…</p>}
        {!loading && !messages.length && !pending && <div className="ai-empty"><Sparkles size={26} /><p>What would make today feel more manageable?</p><div className="ai-prompts">{suggestions.map(prompt => <button className="button secondary" key={prompt} onClick={() => { setDraft(prompt); input.current?.focus() }}>{prompt}</button>)}</div></div>}
        {hasMore && <button className="text-button" disabled={busy || loading} onClick={() => { if (!selected) return; followReply.current = false; setLoading(true); void client.messages(selected.id, messages[0]?.position).then(page => { setMessages(old => [...page.messages, ...old]); setHasMore(page.has_more) }).catch(error => setFailure(error.message)).finally(() => setLoading(false)) }}>Load older messages</button>}
        {messages.map(message => <article className={`ai-message ${message.role}`} key={message.id}><div className="ai-message-meta"><strong>{message.role === 'user' ? 'You' : message.mode === 'demo' ? 'Sample response · no live AI' : message.mode === 'live' ? 'Align AI · AI-generated' : 'Saved assistant message'}</strong><time>{new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(new Date(message.created_at))}</time></div>
          <p>{message.content.replace(/^\[(?:Feedback|Wellness) [a-f0-9]{64}\] /, '') || (message.status === 'pending' ? 'Reply is still pending. If it was interrupted, retry shortly.' : 'This reply could not be completed. You can retry the message.')}</p>
          {message.role === 'assistant' && message.status === 'complete' && <small className="ai-message-sources">{message.mode === 'demo' ? 'Demonstration only; no provider called.' : 'Planning sources permitted: ' + (contextKeys.filter(key => key !== 'history' && message.context_options[key]).join(', ') || 'none')}</small>}
        </article>)}
        {pending && !messages.some(message => message.role === 'user' && message.request_id === pending.requestId) && <article className="ai-message user"><strong>You</strong><p>{pending.content}</p></article>}
        {busy && <article className="ai-message assistant"><strong>{mode === 'demo' ? 'Sample response' : 'Align AI · AI-generated'}</strong><p aria-live="off">{partial || 'Preparing a reply…'}</p><span role="status" className="muted"><LoaderCircle size={14} className="ai-spinner" /> {partial ? 'Reply in progress; not saved yet' : 'Waiting for a reply'}</span></article>}
      </div>
      {failure && <p className="form-error" role="alert">{failure}</p>}
      {failure && !busy && <button className="text-button" disabled={loading || saving} onClick={() => { if (selected) void open(selected); else { setLoading(true); void runRequest(()=>client.list(),undefined,20000).then(rows => { setConversations(rows); setFailure('') }).catch(error => setFailure(error.message)).finally(() => setLoading(false)) } }}>Reload conversations</button>}
      {retryMessage?.content && !busy && <button className="button secondary ai-retry" disabled={loading || saving || privacyBlocked} onClick={() => void send(undefined, retryMessage)}>Retry message</button>}
      <form className="ai-compose" onSubmit={event => void send(event)}><label htmlFor="ai-message-input" className="sr-only">Message Align AI</label><textarea ref={input} id="ai-message-input" value={draft} maxLength={4000} rows={3} placeholder="What would you like help thinking through?" disabled={busy || saving} onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit() } }} />
        <div className="ai-compose-actions"><span className="muted">{draft.length}/4000 · Shift+Enter for a new line</span>{busy ? <button type="button" className="button secondary" onClick={() => controller.current?.abort()}><Square size={14} /> Stop reply</button> : <button className="button primary" disabled={!draft.trim() || saving || loading || privacyBlocked}><Send size={15} /> Send message</button>}</div>
      </form><p className="calendar-hint ai-footer"><Check size={14} /> Advice only. This chat does not change your planner.{mode === 'live' && model ? ` Model: ${model}.` : ''}</p>
    </section></div>
    {deleting && selected && <Modal title="Delete conversation?" close={() => { if (!saving) setDeleting(false) }}><p>Permanently delete this conversation, its messages, associated generation proposals and saved wellness or weekly review reports? Your tasks, routines, habits, goals, check-ins and journal entries are kept. Removing proposal history also removes its undo controls.</p><div className="form-actions"><button className="button secondary" disabled={saving} onClick={() => setDeleting(false)}>Keep conversation</button><button className="button danger-button" disabled={saving} onClick={() => { setSaving(true); void client.remove(selected.id).then(() => { setConversations(rows => rows.filter(row => row.id !== selected.id)); selectedRef.current = null; setSelected(null); setPrivacyBlocked(false); setMessages([]); setDeleting(false); setFailed(null); setFailure(''); setOptions(defaultContext()) }).catch(error => setFailure(error.message)).finally(() => setSaving(false)) }}>Delete conversation and messages</button></div></Modal>}
  </>
}
