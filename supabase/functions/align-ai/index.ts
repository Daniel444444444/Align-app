import { createAIHandler } from '../_shared/ai-service.ts'
import { releaseProviderKey } from '../_shared/ai-core.ts'
function namedKey(name: string) { try { const values = JSON.parse(Deno.env.get(name) || '{}'); return typeof values.default === 'string' ? values.default.trim() : '' } catch { return '' } }
Deno.serve(createAIHandler({
  url: Deno.env.get('SUPABASE_URL') || '',
  publishableKey: namedKey('SUPABASE_PUBLISHABLE_KEYS') || Deno.env.get('SUPABASE_ANON_KEY') || '',
  adminKey: namedKey('SUPABASE_SECRET_KEYS') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '',
  providerKey: releaseProviderKey(Deno.env.get('ALIGN_LIVE_AI_ENABLED'), Deno.env.get('OPENAI_API_KEY')),
  model: Deno.env.get('ALIGN_AI_MODEL')?.trim() || 'gpt-6-luna',
  origins: (Deno.env.get('ALIGN_ALLOWED_ORIGINS') || 'http://localhost:5173,http://127.0.0.1:5173').split(',').map(value => value.trim()).filter(Boolean),
}))
