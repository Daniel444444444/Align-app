import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { PGlite } from '@electric-sql/pglite'

const source = await readFile(new URL('../src/lib/habits.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
const habits = await import('data:text/javascript;base64,' + Buffer.from(compiled.replace(/(['"])@js-temporal\/polyfill\1/, JSON.stringify(import.meta.resolve('@js-temporal/polyfill')))).toString('base64'))
const { newHabit, habitDay, habitStats, weekProgress, applyDemoHabit, syncDemoHabit, syncDemoRoutineHabits, reconcileDemoHabits } = habits
const make = (overrides = {}) => ({ ...newHabit('2026-11-02'), title: 'A habit', ...overrides })
const revision = habit => [{ habit_id: habit.id, effective_from: habit.starts_on, definition: habit }]
const logs = (habit, dates, value = habit.target) => dates.map(log_date => ({ habit_id: habit.id, log_date, value, version: 1 }))

test('four weekly check-in days succeed without requiring every day', () => {
  const habit = make({ frequency: 'weekly', sessions_per_week: 4, scheduled_days: [1, 2, 3, 4, 5, 6] })
  const data = logs(habit, ['2026-11-02', '2026-11-03', '2026-11-05', '2026-11-06'])
  const week = weekProgress(habit, '2026-11-08', data, revision(habit), '2026-11-08')
  assert.equal(week.complete, true); assert.equal(week.target, 4); assert.equal(week.done, 4)
  const stats = habitStats(habit, data, revision(habit), '2026-11-08')
  assert.equal(stats.weekly.percent, 100); assert.equal(stats.monthly.percent, 100); assert.equal(stats.current, 1)
  assert.equal(habitStats(habit, data, revision(habit), '2026-11-10').current, 1)
  assert.equal(habitStats(habit, data, revision(habit), '2026-11-16').current, 0)
  assert.equal(habitStats(habit, data, revision(habit), '2026-11-16').best, 1)
})
test('custom rest days and the open current day do not break streaks', () => {
  const habit = make({ frequency: 'custom', scheduled_days: [1, 3, 5] })
  const data = logs(habit, ['2026-11-02', '2026-11-04', '2026-11-06'])
  assert.equal(habitStats(habit, data, revision(habit), '2026-11-08').current, 3)
  assert.equal(habitStats(habit, data, revision(habit), '2026-11-09').current, 3)
  assert.equal(habitStats(habit, data, revision(habit), '2026-11-10').current, 0)
  assert.equal(habitStats(habit, data, revision(habit), '2026-11-10').best, 3)
  assert.equal(habitDay(habit, '2026-11-03', data, revision(habit)).scheduled, false)
  assert.equal(habitStats(habit, data, revision(habit), '2026-11-08').weekly.percent, 100)
})
test('actual numerical and duration logs drive targets, history and month statistics', () => {
  for (const [kind, target] of [['number', 8], ['duration', 15]]) {
    const habit = make({ kind, target })
    const data = [...logs(habit, ['2026-11-02']), ...logs(habit, ['2026-11-03'], target - 1)]
    assert.equal(habitDay(habit, '2026-11-02', data, revision(habit)).complete, true)
    assert.equal(habitDay(habit, '2026-11-03', data, revision(habit)).complete, false)
    assert.equal(habitStats(habit, data, revision(habit), '2026-11-03').monthly.percent, 50)
  }
  const empty = make()
  assert.equal(habitStats(empty, [], revision(empty), '2026-11-01').monthly.hasData, false)
  const partial = make({ starts_on: '2026-11-07', frequency: 'weekly', sessions_per_week: 4 })
  assert.equal(weekProgress(partial, '2026-11-07', [], revision(partial), '2026-11-07').target, 2)
  const dst = make({ starts_on: '2027-03-12', frequency: 'custom', scheduled_days: [1, 5] })
  assert.equal(habitStats(dst, logs(dst, ['2027-03-12', '2027-03-15']), revision(dst), '2027-03-15').current, 2)
})
test('future rule revisions preserve previous targets and replace pending edits', () => {
  let habit = make({ kind: 'number', target: 8, version: 1 })
  let data = { habits: [habit], logs: logs(habit, ['2026-11-02'], 8), revisions: revision(habit) }
  data = applyDemoHabit(data, { action: 'save', habit: { ...habit, target: 10 } }, '2026-11-02')
  habit = data.habits[0]
  assert.equal(habitDay(habit, '2026-11-02', data.logs, data.revisions).rule.target, 8)
  assert.equal(habitDay(habit, '2026-11-03', data.logs, data.revisions).rule.target, 10)
  data = applyDemoHabit(data, { action: 'save', habit: { ...habit, frequency: 'weekly', sessions_per_week: 4 } }, '2026-11-02')
  assert.equal(data.revisions.filter(r => r.effective_from > '2026-11-02').length, 1)
  assert.equal(data.revisions.at(-1).effective_from, '2026-11-09')
})
test('habit units follow their type without changing historical rule units', () => {
  const water = make({ kind: 'number', unit: 'glasses', target: 8, version: 1 })
  const original = { habits: [water], logs: [], revisions: revision(water) }
  const changed = applyDemoHabit(original, { action: 'save', habit: { ...water, kind: 'duration', target: 15 } }, '2026-11-02')
  assert.equal(changed.habits[0].unit, 'minutes')
  assert.equal(habitDay(changed.habits[0], '2026-11-02', [], changed.revisions).rule.unit, 'glasses')
  assert.equal(habitDay(changed.habits[0], '2026-11-03', [], changed.revisions).rule.unit, 'minutes')
  assert.equal(habits.normalizeHabit({ ...water, kind: 'boolean' }, water.starts_on).unit, null)
  assert.equal(habits.normalizeHabit({ ...water, kind: 'duration' }, water.starts_on).unit, 'minutes')
})
test('demo routine links share one amount log and reconcile fresh checklists', () => {
  const habit = make({ target: 8, kind: 'number' })
  const step = { id: randomUUID(), title: 'Water', instructions: '', estimated_minutes: null, scheduled_days: [0, 1, 2, 3, 4, 5, 6], habit_id: habit.id, position: 0, completed_at: null }
  const occurrence = { id: randomUUID(), routine_id: randomUUID(), occurrence_date: '2026-11-02', steps: [step], skipped_at: null, completed_at: null, started_at: null, version: 1, doneSteps: 0, totalSteps: 1 }
  const routines = { definitions: [], occurrences: [occurrence, { ...occurrence, id: randomUUID() }] }
  let data = { habits: [habit], logs: [], revisions: revision(habit) }
  data = syncDemoRoutineHabits(data, routines, { occurrence, action: 'step', stepId: step.id, completed: true }, '2026-11-02', '2026-11-02T20:00:00Z')
  assert.equal(data.logs.length, 1); assert.equal(data.logs[0].value, 8)
  assert.ok(data.routineData.occurrences.every(o => o.doneSteps === 1))
  data = syncDemoHabit(data, data.routineData, { habit, date: '2026-11-02', value: 7, version: data.logs[0].version }, '2026-11-02', '2026-11-02T20:01:00Z')
  assert.ok(data.routineData.occurrences.every(o => o.doneSteps === 0))
  data = syncDemoHabit(data, data.routineData, { habit, date: '2026-11-02', value: 8, version: data.logs[0].version }, '2026-11-02', '2026-11-02T20:02:00Z')
  assert.equal(reconcileDemoHabits(data, [occurrence])[0].doneSteps, 1)
  assert.equal(data.logs.length, 1)
})

test('habit database transactions, routine links and isolation', async suite => {
  const db = new PGlite(), alice = randomUUID(), blair = randomUUID(), legacyId = randomUUID()
  const owner = id => db.exec(`set role authenticated;set request.jwt.claim.sub='${id}'`)
  const records = async () => (await db.query('select public.habit_records() as data')).rows[0].data
  const mutate = async (action, habit) => (await db.query('select public.mutate_habit($1,$2::jsonb) as data', [action, JSON.stringify(habit)])).rows[0].data
  const check = async (habit, date, value, version = 0) => (await db.query('select public.check_habit($1,$2,$3,$4) as data', [habit.id, date, value, version])).rows[0].data
  const routineRecords = async () => (await db.query('select public.routine_records() as data')).rows[0].data
  const complete = async (o, action, step = null, done = null) => (await db.query('select public.mutate_routine_occurrence($1,$2,$3,$4,$5) as data', [o.id, action, o.version, step, done])).rows[0].data
  let today, tomorrow, data, number, boolean, duration, routineId, first, second
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      grant usage on schema auth to anon,authenticated;insert into auth.users values('${alice}'),('${blair}');`)
    for (const file of (await readdir(new URL('../supabase/migrations/', import.meta.url))).sort()) {
      if (file.endsWith('habit_tracking.sql')) {
        await db.query("insert into public.habits(id,user_id,title,kind,target) values($1,$2,'Existing habit','number',8)", [legacyId, alice])
        await db.query('insert into public.habit_logs(user_id,habit_id,log_date,value) values($1,$2,current_date-7,8)', [alice, legacyId])
      }
      await db.exec(await readFile(new URL('../supabase/migrations/' + file, import.meta.url), 'utf8'))
    }
    for (const id of [alice, blair]) { await owner(id); await db.query("select public.finish_onboarding('Casey','','','','','America/Los_Angeles','system','','')") }
    await owner(alice)
    const dates = (await db.query("select (now() at time zone 'America/Los_Angeles')::date::text as today,((now() at time zone 'America/Los_Angeles')::date+1)::text as tomorrow")).rows[0]
    today = dates.today; tomorrow = dates.tomorrow
    await suite.test('legacy records migrate and every habit type persists', async () => {
      data = await records(); assert.equal(data.habits[0].id, legacyId); assert.equal(Number(data.logs[0].value), 8)
      for (const kind of ['boolean', 'number', 'duration']) {
        const draft = make({ starts_on: today, title: kind, kind, target: kind === 'boolean' ? 1 : kind === 'number' ? 8 : 15, category: 'Personal' })
        data = await mutate('save', draft)
        const saved = data.habits.find(h => h.id === draft.id)
        if (kind === 'boolean') boolean = saved
        if (kind === 'number') number = saved
        if (kind === 'duration') duration = saved
      }
      assert.equal(data.habits.length, 4)
      await check(boolean, today, 1); await check(duration, today, 15)
      await assert.rejects(check(boolean, today, 2, 1), /valid/)
      await assert.rejects(check(number, tomorrow, 8), /before today/)
      await assert.rejects(check(number, today, -1), /valid/)
    })
    await suite.test('edits preserve earlier rules and invalid transactions roll back', async () => {
      data = await mutate('save', { ...number, target: 10 })
      number = data.habits.find(h => h.id === number.id)
      const old = (await db.query('select public.habit_rule($1,$2) as rule', [number.id, today])).rows[0].rule
      assert.equal(Number(old.target), 8)
      assert.equal(Number((await db.query('select public.habit_rule($1,$2) as rule', [number.id, tomorrow])).rows[0].rule.target), 10)
      const before = await records()
      await assert.rejects(mutate('save', { ...number, target: 0 }), /positive/)
      await assert.rejects(mutate('save', { ...number, frequency: 'weekly', sessions_per_week: 4, scheduled_days: [1, 2] }), /fit/)
      assert.deepEqual(await records(), before)
      await assert.rejects(mutate('save', { ...number, version: 1 }), /changed/)
    })
    await suite.test('multiple linked steps and routines share exactly one canonical habit log', async () => {
      const steps = [0, 1].map(position => ({ id: randomUUID(), title: 'Linked step ' + position, instructions: '', position, habit_id: number.id, scheduled_days: [0, 1, 2, 3, 4, 5, 6], estimated_minutes: 1 }))
      for (let i = 0; i < 2; i++) {
        const draft = { id: randomUUID(), title: 'Linked routine ' + i, version: 0, schedule_type: 'daily', scheduled_days: [0, 1, 2, 3, 4, 5, 6], steps: steps.map(s => ({ ...s, id: randomUUID() })) }
        const result = (await db.query("select public.mutate_routine('save',$1::jsonb) as data", [JSON.stringify(draft)])).rows[0].data
        if (!i) { routineId = draft.id; first = result.occurrences.find(o => o.routine_id === draft.id) }
      }
      let result = await complete(first, 'complete')
      first = result.occurrences.find(o => o.id === first.id); second = result.occurrences.find(o => o.id !== first.id)
      assert.ok(result.occurrences.every(o => o.steps.every(s => s.completed_at)))
      assert.equal(result.habit_data.logs.filter(l => l.habit_id === number.id && l.log_date === today).length, 1)
      assert.equal(Number(result.habit_data.logs.find(l => l.habit_id === number.id).value), 8)
      result = await complete(second, 'complete')
      second = result.occurrences.find(o => o.id === second.id)
      assert.equal(result.habit_data.logs.filter(l => l.habit_id === number.id && l.log_date === today).length, 1)
      result = await complete(second, 'step', second.steps[0].id, false)
      assert.ok(result.occurrences.every(o => o.steps.every(s => !s.completed_at)))
      assert.equal(Number(result.habit_data.logs.find(l => l.habit_id === number.id).value), 0)
      const log = result.habit_data.logs.find(l => l.habit_id === number.id)
      data = await check(number, today, 7, log.version)
      assert.ok(data.routine_data.occurrences.every(o => o.steps.every(s => !s.completed_at)))
      const current = data.logs.find(l => l.habit_id === number.id)
      data = await check(number, today, 8, current.version)
      assert.ok(data.routine_data.occurrences.every(o => o.completed_at))
      await assert.rejects(check(number, today, 0, current.version), /changed/)
      assert.equal((await records()).logs.filter(l => l.habit_id === number.id && l.log_date === today).length, 1)
    })
    await suite.test('a habit completed before routine creation completes fresh linked checklists', async () => {
      const draft = { id: randomUUID(), title: 'New linked routine', version: 0, schedule_type: 'daily', scheduled_days: [0, 1, 2, 3, 4, 5, 6], steps: [{ id: randomUUID(), title: 'Already done', position: 0, habit_id: boolean.id, scheduled_days: [0, 1, 2, 3, 4, 5, 6] }] }
      const result = (await db.query("select public.mutate_routine('save',$1::jsonb) as data", [JSON.stringify(draft)])).rows[0].data
      assert.ok(result.occurrences.find(o => o.routine_id === draft.id).completed_at)
    })
    await suite.test('archive and restore preserve logs and rules; deletion retains routine snapshots', async () => {
      const goal = (await db.query("insert into public.goals(title) values('Future goal') returning id")).rows[0]
      await db.query('insert into public.goal_habits(goal_id,habit_id) values($1,$2)', [goal.id, number.id])
      data = await mutate('archive', number); number = data.habits.find(h => h.id === number.id)
      assert.ok(number.archived_at)
      await assert.rejects(check(number, today, 8), /not active/)
      data = await mutate('restore', number); number = data.habits.find(h => h.id === number.id)
      assert.equal(number.archived_at, null)
      assert.ok(data.logs.some(l => l.habit_id === number.id))
      assert.equal((await db.query('select count(*)::int as n from public.goal_habits where goal_id=$1', [goal.id])).rows[0].n, 1)
      data = await mutate('delete', number)
      assert.ok(!data.logs.some(l => l.habit_id === number.id))
      const routines = await routineRecords()
      assert.ok(routines.occurrences.find(o => o.routine_id === routineId).completed_at)
      assert.ok(routines.definitions.find(r => r.id === routineId).steps.every(s => s.habit_id === null))
    })
    await suite.test('account boundaries apply to records, rules, logs and routine links', async () => {
      await owner(blair)
      assert.deepEqual((await records()).habits, [])
      await assert.rejects(check(boolean, today, 1), /unavailable/)
      await assert.rejects(mutate('save', boolean), /unavailable/)
      assert.equal((await db.query('select public.habit_rule($1,$2) as rule', [boolean.id, today])).rows[0].rule, null)
      const malicious = { id: randomUUID(), title: 'Foreign link', version: 0, schedule_type: 'daily', scheduled_days: [0, 1, 2, 3, 4, 5, 6], steps: [{ id: randomUUID(), title: 'Step', position: 0, habit_id: boolean.id, scheduled_days: [0, 1, 2, 3, 4, 5, 6] }] }
      await assert.rejects(db.query("select public.mutate_routine('save',$1::jsonb)", [JSON.stringify(malicious)]), /foreign key/)
      await assert.rejects(db.query('insert into public.habit_revisions(user_id,habit_id,effective_from,definition) values($1,$2,$3,$4::jsonb)', [alice, boolean.id, today, '{}']), /row-level security/)
      await db.exec('set role anon'); await assert.rejects(records(), /permission denied/)
    })
    await suite.test('timezone changes keep saved log dates and enforce local future-date limits', async () => {
      await owner(alice)
      const before = (await records()).logs.find(l => l.habit_id === boolean.id && l.log_date === today)
      for (const zone of ['Pacific/Kiritimati', 'Pacific/Honolulu', 'America/Los_Angeles']) {
        await db.query('update public.user_settings set timezone=$1 where user_id=auth.uid()', [zone])
        const dates = (await db.query('select (now() at time zone $1)::date::text as date,((now() at time zone $1)::date+1)::text as future', [zone])).rows[0]
        await assert.rejects(check(boolean, dates.future, 1), /before today/)
        assert.equal((await records()).logs.find(l => l.habit_id === boolean.id && l.log_date === today).log_date, before.log_date)
      }
    })
    await suite.test('archiving and restoring cannot enable a date before the habit starts', async () => {
      const draft = make({ title: 'Later local date', starts_on: today })
      data = await mutate('save', draft)
      let future = data.habits.find(h => h.id === draft.id)
      await db.query('update public.habits set starts_on=$1 where id=$2', [tomorrow, future.id])
      await db.query('update public.habit_revisions set effective_from=$1 where habit_id=$2', [tomorrow, future.id])
      data = await mutate('archive', future); future = data.habits.find(h => h.id === future.id)
      data = await mutate('restore', future); future = data.habits.find(h => h.id === future.id)
      assert.equal((await db.query('select public.habit_rule($1,$2) as rule', [future.id, today])).rows[0].rule, null)
      await assert.rejects(check(future, today, 1), /not active/)
    })
  } finally { await db.close() }
})
