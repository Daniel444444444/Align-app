import { defaultFeedbackSettings, validateFeedbackRequest, summarizeFeedback, rulesFeedback, validateFeedbackOutput, FEEDBACK_SCHEMA, FEEDBACK_INSTRUCTIONS, type FeedbackFacts, type FeedbackSettings, type FeedbackReport } from './feedback.ts'
import type { SchedulingAPI } from './scheduling-service.ts'

export async function feedbackResponse(request: Request, body: unknown, api: SchedulingAPI): Promise<Response> {
  let requestId = '', attempt = '', saved = false
  const controller = new AbortController(), stop = () => controller.abort(), timer = setTimeout(stop, api.timeoutMs ?? 45000)
  request.signal.addEventListener('abort', stop)
  if (request.signal.aborted) stop()
  try {
    const input = validateFeedbackRequest(body)
    const settings = await api.rpc('feedback_preferences', {}) as FeedbackSettings ?? defaultFeedbackSettings()
    if (settings.version !== input.settings_version) throw Error('Feedback settings changed. Reload and review your choices.')
    const mode = input.use_ai && api.providerKey ? 'live' : 'demo'
    if (mode === 'live' && !settings.share_analytics) throw Error('Save permission to share review evidence before requesting live feedback.')
    const facts = await api.rpc('feedback_context', { p_week: input.week }) as FeedbackFacts
    const summary = summarizeFeedback(facts)
    const canonical = JSON.stringify(input), bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical))
    const hash = Array.from(new Uint8Array(bytes)).map(b => b.toString(16).padStart(2, '0')).join('')
    requestId = input.request_id
    const begin = await api.rpc('begin_ai_request', { p_owner: api.userId, p_conversation: input.conversation_id, p_request: requestId, p_content: `[Feedback ${hash}] ${input.question}`, p_options: { preferences: false, tasks: false, calendar: false, routines: false, habits: false, goals: false, history: false }, p_mode: mode }, true) as { attempt_id: string; cached?: { id: string } }
    if (begin.cached) {
      const rows = await api.rpc('feedback_report_records', {}) as FeedbackReport[]
      const report = rows.find(r => r.message_id === begin.cached!.id)
      if (!report) throw Error('Saved reflection unavailable. Open recent reflections.')
      return Response.json({ report }, { headers: api.headers })
    }
    attempt = begin.attempt_id
    let insights = rulesFeedback(summary, input.question)
    if (controller.signal.aborted) throw Error('Stopped')
    if (mode === 'live') {
      // Numeric metrics stay canonical. Only explicitly permitted, bounded evidence reaches the provider.
      const evidence = summary.evidence.slice(0, 15).map(e => ({ key: e.key, text: e.text.slice(0, 500) }))
      const response = await api.fetcher('https://api.openai.com/v1/responses', {
        method: 'POST', redirect: 'error', signal: controller.signal,
        headers: { Authorization: `Bearer ${api.providerKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: api.model, instructions: FEEDBACK_INSTRUCTIONS, input: [{ role: 'user', content: JSON.stringify({ question: input.question, evidence, period: { from: summary.from, to: summary.to, partial: summary.partial }, support: summary.support.slice(0, 5), experiments: summary.adjustments.slice(0, 5) }) }], store: false, stream: false, reasoning: { effort: 'none' }, max_output_tokens: 1800, text: { format: { type: 'json_schema', name: 'align_feedback_v1', strict: true, schema: FEEDBACK_SCHEMA } } }),
      })
      if (!response.ok) throw Error('Provider unavailable')
      const reader = response.body?.getReader(); if (!reader) throw Error('Missing response')
      let raw = '', size = 0; const decoder = new TextDecoder()
      try { while (true) { const part = await reader.read(); if (part.done) break; size += part.value.length; if (size > 40000) throw Error('Oversized response'); raw += decoder.decode(part.value, { stream: true }) } raw += decoder.decode() } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
      const value = JSON.parse(raw), parts = (value.output ?? []).flatMap((item: { content?: { type: string; text?: string }[] }) => item.content ?? [])
      if (value.status !== 'completed' || parts.some((p: { type: string }) => p.type === 'refusal')) throw Error('Incomplete feedback')
      const output = JSON.parse(parts.filter((p: { type: string }) => p.type === 'output_text').map((p: { text: string }) => p.text).join(''))
      // Validate against the evidence actually supplied, not omitted goal rows.
      insights = validateFeedbackOutput(output, { ...summary, evidence })
    }
    if (controller.signal.aborted) throw Error('Stopped')
    const report = await api.rpc('finish_feedback', { p_owner: api.userId, p_request: requestId, p_attempt: attempt, p_question: input.question, p_mode: mode, p_summary: summary, p_insights: insights, p_settings_version: settings.version }, true)
    saved = true
    return Response.json({ report }, { headers: api.headers })
  } catch (error) {
    if (attempt && !saved) await api.rpc('finish_ai_request', { p_owner: api.userId, p_request: requestId, p_attempt: attempt, p_content: '', p_error: controller.signal.aborted ? 'cancelled' : 'provider_unavailable' }, true).catch(() => {})
    const message = error instanceof Error ? error.message : ''
    const status = error && typeof error === 'object' && 'status' in error && typeof error.status === 'number' && [400, 409, 429, 503].includes(error.status) ? error.status : 400
    const safe = /^(Feedback settings changed|Save permission|Check your review|Saved reflection|Message limit|A reply is still)/.test(message)
    return Response.json({ error: safe ? message : attempt ? 'Feedback stopped or could not be validated. Retry to recover a saved reflection. No planner changes were made.' : 'Feedback is unavailable. Check the new migration and function deployment, then retry.' }, { status: attempt ? 503 : status, headers: api.headers })
  } finally { clearTimeout(timer); request.signal.removeEventListener('abort', stop) }
}
