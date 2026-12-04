import { Component, useEffect, useState, type ReactNode } from 'react'
import { installedDisplay, registerAppWorker, availableInstall, rememberInstall, clearInstall } from '../lib/mobile'

export function MobileStatus() {
  const [online, setOnline] = useState(navigator.onLine), [returned, setReturned] = useState(false)
  const [update, setUpdate] = useState<ServiceWorkerRegistration | null>(null), [unavailable, setUnavailable] = useState(false)
  useEffect(() => {
    let fullHeight = window.innerHeight
    const offline = () => { setOnline(false); setReturned(false) }
    const connected = () => { setOnline(true); setReturned(true) }
    const failed = () => setUnavailable(true)
    const viewport = () => {
      const view = window.visualViewport
      const editing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? '')
      if (!editing) fullHeight = window.innerHeight
      document.documentElement.style.setProperty('--visible-height', `${view?.height ?? window.innerHeight}px`)
      document.documentElement.style.setProperty('--visible-top', `${view?.offsetTop ?? 0}px`)
      document.documentElement.classList.toggle('keyboard-open', Boolean(view && Math.max(fullHeight, window.innerHeight) - view.height > 150 && editing))
    }
    window.addEventListener('online', connected); window.addEventListener('offline', offline)
    window.addEventListener('beforeinstallprompt', rememberInstall)
    window.addEventListener('appinstalled', clearInstall)
    window.addEventListener('align:worker-unavailable', failed)
    window.visualViewport?.addEventListener('resize', viewport); window.visualViewport?.addEventListener('scroll', viewport)
    document.addEventListener('focusin', viewport); document.addEventListener('focusout', viewport); viewport()
    const unregister = registerAppWorker(setUpdate)
    return () => {
      unregister(); window.removeEventListener('online', connected); window.removeEventListener('offline', offline)
      window.removeEventListener('beforeinstallprompt', rememberInstall); window.removeEventListener('appinstalled', clearInstall)
      window.removeEventListener('align:worker-unavailable', failed)
      window.visualViewport?.removeEventListener('resize', viewport); window.visualViewport?.removeEventListener('scroll', viewport); document.removeEventListener('focusin', viewport); document.removeEventListener('focusout', viewport)
    }
  }, [])
  useEffect(() => { if (returned) { const timer = setTimeout(() => setReturned(false), 8000); return () => clearTimeout(timer) } }, [returned])
  function applyUpdate() {
    if (!window.confirm('Reload to update Align? Save or copy any unsaved edits first.')) return
    if (!update?.waiting) { window.location.reload(); return }
    navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true })
    update.waiting.postMessage('ACTIVATE_UPDATE')
  }
  return <aside className="device-status" aria-label="Connection and app status" aria-live="polite">
    {!online && <p role="status">You’re offline. Account changes need a connection and are not queued. Keep this page open to retain unsaved edits.</p>}
    {returned && <p role="status">Your device is back online. Check saved records before retrying failed actions. Offline changes were not queued.</p>}
    {unavailable && <p role="status">Offline app files could not be prepared. Align can still work online.</p>}
    {update && <p>A new version is ready. <button className="text-button" onClick={applyUpdate}>Reload to update</button></p>}
  </aside>
}

export function InstallHelp() {
  const [request, setRequest] = useState(availableInstall), [installed, setInstalled] = useState(installedDisplay), [notice, setNotice] = useState('')
  const [cacheReady, setCacheReady] = useState(() => Boolean(navigator.serviceWorker?.controller))
  useEffect(() => {
    const available = () => setRequest(availableInstall())
    const done = () => { setInstalled(true); setRequest(null) }
    const ready = () => setCacheReady(Boolean(navigator.serviceWorker?.controller))
    window.addEventListener('align:install-available', available); window.addEventListener('appinstalled', done)
    window.addEventListener('align:worker-active', ready)
    return () => { window.removeEventListener('align:install-available', available); window.removeEventListener('appinstalled', done); window.removeEventListener('align:worker-active', ready) }
  }, [])
  return <section className="install-help"><h3>Install Align</h3>
    {installed ? <p>Align is open as an installed app.</p> : <>
      <p>On iPhone or iPad, open Align in Safari, choose Share → Add to Home Screen, and confirm. On Android, use your browser menu → Install app or Add to Home screen. On desktop, use the address-bar install icon or browser menu when offered.</p>
      {request && <button type="button" className="button secondary" onClick={async () => { try { await request.prompt(); const choice = await request.userChoice; setNotice(choice.outcome === 'accepted' ? 'Installation requested. Follow your browser’s instructions.' : 'Installation dismissed. You can keep using Align in your browser.'); clearInstall(); setRequest(null) } catch { setNotice('Use your browser’s installation menu instead.'); clearInstall(); setRequest(null) } }}>Install on this device</button>}
    </>}
    <p>Installation requires a supported browser and HTTPS (localhost works for testing). Account access and saves need internet. Installation adds no device app blocking, native push or screen time access.</p>
    <p role="status">{!import.meta.env.PROD ? 'Development preview: offline app files are enabled only in a production build.' : cacheReady ? 'Offline application files are ready. Private account records are not cached for offline access.' : 'Offline application files are not ready yet. Keep Align online while they download, or reload and try again.'}</p>
    {notice && <p role="status">{notice}</p>}
  </section>
}

export class ScreenLoadBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    return this.state.failed ? <main className="setup-page"><div className="card setup-card"><h1>This screen could not load</h1><p>Check your connection and reload. Copy any unsaved text first. Account changes are never queued for later.</p><button className="button primary" onClick={() => window.location.reload()}>Reload Align</button></div></main> : this.props.children
  }
}
