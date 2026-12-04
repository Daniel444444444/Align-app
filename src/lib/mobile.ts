export interface InstallRequest extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}
let pendingInstall: InstallRequest | null = null
export const availableInstall = () => pendingInstall
export function rememberInstall(event: Event) {
  event.preventDefault(); pendingInstall = event as InstallRequest
  window.dispatchEvent(new Event('align:install-available'))
}
export function clearInstall() { pendingInstall = null }

export function installedDisplay() {
  return window.matchMedia('(display-mode: standalone)').matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
}

export function registerAppWorker(notify: (registration: ServiceWorkerRegistration) => void) {
  if (!import.meta.env.PROD || !window.isSecureContext || !('serviceWorker' in navigator)) return () => {}
  let active = true
  const changed = () => { if (active) window.dispatchEvent(new Event('align:worker-active')) }
  navigator.serviceWorker.addEventListener('controllerchange', changed)
  void navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).then(registration => {
    const check = () => { if (active && registration.waiting && navigator.serviceWorker.controller) notify(registration) }
    check()
    registration.addEventListener('updatefound', () => registration.installing?.addEventListener('statechange', check))
  }).catch(() => { if (active) window.dispatchEvent(new Event('align:worker-unavailable')) })
  return () => { active = false; navigator.serviceWorker.removeEventListener('controllerchange', changed) }
}
