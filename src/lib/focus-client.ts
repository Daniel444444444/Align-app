import { supabase, errorMessage } from './supabase'
import { dateKey, type Workspace } from './model'
import { changeFocus, emptyFocusData, type FocusData, type FocusMutation, type ScreenDay, type ScreenPlan } from './focus'
export interface FocusClient { read(): Promise<FocusData>; mutate(command: FocusMutation): Promise<FocusData>; day(day: ScreenDay): Promise<FocusData>; plan(plan: ScreenPlan): Promise<FocusData> }
function received(data: FocusData): FocusData { return { ...data, received_at: Date.now() } }
async function rpc(name: string, args = {}) {
  if (!supabase) throw Error('Sign in to save focus sessions.')
  const { data, error } = await supabase.rpc(name, args)
  if (error) throw Error(errorMessage(error))
  return received(data as FocusData)
}
export const accountFocus: FocusClient = { read: () => rpc('focus_records'), mutate: command => rpc('mutate_focus', { p_command: command }), day: day => rpc('save_screen_day', { p_day: day }), plan: plan => rpc('save_screen_plan', { p_plan: plan }) }
export const demoFocusKey = 'align:focus-demo:v1'
function readDemo() {
  const raw = localStorage.getItem(demoFocusKey)
  if (!raw) return emptyFocusData()
  const data = JSON.parse(raw) as FocusData
  if (!Array.isArray(data.sessions) || !Array.isArray(data.screen_days) || !data.screen_plan) throw Error('Saved demo focus data is unavailable.')
  return data
}
export function demoFocusClient(workspace: Workspace): FocusClient {
  async function write(apply: (data: FocusData) => FocusData): Promise<FocusData> {
    if (!navigator.locks) throw Error('This browser needs Web Locks support for safe demo focus sessions.')
    return navigator.locks.request('align:focus-demo', async () => {
      const next = apply(readDemo()); next.server_now = new Date().toISOString()
      localStorage.setItem(demoFocusKey, JSON.stringify(next)); return received(next)
    })
  }
  return {
    read: async () => received({ ...readDemo(), server_now: new Date().toISOString() }),
    mutate: command => write(data => changeFocus(data, command, new Date().toISOString(), workspace.preferences.timezone, { tasks: workspace.tasks.filter(t => !t.archived_at), goals: workspace.goals.filter(g => !g.archived_at) })),
    day: day => write(data => {
      const today = dateKey(new Date(), workspace.preferences.timezone), minimum = new Date(today + 'T12:00:00Z'); minimum.setUTCDate(minimum.getUTCDate() - 365)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day.log_date) || new Date(day.log_date + 'T12:00:00Z').toISOString().slice(0, 10) !== day.log_date || day.log_date > today || day.log_date < minimum.toISOString().slice(0, 10) || !Number.isInteger(day.minutes) || day.minutes < 0 || day.minutes > 1440 || !Number.isInteger(day.distracting_minutes) || day.distracting_minutes < 0 || day.distracting_minutes > day.minutes) throw Error('Choose a recorded date within a year and valid minutes.')
      if ((data.screen_days.find(d => d.log_date === day.log_date)?.version ?? 0) !== day.version) throw Error('This manual entry changed. Refresh focus.')
      return { ...data, screen_days: [{ ...day, version: day.version + 1 }, ...data.screen_days.filter(d => d.log_date !== day.log_date)] }
    }),
    plan: plan => write(data => {
      if (plan.version !== data.screen_plan.version) throw Error('This plan changed. Refresh focus.')
      if (typeof plan.title !== 'string' || plan.title.length > 160 || plan.target_minutes !== null && (!Number.isInteger(plan.target_minutes) || plan.target_minutes < 0 || plan.target_minutes > 1440 || !plan.title.trim())) throw Error('Name your plan and choose minutes from 0 to 1440.')
      return { ...data, screen_plan: { ...plan, title: plan.title.trim(), version: plan.version + 1 } }
    }),
  }
}
