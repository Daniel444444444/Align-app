import { validateWellnessRequest, wellnessEvidence, localWellnessReply, WELLNESS_INSTRUCTIONS, WELLNESS_REPLY_SCHEMA } from './wellness-core.ts'
import type { SchedulingAPI } from './scheduling-service.ts'

export async function wellnessResponse(request: Request, body: unknown, api: SchedulingAPI): Promise<Response> {
  let requestId = '', attempt = '', saved = false
  const abort = new AbortController(), stop = () => abort.abort(), timeout = setTimeout(stop, api.timeoutMs ?? 45000)
  request.signal.addEventListener('abort', stop); if (request.signal.aborted) stop()
  try {
    const input = validateWellnessRequest(body), context = wellnessEvidence(await api.rpc('wellness_ai_context', {}))
    if (context.version !== input.settings_version) throw Error('Wellness preferences changed. Refresh and review your sharing choice.')
    const mode = input.use_ai && api.providerKey ? 'live' : 'demo'
    if (mode === 'live' && !context.enabled) throw Error('Save permission to share check-in ratings before requesting Wellness AI.')
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(input))), hash = Array.from(new Uint8Array(bytes)).map(b => b.toString(16).padStart(2, '0')).join('')
    requestId = input.request_id
    // Keep the dedicated conversation free of sensitive-derived content and generic chat history.
    const begin = await api.rpc('begin_ai_request', { p_owner: api.userId, p_conversation: input.conversation_id, p_request: requestId, p_content: `[Wellness ${hash}] ${input.question}`, p_options: { preferences: false, tasks: false, calendar: false, routines: false, habits: false, goals: false, history: false }, p_mode: mode }, true) as { attempt_id: string; cached?: { id: string } }
    if (begin.cached) {
      const reports = await api.rpc('wellness_ai_reports', {}) as { message_id: string }[], report = reports.find(r => r.message_id === begin.cached!.id)
      if (!report) throw Error('Saved wellness response unavailable. Open recent support responses.')
      return Response.json({ report }, { headers: api.headers })
    }
    attempt = begin.attempt_id
    let reply = localWellnessReply(context)
    if (abort.signal.aborted) throw Error('Stopped')
    if (mode === 'live') {
      const response = await api.fetcher('https://api.openai.com/v1/responses', { method: 'POST', redirect: 'error', signal: abort.signal, headers: { Authorization: `Bearer ${api.providerKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: api.model, instructions: WELLNESS_INSTRUCTIONS, input: [{ role: 'user', content: JSON.stringify({ question: input.question, authorized_ratings: context.checkins, as_of: context.as_of }) }], store: false, stream: false, reasoning: { effort: 'none' }, max_output_tokens: 1400, text: { format: { type: 'json_schema', name: 'align_wellness_v1', strict: true, schema: WELLNESS_REPLY_SCHEMA } } }) })
      if (!response.ok) throw Error('Provider unavailable')
      const reader = response.body?.getReader(); if (!reader) throw Error('Missing response')
      let raw = '', size = 0; const decoder = new TextDecoder()
      try { while (true) { const part = await reader.read(); if (part.done) break; size += part.value.length; if (size > 40000) throw Error('Oversized response'); raw += decoder.decode(part.value, { stream: true }) } raw += decoder.decode() } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
      const value = JSON.parse(raw), parts = (value.output ?? []).flatMap((v: { content?: { type: string; text?: string }[] }) => v.content ?? [])
      if (value.status !== 'completed' || parts.some((p: { type: string }) => p.type === 'refusal')) throw Error('Incomplete response')
      const output = JSON.parse(parts.filter((p: { type: string }) => p.type === 'output_text').map((p: { text: string }) => p.text).join(''))
      if (!output || Object.keys(output).join(',') !== 'reply' || typeof output.reply !== 'string' || !output.reply.trim() || output.reply.length > 4000) throw Error('Invalid wellness output')
      reply = output.reply
    }
    if (abort.signal.aborted) throw Error('Stopped')
    const report = await api.rpc('finish_wellness_reply', { p_owner: api.userId, p_request: requestId, p_attempt: attempt, p_question: input.question, p_reply: reply, p_evidence: context.checkins, p_mode: mode, p_settings_version: context.version }, true)
    saved = true; return Response.json({ report }, { headers: api.headers })
  } catch (error) {
    if (attempt && !saved) await api.rpc('finish_ai_request', { p_owner: api.userId, p_request: requestId, p_attempt: attempt, p_content: '', p_error: abort.signal.aborted ? 'cancelled' : 'provider_unavailable' }, true).catch(() => {})
    const message = error instanceof Error ? error.message : '', safe = /^(Wellness preferences changed|Save permission|Choose a valid wellness|Saved wellness response|Message limit|A reply is still)/.test(message)
    const status = error && typeof error === 'object' && 'status' in error && typeof error.status === 'number' && [400, 409, 429, 503].includes(error.status) ? error.status : 400
    return Response.json({ error: safe ? message : attempt ? 'Wellness support stopped or could not be saved. Retry to recover a finished response. No planner changes were made.' : 'Wellness support is unavailable. Check the latest migration and deployment, then retry.' }, { status: attempt ? 503 : status, headers: api.headers })
  } finally { clearTimeout(timeout); request.signal.removeEventListener('abort', stop) }
}
