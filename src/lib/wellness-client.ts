import { runRequest } from './request'
import { supabase, errorMessage } from './supabase'
import { accountAI, aiService, defaultContext } from './ai'
import { dateKey } from './model'
import { emptyWellness, validateCheckIn, validateJournal, journalPayload, type WellnessData, type WellnessSettings, type CheckIn, type JournalEntry, type JournalPage, type WellnessAIRequest, type WellnessAIReport } from './wellness'
import { validateWellnessRequest, wellnessEvidence, localWellnessReply } from '../../supabase/functions/_shared/wellness-core'
export interface WellnessClient {
  read(): Promise<WellnessData>; checkin(action: 'save' | 'delete', entry: CheckIn): Promise<WellnessData>; preferences(settings: WellnessSettings): Promise<WellnessData>
  journals(query: string, before?: { date: string; id: string }): Promise<JournalPage>; journal(action: 'save' | 'delete', entry: JournalEntry): Promise<void>
  reports(): Promise<WellnessAIReport[]>; support(input: WellnessAIRequest, signal: AbortSignal): Promise<WellnessAIReport>
}
async function rpc<T>(name: string, args = {}): Promise<T> {
  if (!supabase) throw Error('Sign in to open your private wellness records.')
  const { data, error } = await runRequest(()=>supabase!.rpc(name,args),undefined,20000); if (error) throw Error(errorMessage(error)); return data as T
}
export const accountWellness: WellnessClient = {
  read: () => rpc('wellness_records'), checkin: (action, entry) => rpc('mutate_checkin', { p_action: action, p_entry: entry }), preferences: settings => rpc('save_wellness_settings', { p_settings: settings }),
  journals: async (query, before) => { const page = await rpc<JournalPage>('journal_records', { p_query: query, p_before_date: before?.date ?? null, p_before_id: before?.id ?? null }); return { ...page, entries: page.entries.map(journalPayload) } }, journal: async (action, entry) => { await rpc('mutate_journal', { p_action: action, p_entry: journalPayload(entry) }) },
  reports: () => rpc('wellness_ai_reports'), support: async (input, signal) => { await accountAI.create(input.conversation_id); await accountAI.privacy(input.conversation_id, { ...defaultContext(), history: false }); return (await (await aiService('POST', input, signal)).json()).report },
}
export const demoWellnessKey = 'align:wellness-demo:v1'
interface DemoWellness { records: WellnessData; journals: JournalEntry[]; reports: WellnessAIReport[] }
export function demoWellnessClient(timezone: string): WellnessClient {
  const today = () => dateKey(new Date(), timezone)
  const read = (): DemoWellness => {
    const raw = localStorage.getItem(demoWellnessKey)
    if (!raw) return { records: emptyWellness(today()), journals: [], reports: [] }
    const data = JSON.parse(raw) as DemoWellness
    if (!data.records || !Array.isArray(data.journals) || !Array.isArray(data.reports)) throw Error('Demo wellness data unavailable.')
    return { ...data, records: { ...data.records, today: today() } }
  }
  async function write<T>(apply: (data: DemoWellness) => T): Promise<T> {
    if (!navigator.locks) throw Error('This browser needs Web Locks for safe demo wellness writes.')
    return navigator.locks.request('align:wellness-demo', () => { const data = read(), result = apply(data); localStorage.setItem(demoWellnessKey, JSON.stringify(data)); return result })
  }
  return {
    read: async () => read().records,
    checkin: (action, entry) => write(data => {
      const old = data.records.checkins.find(e => e.log_date === entry.log_date)
      if ((old?.version ?? 0) !== entry.version) throw Error('This check-in changed. Refresh wellness and reopen it.')
      if (action === 'save') validateCheckIn(entry, today())
      data.records.checkins = data.records.checkins.filter(e => e.log_date !== entry.log_date)
      if (action === 'save') data.records.checkins.push({ ...entry, timezone: old?.timezone ?? timezone, version: entry.version + 1 })
      data.records.revision++; return data.records
    }),
    preferences: settings => write(data => {
      if (Object.keys(settings).sort().join(',') !== 'share_checkins,show_today,version' || typeof settings.show_today !== 'boolean' || typeof settings.share_checkins !== 'boolean' || settings.version !== data.records.settings.version) throw Error('Wellness preferences changed. Refresh and review your choices.')
      data.records.settings = { ...settings, version: settings.version + 1 }; data.records.revision++; return data.records
    }),
    journals: async (query, before) => {
      if (query.length > 200) throw Error('Search up to 200 characters.')
      const rows = read().journals.filter(e => (!query || (e.title + ' ' + e.content).toLowerCase().includes(query.toLowerCase())) && (!before || e.log_date < before.date || e.log_date === before.date && e.id < before.id)).sort((a, b) => b.log_date.localeCompare(a.log_date) || b.id.localeCompare(a.id))
      return { entries: rows.slice(0, 30), has_more: rows.length > 30 }
    },
    journal: async (action, entry) => { await write(data => {
      const old = data.journals.find(e => e.id === entry.id)
      if ((old?.version ?? 0) !== entry.version || action === 'delete' && !old) throw Error('This journal entry changed or is unavailable. Refresh your journal.')
      if (action === 'save') validateJournal(entry, today())
      if (action === 'save' && entry.log_date > today() && old?.log_date !== entry.log_date) throw Error('Choose a recorded date on or before today.')
      data.journals = data.journals.filter(e => e.id !== entry.id)
      if (action === 'save') data.journals.unshift({ ...entry, title: entry.title.trim(), version: entry.version + 1 })
    }) },
    reports: async () => read().reports,
    support: async (raw, signal) => {
      const input = validateWellnessRequest(raw); if (signal.aborted) throw Error('Support stopped.')
      return write(data => {
        const settings = data.records.settings
        if (input.settings_version !== settings.version) throw Error('Wellness preferences changed. Refresh and review your sharing choice.')
        const old = data.reports.find(r => r.id === input.request_id); if (old) return old
        const earliest = new Date(today() + 'T12:00:00Z'); earliest.setUTCDate(earliest.getUTCDate() - 6)
        const context = wellnessEvidence({ enabled: settings.share_checkins, version: settings.version, as_of: today(), checkins: settings.share_checkins ? data.records.checkins.filter(e => e.log_date >= earliest.toISOString().slice(0, 10) && e.log_date <= today()).map(e => ({ log_date: e.log_date, mood: e.mood, stress: e.stress, energy: e.energy })) : [] })
        const report: WellnessAIReport = { id: input.request_id, message_id: crypto.randomUUID(), question: input.question, reply: localWellnessReply(context), evidence: context.checkins, mode: 'demo', created_at: new Date().toISOString() }
        data.reports = [report, ...data.reports].slice(0, 20); return report
      })
    },
  }
}
