import { createAccountHandler } from '../_shared/account-service.ts'
function namedKey(name: string) { try { const values = JSON.parse(Deno.env.get(name) || '{}'); return typeof values.default === 'string' ? values.default.trim() : '' } catch { return '' } }
Deno.serve(createAccountHandler({
  url: Deno.env.get('SUPABASE_URL') || '',
  publishableKey: namedKey('SUPABASE_PUBLISHABLE_KEYS') || Deno.env.get('SUPABASE_ANON_KEY') || '',
  adminKey: namedKey('SUPABASE_SECRET_KEYS') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '',
  origins: (Deno.env.get('ALIGN_ALLOWED_ORIGINS') || 'http://localhost:5173,http://127.0.0.1:5173').split(',').map(value => value.trim()).filter(Boolean),
}))
