import { createClient } from '@supabase/supabase-js'
import { supabase, errorMessage } from './supabase'
import { runRequest } from './request'

export async function exportPersonalData() {
  if (!supabase) throw new Error('Sign in to export your account data.')
  return runRequest(async signal => {
    const { data: user, error: authError } = await supabase!.auth.getUser()
    if (authError || !user.user) throw new Error('Sign in again before exporting.')
    const { data, error } = await supabase!.rpc('export_personal_data').abortSignal(signal)
    if (error) throw new Error(errorMessage(error))
    if (data?.format !== 'align-personal-data' || data.user_id !== user.user.id || !data.tables)
      throw new Error('The export could not be verified. No download was created.')
    return { ...data, account: { id: user.user.id, email: user.user.email, created_at: user.user.created_at } }
  }, undefined, 30000)
}

export async function deleteAccount(password: string, confirmation: string) {
  if (!supabase || confirmation !== 'DELETE MY ACCOUNT') throw new Error('Type DELETE MY ACCOUNT to confirm.')
  const url = import.meta.env.VITE_SUPABASE_URL?.trim() ?? ''
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? ''
  // Isolated, memory-only reauthentication must not switch the main app's session.
  const fresh = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  let ownerId = ''
  await runRequest(async signal => {
    const { data: current, error } = await supabase!.auth.getUser()
    if (error || !current.user?.email) throw new Error('Sign in again before deleting your account.')
    ownerId = current.user.id
    const signed = await fresh.auth.signInWithPassword({ email: current.user.email, password })
    if (signed.error || !signed.data.session) throw new Error('Password could not be confirmed. Try again or reset your password first.')
    if (signal.aborted) throw new Error('Request stopped before deletion. Try again when ready.')
    if (signed.data.user.id !== current.user.id) throw new Error('Account changed. Reload before continuing.')
    const active = await supabase!.auth.getSession()
    if (active.error || active.data.session?.user.id !== ownerId) throw new Error('Account changed. Reload before continuing.')
    const response = await fetch(`${url}/functions/v1/align-account`, {
      method: 'POST', signal, headers: { apikey: key, Authorization: `Bearer ${signed.data.session.access_token}`,
        'Content-Type': 'application/json' }, body: JSON.stringify({ confirmation }),
    })
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      throw new Error(body.message || 'Deletion could not be confirmed. Check whether you can still sign in before retrying.')
    }
  }, undefined, 45000)
  const active = await runRequest(() => supabase!.auth.getSession(), undefined, 10000)
  // Another tab may switch accounts while the confirmed deletion is in flight.
  // Its new account must not be signed out or overwritten by this old operation.
  if (active.error || active.data.session?.user.id !== ownerId) return
  try {
    await runRequest(() => supabase!.auth.signOut({ scope: 'local' }), undefined, 10000)
  } finally {
    // The deletion already succeeded; do not leave a private workspace visible if logout stalls.
    window.location.hash = ''
    window.location.reload()
  }
}
