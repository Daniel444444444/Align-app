import { useEffect, useState, type FormEvent } from 'react'
import { exportPersonalData, deleteAccount } from '../lib/account'

export function AccountPrivacy({ demo, onBusyChange }: { demo: boolean; onBusyChange: (busy: boolean) => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [status, setStatus] = useState('')
  const [password, setPassword] = useState(''), [confirmation, setConfirmation] = useState('')
  useEffect(() => { onBusyChange(busy); return () => onBusyChange(false) }, [busy, onBusyChange])
  async function download() {
    setBusy(true); setError(''); setStatus('')
    try {
      const data = await exportPersonalData()
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
      const link = document.createElement('a'); link.href = url; link.download = `align-personal-data-${new Date().toISOString().slice(0, 10)}.json`
      link.click(); setTimeout(() => URL.revokeObjectURL(url), 60000)
      setStatus('Export prepared. Check your downloads. Keep this private file safe.')
    } catch (error) { setError(error instanceof Error ? error.message : 'Export failed. Try again.') }
    finally { setBusy(false) }
  }
  async function remove(event: FormEvent) {
    event.preventDefault()
    if (!window.confirm('Permanently delete this account and all its Align records, including journals, conversations and history? This cannot be undone.')) return
    setBusy(true); setError(''); setStatus('')
    try { await deleteAccount(password, confirmation) }
    catch (error) { setError(error instanceof Error ? error.message : 'Deletion could not be confirmed. Try signing in before retrying.') }
    finally { setPassword(''); setBusy(false) }
  }
  return <details className="account-privacy">
    <summary>Privacy, export and account deletion</summary>
    {demo ? <p className="muted">Account export and deletion are available after signing in. This local demo is separate from account data.</p> : <>
      <p className="muted">Download your saved Align records, including private journals, wellness entries and conversations. This is a structured JSON file, not a Word report. It contains private information and excludes passwords and session tokens.</p>
      <button type="button" className="button secondary" disabled={busy} onClick={() => void download()}>{busy ? 'Please wait…' : 'Export my data'}</button>
      <details className="account-delete">
        <summary>Delete my account permanently</summary>
        <p>This removes your login and all saved Align records, including tasks, calendars, routines, habits, goals, journals, AI history and preferences. Export first if you want a copy. Deletion cannot be undone. Operator backups may retain data until their retention period expires; downloaded copies remain yours to remove.</p>
        <form className="form-stack" onSubmit={event => void remove(event)}>
          <label className="field">Current password<input type="password" autoComplete="current-password" required value={password} disabled={busy} onChange={event => setPassword(event.target.value)} /></label>
          <label className="field">Type DELETE MY ACCOUNT<input required autoComplete="off" value={confirmation} disabled={busy} onChange={event => setConfirmation(event.target.value)} /></label>
          <button className="button danger" disabled={busy || !password || confirmation !== 'DELETE MY ACCOUNT'}>{busy ? 'Please wait…' : 'Permanently delete my account'}</button>
        </form>
      </details>
    </>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {status && <p role="status">{status}</p>}
  </details>
}
