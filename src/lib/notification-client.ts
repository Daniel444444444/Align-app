import { useEffect, useRef, useState } from 'react'
import { supabase, errorMessage } from './supabase'
import type { Workspace } from './model'
import { afterQuietHours, changeNotification, emptyNotifications, notificationCandidates, notificationState, reconcileNotifications, validateNotificationSettings, type BrowserReminder, type NotificationAction, type NotificationCursor, type NotificationData, type NotificationSettings, type PlannerNotification } from './notifications'

interface NotificationClient {
 read(cursor?: NotificationCursor, view?: string): Promise<NotificationData>
 save(settings: NotificationSettings): Promise<NotificationData>
 change(id: string, version: number, action: NotificationAction): Promise<NotificationData>
 claim(): Promise<BrowserReminder[]>
}
async function rpc<T>(name: string, args = {}): Promise<T> {
 if (!supabase) throw Error('Sign in to use account notifications.')
 const { data, error } = await supabase.rpc(name, args)
 if (error) throw Error(errorMessage(error))
 return data as T
}
const accountNotifications: NotificationClient = {
 read: (cursor, view = 'Unread') => rpc('notification_records', { p_before: cursor?.created_at ?? null, p_before_id: cursor?.id ?? null, p_view: view }),
 save: settings => rpc('save_notification_settings', { p_settings: validateNotificationSettings(settings) }),
 change: (id, version, action) => rpc('change_notification', { p_id: id, p_version: version, p_action: action }),
 claim: () => rpc('claim_browser_notifications'),
}
export const demoNotificationKey = 'align:notifications-demo:v1'
interface DemoStore { settings: NotificationSettings; rows: PlannerNotification[]; receipts: { id: string; cycle: number; at: string }[]; revision: number }
function demoNotifications(workspace: () => Workspace): NotificationClient {
 async function operation<T>(work: (store: DemoStore, now: Date) => T): Promise<T> {
  if (!navigator.locks) throw Error('Safe demo reminders require a browser with Web Locks.')
  return navigator.locks.request(demoNotificationKey, () => {
   const raw = localStorage.getItem(demoNotificationKey), initial = emptyNotifications()
   const store: DemoStore = raw ? JSON.parse(raw) : { settings: initial.settings, rows: [], receipts: [], revision: 0 }, now = new Date()
   if (!Array.isArray(store.rows) || !Array.isArray(store.receipts)) throw Error('Demo reminder storage is unavailable.')
   validateNotificationSettings(store.settings)
   const before = JSON.stringify(store), w = workspace()
   store.rows = reconcileNotifications(store.rows, notificationCandidates(w, store.settings, now), store.settings, w.preferences.timezone, now)
   const result = work(store, now)
   if (JSON.stringify(store) !== before) store.revision++
   if (result && typeof result === 'object' && 'revision' in result) (result as { revision: number }).revision = store.revision
   localStorage.setItem(demoNotificationKey, JSON.stringify(store))
   return result
  })
 }
 function page(store: DemoStore, now: Date, cursor?: NotificationCursor, view = 'Unread'): NotificationData {
  const ascending = view === 'Unread' || view === 'Scheduled'
  const rows = store.rows.filter(n => view === 'All' || view === 'Scheduled' && ['Scheduled', 'Snoozed'].includes(notificationState(n)) || notificationState(n) === view)
   .map(n => ({ ...n, cursor_at: view === 'Unread' || view === 'Scheduled' ? n.deliver_at : view === 'Read' ? n.read_at! : view === 'Dismissed' ? n.dismissed_at! : view === 'Inactive' ? n.cancelled_at! : n.created_at }))
   .filter(n => !cursor || (ascending ? n.cursor_at > cursor.created_at || n.cursor_at === cursor.created_at && n.id > cursor.id : n.cursor_at < cursor.created_at || n.cursor_at === cursor.created_at && n.id < cursor.id))
   .sort((a, b) => (a.cursor_at.localeCompare(b.cursor_at) || a.id.localeCompare(b.id)) * (ascending ? 1 : -1))
  return { settings: store.settings, rows: rows.slice(0, 100), has_more: rows.length > 100, revision: store.revision, server_now: now.toISOString(), unread_count: store.rows.filter(n => n.delivered_at && !n.read_at && !n.dismissed_at && !n.cancelled_at).length }
 }
 return {
  read: (cursor, view) => operation((store, now) => page(store, now, cursor, view)),
  save: settings => operation((store, now) => {
   validateNotificationSettings(settings)
   if (store.settings.version !== settings.version) throw Error('Reminder preferences changed. Reload settings and review your choices.')
   store.settings = { ...structuredClone(settings), version: settings.version + 1 }
   store.rows = reconcileNotifications(store.rows, notificationCandidates(workspace(), store.settings, now), store.settings, workspace().preferences.timezone, now)
   return page(store, now)
  }),
  change: (id, version, action) => operation((store, now) => { store.rows = changeNotification(store.rows, id, version, action, store.settings, workspace().preferences.timezone, now); return page(store, now) }),
  claim: () => operation((store, now) => {
   const at = now.toISOString(), zone = workspace().preferences.timezone
   if (!store.settings.enabled || !store.settings.browser_enabled || Date.parse(afterQuietHours(at, zone, store.settings)) > now.getTime()) return []
   const recent = store.receipts.filter(r => Date.parse(r.at) > now.getTime() - 86400000), count = Math.max(0, Math.min(3 - recent.filter(r => Date.parse(r.at) > now.getTime() - 3600000).length, 12 - recent.length))
   const eligible = store.rows.filter(n => n.delivered_at && Date.parse(n.delivered_at) > now.getTime() - 900000 && !n.read_at && !n.dismissed_at && !n.cancelled_at && !store.receipts.some(r => r.id === n.id && r.cycle === n.delivery_cycle)).sort((a, b) => a.delivered_at!.localeCompare(b.delivered_at!) || a.id.localeCompare(b.id)).slice(0, count)
   store.receipts.push(...eligible.map(n => ({ id: n.id, cycle: n.delivery_cycle, at })))
   return eligible.map(n => ({ id: n.id, delivery_cycle: n.delivery_cycle, target: n.target }))
  }),
 }
}
export function browserNotificationPermission(): NotificationPermission | 'unsupported' {
 try { return typeof window !== 'undefined' && window.isSecureContext && 'Notification' in window ? Notification.permission : 'unsupported' } catch { return 'unsupported' }
}
export function useNotifications(workspace: Workspace, demo: boolean, scope: string, open: () => void) {
 const [state, setState] = useState({ scope, data: emptyNotifications() }), [error, setError] = useState(''), [browserError, setBrowserError] = useState(''), [loading, setLoading] = useState(true)
 const w = useRef(workspace); w.current = workspace
 const currentScope = useRef(scope); currentScope.current = scope
 const openCenter = useRef(open); openCenter.current = open
 const client = useRef<NotificationClient>(accountNotifications), refreshing = useRef(false), popups = useRef<Notification[]>([])
 const data = state.scope === scope ? state.data : emptyNotifications()
 function adopt(next: NotificationData, owner = scope) { if (currentScope.current !== owner) return; setState(old => old.scope !== owner || next.revision >= old.data.revision ? { scope: owner, data: next } : old) }
 async function refresh() {
  if (refreshing.current || document.hidden) return
  const owner = scope; refreshing.current = true
  try { const next = await client.current.read(); adopt(next, owner); if (currentScope.current === owner) setError('') }
  catch (e) { if (currentScope.current === owner) setError(e instanceof Error ? e.message : 'Notifications could not refresh.') }
  finally { refreshing.current = false; if (currentScope.current === owner) setLoading(false) }
 }
 const refreshRef = useRef(refresh); refreshRef.current = refresh
 useEffect(() => {
  client.current = demo ? demoNotifications(() => w.current) : accountNotifications
  refreshing.current = false
  setState({ scope, data: emptyNotifications() }); setError(''); setBrowserError(''); setLoading(true)
  void refreshRef.current()
  const refreshVisible = () => { if (!document.hidden) void refreshRef.current() }, storage = (e: StorageEvent) => { if (demo && e.key === demoNotificationKey) refreshVisible() }
  const timer = window.setInterval(refreshVisible, 30000)
  window.addEventListener('focus', refreshVisible); document.addEventListener('visibilitychange', refreshVisible); window.addEventListener('storage', storage)
  return () => { clearInterval(timer); window.removeEventListener('focus', refreshVisible); document.removeEventListener('visibilitychange', refreshVisible); window.removeEventListener('storage', storage); for (const popup of popups.current) popup.close(); popups.current = [] }
 }, [scope, demo])
 useEffect(() => { const timer = setTimeout(() => void refreshRef.current(), 250); return () => clearTimeout(timer) }, [workspace])
 useEffect(() => {
  if (!data.settings.enabled || !data.settings.browser_enabled || browserNotificationPermission() !== 'granted' || document.hidden || !data.unread_count) return
  let active = true
  void client.current.claim().then(claims => {
   if (!active || document.hidden || browserNotificationPermission() !== 'granted') return
   for (const claim of claims) {
    try {
     const popup = new Notification('Align reminder', { body: 'Open Align to review a planner reminder.', tag: `align:${claim.id}:${claim.delivery_cycle}`, silent: true })
     popup.onclick = () => { window.focus(); openCenter.current(); popup.close() }
     popups.current.push(popup); popup.onclose = () => { popups.current = popups.current.filter(p => p !== popup) }
     setBrowserError('')
    } catch { setBrowserError('This browser could not display an alert. Your in-app reminders remain available.') }
   }
  }).catch(() => { if (active) setBrowserError('Browser alert delivery could not be checked. In-app reminders remain available.') })
  return () => { active = false }
 }, [data.revision, data.unread_count, data.settings.enabled, data.settings.browser_enabled, scope])
 return {
  data, error, browserError, loading, refresh,
  page: (cursor?: NotificationCursor, view?: string) => client.current.read(cursor, view),
  save: async (settings: NotificationSettings) => { const next = await client.current.save(settings); adopt(next); setError(''); return next },
  change: async (n: PlannerNotification, action: NotificationAction) => { try { const next = await client.current.change(n.id, n.version, action); adopt(next); return next } catch (e) { void refreshRef.current(); throw e } },
 }
}
export type NotificationHost = ReturnType<typeof useNotifications>
