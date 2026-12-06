import { AI_LIMITS, ALIGN_AI_SYSTEM, providerInput, sampleReply, validateAIInput, type AIEvent, type AIMessage, type ContextBundle } from './ai-core.ts'
import { PLAN_SCHEMA, PLAN_INSTRUCTIONS, samplePlan, validateGeneration, validatePlan, type AIProposal } from './ai-plans.ts'
import { schedulingResponse } from './scheduling-service.ts'
import { feedbackResponse } from './feedback-service.ts'
import { wellnessResponse } from './wellness-service.ts'
export interface AIServiceConfig { url: string; publishableKey: string; adminKey: string; providerKey?: string; model?: string; origins: string[]; fetch?: typeof fetch; timeoutMs?: number }
class ServiceError extends Error { constructor(message: string, readonly status = 500) { super(message) } }
function databaseError(message: string) {
  if (message.includes('AI_RATE_LIMIT')) return new ServiceError('Message limit reached. Wait a minute or try again tomorrow if your daily limit is reached.', 429)
  if (message.includes('AI_BUSY')) return new ServiceError('A reply is still running. Try again shortly.', 409)
  if (message.includes('AI_CONFLICT')) return new ServiceError('This message or its sharing settings changed. Refresh and retry.', 409)
  if (message.includes('AI_LIMIT')) return new ServiceError('Conversation limit reached. Start a new conversation or delete an older one.', 429)
  return new ServiceError('The conversation is unavailable. Refresh and check that the latest AI migration is installed.', 400)
}
async function jsonBody(request: Request) {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new ServiceError('Send a JSON message.', 415)
  if (Number(request.headers.get('content-length')) > 24000) throw new ServiceError('Message is too large.', 413)
  const reader = request.body?.getReader(); if (!reader) throw new ServiceError('Send a message.', 400)
  let size = 0, text = ''; const decoder = new TextDecoder()
  try { while (true) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength; if (size > 24000) { await reader.cancel(); throw new ServiceError('Message is too large.', 413) } text += decoder.decode(value, { stream: true }) } text += decoder.decode(); return JSON.parse(text) as unknown }
  catch (error) { if (error instanceof ServiceError) throw error; throw new ServiceError('Send a valid JSON message.', 400) }
  finally { reader.releaseLock() }
}
export async function consumeProvider(response: Response, delta: (text: string) => void) {
  let content = '', usage: Record<string, number> = {}, completed = false
  const append = (text: string) => { if (content.length + text.length > AI_LIMITS.output) throw new Error('Response limit exceeded'); content += text; delta(text) }
  if (response.headers.get('content-type')?.includes('text/event-stream')) {
    const reader = response.body?.getReader(); if (!reader) throw new Error('Missing provider stream')
    const decoder = new TextDecoder(); let buffer = ''
    const event = (block: string) => {
      const raw = block.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n'); if (!raw || raw === '[DONE]') return
      const data = JSON.parse(raw)
      if (data.type === 'response.output_text.delta' || data.type === 'response.refusal.delta') append(String(data.delta ?? ''))
      if (data.type === 'response.failed' || data.type === 'error') throw new Error('Provider failed')
      if (data.type === 'response.completed') { completed = true; const value = data.response?.usage; if (value) usage = { input_tokens: Number(value.input_tokens) || 0, output_tokens: Number(value.output_tokens) || 0 } }
    }
    try { while (true) { const { done, value } = await reader.read(); if (done) break; buffer += decoder.decode(value, { stream: true }).replace(/\r/g, ''); if (buffer.length > 200000) throw new Error('Provider event limit exceeded'); let at: number; while ((at = buffer.indexOf('\n\n')) >= 0) { event(buffer.slice(0, at)); buffer = buffer.slice(at + 2) } } buffer += decoder.decode(); if (buffer.trim()) event(buffer) }
    finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
  } else {
    const data = await response.json(); if (data.status !== 'completed') throw new Error('Provider response incomplete')
    for (const item of data.output ?? []) for (const part of item.content ?? []) if (part.type === 'output_text') append(String(part.text ?? '')); else if (part.type === 'refusal') append(String(part.refusal ?? ''))
    completed = true; usage = { input_tokens: Number(data.usage?.input_tokens) || 0, output_tokens: Number(data.usage?.output_tokens) || 0 }
  }
  if (!completed || !content.trim()) throw new Error('Provider response incomplete')
  return { content, usage }
}
export function createAIHandler(config: AIServiceConfig) {
  const fetcher = config.fetch ?? fetch, model = config.model || 'gpt-6-luna'
  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get('origin'), headers: Record<string, string> = { 'Cache-Control': 'no-store', Vary: 'Origin' }
    if (origin && !config.origins.includes(origin)) return Response.json({ error: 'This app address is not allowed.' }, { status: 403, headers })
    if (origin) headers['Access-Control-Allow-Origin'] = origin
    headers['Access-Control-Allow-Headers'] = 'authorization, apikey, content-type, x-client-info'
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    try {
      if (!['GET', 'POST'].includes(request.method)) throw new ServiceError('Method not allowed.', 405)
      if (!config.url || !config.publishableKey || !config.adminKey) throw new ServiceError('The AI service needs server setup. See the Align setup guide.', 503)
      const authorization = request.headers.get('authorization')
      if (!authorization?.startsWith('Bearer ') || authorization.length > 8192) throw new ServiceError('Sign in to use the assistant.', 401)
      const auth = await fetcher(config.url + '/auth/v1/user', { headers: { apikey: config.publishableKey, Authorization: authorization }, redirect: 'error', signal: AbortSignal.timeout(10000) })
      if (!auth.ok) throw new ServiceError('Your session expired. Sign in again.', 401)
      const user = await auth.json(); if (typeof user.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(user.id)) throw new ServiceError('Sign in to use the assistant.', 401)
      const mode = config.providerKey ? 'live' as const : 'demo' as const
      if (request.method === 'GET') return Response.json({ mode, streaming: mode === 'live', model: mode === 'live' ? model : null }, { headers })
      let input: ReturnType<typeof validateAIInput>, generation: ReturnType<typeof validateGeneration> | null = null
      try {
        const body = await jsonBody(request)
        if(body&&typeof body==='object'&&'operation'in body&&body.operation==='wellness')return await wellnessResponse(request,body,{userId:user.id,headers,rpc,fetcher,providerKey:config.providerKey,model,timeoutMs:config.timeoutMs})
        if(body&&typeof body==='object'&&'operation'in body&&body.operation==='feedback')return await feedbackResponse(request,body,{userId:user.id,headers,rpc,fetcher,providerKey:config.providerKey,model,timeoutMs:config.timeoutMs})
        if(body&&typeof body==='object'&&'operation'in body&&body.operation==='schedule')return await schedulingResponse(request,body,{userId:user.id,headers,rpc,fetcher,providerKey:config.providerKey,model,timeoutMs:config.timeoutMs})
        if (body && typeof body === 'object' && 'operation' in body) {
          generation = validateGeneration(body)
          input = validateAIInput({ conversation_id: generation.conversation_id, request_id: generation.request_id, content: generation.content })
          if (input.content.length > 3600) throw new Error('Describe your plan in up to 3,600 characters.')
          input.content = `[Generate ${generation.kind} draft] ` + input.content
        } else input = validateAIInput(body)
      } catch (error) { if (error instanceof ServiceError) throw error; throw new ServiceError(error instanceof Error ? error.message : 'Invalid message.', 400) }
      async function rpc(name: string, args: Record<string, unknown>, admin = false) {
        const key = admin ? config.adminKey : config.publishableKey
        const credentials: Record<string, string> = admin ? (key.startsWith('sb_secret_') ? {} : { Authorization: `Bearer ${key}` }) : { Authorization: authorization! }
        const result = await fetcher(config.url + '/rest/v1/rpc/' + name, { method: 'POST', headers: { apikey: key, ...credentials, 'Content-Type': 'application/json' }, body: JSON.stringify(args), redirect: 'error', signal: AbortSignal.timeout(15000) })
        const data = await result.json(); if (!result.ok) throw databaseError(String(data.message ?? '')); return data
      }
      const bundle = await rpc('ai_context_bundle', { p_conversation: input.conversation_id }) as ContextBundle
      const providerMessages = providerInput(generation ? { ...bundle, options:{ ...bundle.options, history:false }, history:[] } : bundle, input.request_id, input.content)
      const begin = await rpc('begin_ai_request', { p_owner: user.id, p_conversation: input.conversation_id, p_request: input.request_id, p_content: input.content, p_options: bundle.options, p_mode: mode }, true)
      if (begin.cached) {
        if (generation) {
          const proposals = await rpc('ai_proposal_records', {}) as AIProposal[]
          const proposal = proposals.find(p => p.message_id === begin.cached.id)
          if (!proposal) throw new ServiceError('This draft is no longer available. Open your saved proposals or start a new request.', 409)
          return Response.json({ proposal }, { headers })
        }
        return Response.json({ cached: begin.cached }, { headers })
      }
      if (generation) {
        const kind = generation.kind, abort = new AbortController(), cancel = () => abort.abort()
        const timeout = setTimeout(cancel, config.timeoutMs ?? AI_LIMITS.timeoutMs)
        request.signal.addEventListener('abort', cancel)
        if (request.signal.aborted) cancel()
        try {
          if (abort.signal.aborted) throw new Error('Request cancelled')
          let plan = samplePlan(kind), usage = {}
          if (mode === 'live') {
            const response = await fetcher('https://api.openai.com/v1/responses', { method:'POST', headers:{ Authorization:`Bearer ${config.providerKey}`, 'Content-Type':'application/json' }, body:JSON.stringify({ model, instructions:PLAN_INSTRUCTIONS, input:providerMessages, stream:false, store:false, reasoning:{ effort:'none' }, max_output_tokens:6000, text:{ format:{ type:'json_schema', name:'align_plan_v1', strict:true, schema:PLAN_SCHEMA } } }), redirect:'error', signal:abort.signal })
            if (!response.ok) throw new Error('Provider unavailable')
            const reader = response.body?.getReader(); if (!reader) throw new Error('Missing plan')
            let raw = '', bytes = 0; const decoder = new TextDecoder()
            try { while (true) { const chunk = await reader.read(); if (chunk.done) break; bytes += chunk.value.length; if (bytes > 90000) throw new Error('Plan too large'); raw += decoder.decode(chunk.value, { stream:true }) } raw += decoder.decode() } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
            const data = JSON.parse(raw)
            if (data.status !== 'completed') throw new Error('Plan incomplete')
            const parts = (data.output ?? []).flatMap((item: { content?: { type: string; text?: string }[] }) => item.content ?? [])
            if (parts.some((part: { type: string }) => part.type === 'refusal')) throw new Error('Plan refused')
            plan = validatePlan(JSON.parse(parts.filter((part: { type: string }) => part.type === 'output_text').map((part: { text: string }) => part.text).join('')), kind)
            usage = { input_tokens:Number(data.usage?.input_tokens)||0, output_tokens:Number(data.usage?.output_tokens)||0 }
          }
          plan = validatePlan(plan, kind)
          if (abort.signal.aborted) throw new Error('Request cancelled')
          const proposal = await rpc('finish_ai_generation', { p_owner:user.id, p_request:input.request_id, p_attempt:begin.attempt_id, p_kind:kind, p_plan:plan, p_mode:mode, p_usage:usage }, true)
          return Response.json({ proposal }, { headers })
        } catch {
          await rpc('finish_ai_request', { p_owner:user.id, p_request:input.request_id, p_attempt:begin.attempt_id, p_content:'', p_error:abort.signal.aborted?'cancelled':'provider_unavailable' }, true).catch(() => {})
          throw new ServiceError('The plan could not be generated or validated. No planner records were created. Retry this request or adjust your description.', 503)
        } finally { clearTimeout(timeout); request.signal.removeEventListener('abort', cancel) }
      }
      const abort = new AbortController(); let disconnected = false
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          const encoder = new TextEncoder(), emit = (event: AIEvent) => { if (!disconnected) { try { controller.enqueue(encoder.encode(JSON.stringify(event) + '\n')) } catch { disconnected = true; abort.abort() } } }
          void (async () => {
            const timeout = setTimeout(() => abort.abort(), config.timeoutMs ?? AI_LIMITS.timeoutMs)
            const cancel = () => abort.abort(); request.signal.addEventListener('abort', cancel)
            if (request.signal.aborted) cancel()
            try {
              if (abort.signal.aborted) throw new Error('Request cancelled')
              emit({ type: 'start', mode }); let content: string, usage: Record<string, number> = {}
              if (mode === 'demo') { content = sampleReply(input.content); emit({ type: 'delta', text: content }) }
              else {
                const response = await fetcher('https://api.openai.com/v1/responses', { method: 'POST', headers: { Authorization: `Bearer ${config.providerKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ model, instructions: ALIGN_AI_SYSTEM, input: providerMessages, stream: true, store: false, reasoning: { effort: 'none' }, max_output_tokens: AI_LIMITS.outputTokens }), redirect: 'error', signal: abort.signal })
                if (!response.ok) throw new Error('Provider unavailable')
                const result = await consumeProvider(response, text => emit({ type: 'delta', text })); content = result.content; usage = result.usage
              }
              const message = await rpc('finish_ai_request', { p_owner: user.id, p_request: input.request_id, p_attempt: begin.attempt_id, p_content: content, p_usage: usage }, true) as AIMessage
              emit({ type: 'done', message })
            } catch {
              await rpc('finish_ai_request', { p_owner: user.id, p_request: input.request_id, p_attempt: begin.attempt_id, p_content: '', p_error: abort.signal.aborted ? 'cancelled' : 'provider_unavailable' }, true).catch(() => {})
              emit({ type: 'error', message: abort.signal.aborted ? 'The reply stopped or timed out. You can retry this message.' : 'The AI provider or save service is unavailable. Your message is kept; retry when ready.' })
            } finally { clearTimeout(timeout); request.signal.removeEventListener('abort', cancel); if (!disconnected) { try { controller.close() } catch { /* Client already closed. */ } } }
          })()
        },
        cancel() { disconnected = true; abort.abort() },
      })
      return new Response(stream, { headers: { ...headers, 'Content-Type': 'application/x-ndjson; charset=utf-8', 'X-Accel-Buffering': 'no' } })
    } catch (error) {
      const known = error instanceof ServiceError
      return Response.json({ error: known ? error.message : 'The AI service is unavailable. Check server setup and try again.' }, { status: known ? error.status : 503, headers })
    }
  }
}
