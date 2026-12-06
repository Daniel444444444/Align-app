import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Orbit, X, type LucideIcon } from 'lucide-react'
import { runRequest } from '../lib/request'

export function Wordmark() {
  return <span className="wordmark"><span className="brand-icon"><Orbit size={23} strokeWidth={2.2} /></span>align<span className="wordmark-dot">.</span></span>
}

export function IconTile({ icon: Icon, tone = 'violet' }: { icon: LucideIcon; tone?: string }) {
  return <span aria-hidden="true" className={`icon-tile ${tone}`}><Icon size={19} strokeWidth={1.9} /></span>
}

export function Progress({ value, total, label }: { value: number; total: number; label: string }) {
  return (
    <div className="progress-track" role="progressbar" aria-label={label}
      aria-valuenow={value} aria-valuemin={0} aria-valuemax={total || 1}>
      <span style={{ width: `${total ? Math.min(100, 100 * value / total) : 0}%` }} />
    </div>
  )
}

export function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const dialog = ref.current
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialog?.showModal()
    dialog?.querySelector<HTMLElement>('[data-initial-focus]')?.focus()
    return () => { dialog?.close(); document.body.style.overflow = previousOverflow }
  }, [])
  return (
    <dialog ref={ref} aria-labelledby={id} onClick={(event) => {
      if (event.target !== event.currentTarget) return
      const box = event.currentTarget.getBoundingClientRect()
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close()
    }} onCancel={(event) => { event.preventDefault(); close() }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          close()
        }
      }}>
      <div className="dialog-heading">
        <h2 id={id}>{title}</h2>
        <button className="icon-button" aria-label="Close dialog" onClick={close}><X size={20} /></button>
      </div>
      {children}
    </dialog>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty-state">{children}</p>
}

export function Dismissible({ label, dismiss, children }: { label: string; dismiss: () => Promise<void>; children: ReactNode }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  return <div className="dismissible-card"><button className="icon-button dismiss-card" aria-label={label} disabled={busy} onClick={() => {
    setBusy(true); setError(''); void runRequest(()=>dismiss(),undefined,20000).catch(error => setError(error instanceof Error ? error.message : 'Could not hide this card. Try again.')).finally(() => setBusy(false))
  }}><X size={17} /></button>{children}{error && <p role="alert" className="form-error">{error}</p>}</div>
}
