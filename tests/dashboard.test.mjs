import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { PGlite } from '@electric-sql/pglite'
const cache = new Map()
async function moduleURL(name) {
  if (cache.has(name)) return cache.get(name)
  let code = ts.transpileModule(await readFile(new URL('../src/lib/' + name + '.ts', import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
  code = code.replace(/(['"])@js-temporal\/polyfill\1/g, JSON.stringify(import.meta.resolve('@js-temporal/polyfill')))
  for (const [, dependency] of code.matchAll(/from ['"]\.\/([^'"]+)['"]/g)) code = code.replaceAll(`'./${dependency}'`, JSON.stringify(await moduleURL(dependency))).replaceAll(`"./${dependency}"`, JSON.stringify(await moduleURL(dependency)))
  const url = 'data:text/javascript;base64,' + Buffer.from(code).toString('base64'); cache.set(name, url); return url
}
const { dashboardRecords, emptyDashboard, applyDemoDashboard } = await import(await moduleURL('dashboard'))
const { normalizeEvent } = await import(await moduleURL('calendar'))
const { fromTemplate, snapshot } = await import(await moduleURL('routines'))
const { newHabit } = await import(await moduleURL('habits'))
const date = '2026-11-19', stamp = '2026-11-19T20:00:00Z'
const task = (changes = {}) => ({ id: randomUUID(), title: 'Action', due_date: date, completed_at: null, archived_at: null, priority: 'Medium', ...changes })
const base = () => ({ preferences: { timezone: 'America/Los_Angeles' }, tasks: [], events: [], routines: [], routineDefinitions: [], habits: [], habitLogs: [], habitRevisions: [], dashboard: emptyDashboard() })

test('dashboard uses unique due/time-blocked task IDs and excludes unrelated, overdue-only, archived and future activities', () => {
  const w = base(), due = task(), scheduled = task({ due_date: '2026-11-25' }), overdue = task({ due_date: '2026-11-18' })
  w.tasks = [due, scheduled, overdue, task({ archived_at: stamp }), task({ due_date: null })]
  w.events = [due, due, scheduled].map(t => normalizeEvent({ id: randomUUID(), title: t.title, task_id: t.id, starts_at: stamp, ends_at: '2026-11-19T21:00:00Z' }, w.preferences.timezone))
  let d = dashboardRecords(w, date, date)
  assert.equal(d.tasks.length, 2); assert.equal(d.total, 2); assert.equal(d.overdue.length, 1)
  due.completed_at = stamp; d = dashboardRecords(w, date, date); assert.equal(d.percent, 50)
  assert.equal(dashboardRecords(w, '2026-11-25', date).total, 0)
  assert.equal(dashboardRecords(w, '2026-11-25', date).percent, 0)
  assert.equal(w.tasks.length, 5); assert.equal(scheduled.due_date, '2026-11-25')
})
test('dashboard respects rest days, weekly quotas and skipped routines; counts linked scheduled activities explicitly', () => {
  const w = base(), daily = { ...newHabit('2026-11-16'), title: 'Daily' }, rest = { ...newHabit('2026-11-16'), scheduled_days: [0] }, weekly = { ...newHabit('2026-11-16'), frequency: 'weekly', sessions_per_week: 2 }
  w.habits = [daily, rest, weekly]; w.habitLogs = ['2026-11-16', '2026-11-17'].map(log_date => ({ habit_id: weekly.id, log_date, value: 1 }))
  w.habitLogs.push({ habit_id: daily.id, log_date: date, value: 1 })
  const definition = fromTemplate('morning', '2026-11-16'), occurrence = snapshot(definition, date, w.preferences.timezone)
  occurrence.completed_at = stamp; w.routines = [occurrence, { ...occurrence, id: randomUUID(), routine_id: randomUUID(), skipped_at: stamp }]; w.routineDefinitions = [definition]
  const d = dashboardRecords(w, date, date)
  assert.equal(d.habits.length, 2); assert.equal(d.habits.find(row => row.habit.id === weekly.id).optional, true)
  assert.equal(d.total, 2); assert.equal(d.complete, 2)
  assert.equal(dashboardRecords(w, '2026-11-20', date).previews.length, 1)
  assert.equal(dashboardRecords(w, '2026-11-18', date).routines.length, 0)
  assert.equal(w.routines.length, 2)
  w.routineDefinitions[0].archived_at = stamp
  assert.equal(dashboardRecords(w, date, date).routines.length, 1)
  assert.equal(dashboardRecords(w, date, '2026-11-20').routines.length, 2)
})
test('date-scoped priorities retain order and do not alter task records or hidden-section progress', () => {
  const w = base(), a = task(), b = task({ priority: 'High' }); w.tasks = [a,b]
  assert.equal(dashboardRecords(w, date, date).priorities[0].id, b.id)
  w.dashboard = applyDemoDashboard(w.dashboard, { kind: 'priorities', date, task_ids: [a.id,b.id], version: 0 })
  assert.deepEqual(dashboardRecords(w, date, date).priorities.map(t => t.id), [a.id,b.id])
  w.dashboard = applyDemoDashboard(w.dashboard, { kind: 'settings', hidden: ['tasks','habits'], collapsed: ['routines'], version: 0 })
  assert.equal(dashboardRecords(w, date, date).total, 2)
  assert.throws(() => applyDemoDashboard(w.dashboard, { kind: 'priorities', date, task_ids: [], version: 0 }), /changed/)
  w.dashboard = applyDemoDashboard(w.dashboard, { kind: 'priorities', date, task_ids: [], version: 1 })
  assert.equal(dashboardRecords(w, date, date).priorities.length, 0)
  assert.equal(dashboardRecords(base(), date, date).total, 0)
})
test('future routine previews expire at local-date rollover without inventing saved occurrences', () => {
  const w = base(), routine = fromTemplate('morning', date)
  routine.scheduled_days = [0,1,2,3,4,5,6]; w.routineDefinitions = [routine]
  assert.equal(dashboardRecords(w, '2026-11-20', date).previews.length, 1)
  const current = dashboardRecords(w, '2026-11-20', '2026-11-20')
  assert.equal(current.previews.length, 0); assert.equal(current.routines.length, 0)
  assert.equal(current.total, 0); assert.equal(w.routines.length, 0)
  w.routines = [snapshot(routine, '2026-11-20', w.preferences.timezone)]
  assert.equal(dashboardRecords(w, '2026-11-20', '2026-11-20').routines.length, 1)
})

test('dashboard calendar selection follows account timezone across local midnight', () => {
  const w = base(); w.events = [normalizeEvent({ id: randomUUID(), title: 'Late', starts_at: '2026-11-20T07:30:00Z', ends_at: '2026-11-20T07:45:00Z' },w.preferences.timezone)]
  assert.equal(dashboardRecords(w,date,date).events.length,1)
  assert.equal(dashboardRecords(w,'2026-11-20','2026-11-20').events.length,0)
  w.preferences.timezone='Asia/Tokyo';assert.equal(dashboardRecords(w,'2026-11-20','2026-11-20').events.length,1)
})
test('dashboard PostgreSQL settings, priority ownership, versions and isolation', async suite => {
  const db = new PGlite(), alice=randomUUID(), blair=randomUUID(), a=randomUUID(), b=randomUUID()
  const owner = id => db.exec(`set role authenticated;set request.jwt.claim.sub='${id}'`)
  const save = change => db.query('select public.save_dashboard($1::jsonb) as data',[JSON.stringify(change)]).then(result=>result.rows[0].data)
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;insert into auth.users values('${alice}'),('${blair}');`)
    for(const file of (await readdir(new URL('../supabase/migrations/',import.meta.url))).sort()) await db.exec(await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'))
    for(const [id,tid] of [[alice,a],[blair,b]]){await owner(id);await db.query("select public.finish_onboarding('Casey','','','','','America/Los_Angeles','system','','')");await db.query('insert into public.tasks(id,user_id,title)values($1,$2,$3)',[tid,id,'Original task'])}
    await owner(alice)
    await suite.test('defaults and persistence retain original task IDs without creating activities',async()=>{
      let d=await save({kind:'settings',hidden:['overdue'],collapsed:['future'],version:0});assert.equal(d.settings.version,1)
      d=await save({kind:'priorities',date,task_ids:[a],version:0});assert.deepEqual(d.days[0].task_ids,[a]);assert.equal(d.settings.hidden[0],'overdue')
      assert.equal((await db.query('select count(*)::int as n from public.tasks')).rows[0].n,1)
      await assert.rejects(save({kind:'priorities',date,task_ids:[],version:0}),/changed/)
      await assert.rejects(save({kind:'settings',hidden:[],collapsed:[],version:0}),/changed/)
    })
    await suite.test('invalid, duplicate and foreign task IDs roll back',async()=>{
      for(const ids of [[a,a],[a,b],[randomUUID()],[a,a,a,a]]) await assert.rejects(save({kind:'priorities',date,task_ids:ids,version:1}))
      await assert.rejects(db.query('insert into public.dashboard_days(user_id,date,task_ids) values($1,$2,$3)',[alice,'2026-11-20',[b]]),/own account/)
      await assert.rejects(save({kind:'settings',hidden:['unknown'],collapsed:[],version:1}))
      const d=(await db.query('select public.dashboard_records() as data')).rows[0].data;assert.deepEqual(d.days[0].task_ids,[a]);assert.equal(d.settings.version,1)
    })
    await suite.test('second account and anonymous access cannot read or change personal choices',async()=>{
      await owner(blair);let d=(await db.query('select public.dashboard_records() as data')).rows[0].data;assert.equal(d.days.length,0)
      await assert.rejects(save({kind:'priorities',date,task_ids:[a],version:0}))
      await assert.rejects(db.query('insert into public.dashboard_settings(user_id)values($1)',[alice]),/row-level security/)
      await db.query('update public.dashboard_settings set hidden=$1 where user_id=$2',[[],alice]);await owner(alice);d=(await db.query('select public.dashboard_records() as data')).rows[0].data;assert.deepEqual(d.settings.hidden,['overdue'])
      await db.exec("set role anon;set request.jwt.claim.sub=''");await assert.rejects(db.query('select public.dashboard_records()'),/permission denied/);await assert.rejects(db.query('select * from public.dashboard_days'),/permission denied/)
    })
  } finally { await db.close() }
})
