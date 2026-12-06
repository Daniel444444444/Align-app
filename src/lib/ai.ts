import { supabase, errorMessage } from './supabase'
import { runRequest } from './request'
import { defaultContext, sampleReply, validateOptions, type AIConversation, type AIMessage, type AIEvent, type ContextOptions, type MessagePage } from '../../supabase/functions/_shared/ai-core'
export { defaultContext, contextKeys } from '../../supabase/functions/_shared/ai-core'
export type { AIConversation, AIMessage, AIEvent, ContextOptions, MessagePage } from '../../supabase/functions/_shared/ai-core'
export interface AIClient {
  list(): Promise<AIConversation[]>; create(id: string): Promise<AIConversation>; privacy(id: string, options: ContextOptions): Promise<AIConversation>; remove(id: string): Promise<void>
  messages(id: string, before?: number): Promise<MessagePage>; status(): Promise<{ mode: 'demo' | 'live'; model: string | null; streaming: boolean }>
  send(id: string, requestId: string, content: string, event: (event: AIEvent) => void, signal: AbortSignal): Promise<void>
}
async function rpc<T>(name: string, args = {}): Promise<T> { if (!supabase) throw new Error('Sign in to use saved conversations.'); const { data, error } = await runRequest(()=>supabase!.rpc(name, args),undefined,20000); if (error) throw new Error(errorMessage(error)); return data as T }
export async function aiService(method: string, body?: unknown, signal?: AbortSignal) {
  const session = await supabase?.auth.getSession(); const token = session?.data.session?.access_token
  if (!token) throw new Error('Sign in to use the assistant.')
  let response: Response
  try { response = await fetch(import.meta.env.VITE_SUPABASE_URL.trim() + '/functions/v1/align-ai', { method, headers: { Authorization: `Bearer ${token}`, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY.trim(), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal, redirect: 'error' }) }
  catch (error) { if (signal?.aborted) throw error; throw new Error('The AI assistant is unavailable. Try again or check the Align setup guide.') }
  if (!response.ok) { let message = 'AI service unavailable. Check the setup guide and retry.'; try { const data = await response.json(); if (typeof data.error === 'string') message = data.error } catch { /* Gateway errors may not be JSON. */ } throw new Error(message) }
  return response
}
export const accountAI: AIClient = {
  list: () => rpc('ai_conversation_records'), create: id => rpc('create_ai_conversation', { p_id: id }), privacy: (id, options) => rpc('save_ai_privacy', { p_id: id, p_options: validateOptions(options) }), remove: id => rpc('delete_ai_conversation', { p_id: id }),
  messages: (id, before) => rpc('ai_message_records', { p_conversation: id, p_before: before ?? null }),
  status: () => runRequest(async signal => (await aiService('GET',undefined,signal)).json(),undefined,20000),
  send: async (id, requestId, content, event, signal) => {
    const response = await aiService('POST', { conversation_id: id, request_id: requestId, content }, signal)
    if (response.headers.get('content-type')?.includes('application/json')) { const data = await response.json(); if (data.cached) { event({ type: 'done', message: data.cached }); return } throw new Error('The AI service returned an incomplete reply.') }
    const reader = response.body?.getReader(); if (!reader) throw new Error('The AI service returned no reply.')
    const decoder = new TextDecoder(); let buffer = '', finished = false
    function consume(line: string) { if (!line.trim()) return; const data = JSON.parse(line) as AIEvent; event(data); if (data.type === 'done') finished = true; if (data.type === 'error') throw new Error(data.message) }
    try { while (true) { const { value, done } = await reader.read(); if (done) break; buffer += decoder.decode(value, { stream: true }); let at: number; while ((at = buffer.indexOf('\n')) >= 0) { consume(buffer.slice(0, at)); buffer = buffer.slice(at + 1) } if (buffer.length > 32000) throw new Error('The AI reply was too large.') } buffer += decoder.decode(); if (buffer.trim()) consume(buffer); if (!finished) throw new Error('The connection stopped before the reply was saved. Retry to recover it.') }
    finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
  },
}
const demoKey = 'align:ai-demo:v1'
interface DemoChats { conversations: AIConversation[]; messages: AIMessage[] }
function readDemo(): DemoChats { try { const value = JSON.parse(localStorage.getItem(demoKey) || '{}'); return { conversations: value.conversations ?? [], messages: value.messages ?? [] } } catch { return { conversations: [], messages: [] } } }
function writeDemo(value: DemoChats) { localStorage.setItem(demoKey, JSON.stringify(value)) }
export const demoAI: AIClient = {
  list: async () => readDemo().conversations,
  create: async id => { const data = readDemo(), existing = data.conversations.find(row => row.id === id); if (existing) return existing; if (data.conversations.length >= 100) throw new Error('Delete an older conversation first.'); const date = new Date().toISOString(), row = { id, title: 'New conversation', created_at: date, updated_at: date, context_options: defaultContext() }; data.conversations.unshift(row); writeDemo(data); return row },
  privacy: async (id, options) => { const data = readDemo(), row = data.conversations.find(row => row.id === id); if (!row) throw new Error('Conversation unavailable.'); row.context_options = validateOptions(options); writeDemo(data); return row },
  remove: async id => { const data = readDemo(); writeDemo({ conversations: data.conversations.filter(row => row.id !== id), messages: data.messages.filter(row => row.conversation_id !== id) }) },
  messages: async (id, before) => { const rows = readDemo().messages.filter(row => row.conversation_id === id && (before === undefined || row.position < before)); return { messages: rows.slice(-50), has_more: rows.length > 50 } },
  status: async () => ({ mode: 'demo', model: null, streaming: false }),
  send: async (id, requestId, content, event, signal) => {
    if (signal.aborted) throw new Error('Reply stopped.')
    const data = readDemo(), conversation = data.conversations.find(row => row.id === id); if (!conversation) throw new Error('Conversation unavailable.')
    const previous = data.messages.find(row => row.request_id === requestId && row.role === 'assistant'); if (previous) { event({ type: 'done', message: previous }); return }
    const rows = data.messages.filter(row => row.conversation_id === id); if (rows.length >= 500) throw new Error('Start a new conversation to continue.')
    const base = { conversation_id: id, request_id: requestId, status: 'complete' as const, mode: 'demo' as const, context_options: conversation.context_options, created_at: new Date().toISOString(), error_code: null }
    const user: AIMessage = { ...base, id: crypto.randomUUID(), role: 'user', content, position: (rows.at(-1)?.position ?? 0) + 1 }
    const assistant: AIMessage = { ...base, id: crypto.randomUUID(), role: 'assistant', content: sampleReply(content), position: user.position + 1 }
    data.messages.push(user, assistant); conversation.title = conversation.title === 'New conversation' ? content.slice(0, 60) : conversation.title; conversation.updated_at = base.created_at; writeDemo(data)
    event({ type: 'start', mode: 'demo' }); event({ type: 'delta', text: assistant.content }); event({ type: 'done', message: assistant })
  },
}
