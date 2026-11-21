import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { PGlite } from '@electric-sql/pglite'
const compile = source => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
const url = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
const habitURL = url(compile(await readFile(new URL('../src/lib/habits.ts', import.meta.url), 'utf8')).replace(/(['"])@js-temporal\/polyfill\1/, JSON.stringify(import.meta.resolve('@js-temporal/polyfill'))))
const source = compile(await readFile(new URL('../src/lib/goals.ts', import.meta.url), 'utf8')).replace(/(['"])@js-temporal\/polyfill\1/, JSON.stringify(import.meta.resolve('@js-temporal/polyfill'))).replace(/(['"])\.\/habits\1/, JSON.stringify(habitURL))
const { newGoal, newMilestone, goalSummary, milestoneProgress, applyDemoGoal, goalState } = await import(url(source))
const workspace = { tasks: [], habits: [], habitLogs: [], habitRevisions: [], routines: [] }
const make = (overrides = {}) => ({ ...newGoal('2026-11-02'), title: 'A meaningful outcome', success_criteria: 'Confirm the real result', ...overrides })
test('preparation task and milestone progress never confirms the outcome automatically', () => {
  const m = { ...newMilestone(), title: 'Send applications' }, goal = make({ milestones: [m] })
  const task = { id: randomUUID(), goal_id: goal.id, milestone_id: m.id, title: 'Apply', archived_at: null, completed_at: '2026-11-02T20:00Z', version: 1 }
  const summary = goalSummary(goal, { ...workspace, tasks: [task] }, '2026-11-02')
  assert.equal(summary.percent, 100); assert.equal(goal.completed_at, null); assert.equal(goalState(goal), 'Active')
  assert.equal(milestoneProgress(m, [task]).percent, 100)
  const confirmed = applyDemoGoal([goal], [task], { goal, action: 'complete' }, '2026-11-02', '2026-11-02T20:01:00Z')
  assert.ok(confirmed.goals[0].completed_at)
})
test('direct goal tasks count toward preparation and scheduling does not complete them', () => {
  const milestone = { ...newMilestone(), title: 'Preparation', completed_at: '2026-11-02T20:00Z' }
  const goal = make({ milestones: [milestone] })
  const task = { id: randomUUID(), goal_id: goal.id, milestone_id: null, completed_at: null, archived_at: null, title: 'Follow up' }
  const summary = tasks => goalSummary(goal, { ...workspace, tasks }, '2026-11-02')
  assert.equal(summary([task]).percent, 50)
  const scheduled = { ...task }
  const event = { task_id: task.id, starts_at: '2026-11-02T21:00:00Z', ends_at: '2026-11-02T22:00:00Z' }
  assert.equal(goalSummary(goal, { ...workspace, tasks: [scheduled], events: [event] }, '2026-11-02').percent, 50)
  assert.equal(summary([scheduled]).percent, 50)
  assert.equal(summary([{ ...scheduled, completed_at: '2026-11-02T22:00:00Z' }]).percent, 100)
  assert.equal(summary([scheduled]).percent, 50)
  assert.equal(summary([{ ...task, archived_at: '2026-11-02T22:00:00Z' }]).percent, 100)
  assert.equal(goal.completed_at, null)
  const taskOnly = { ...goal, milestones: [] }
  assert.equal(goalSummary(taskOnly, { ...workspace, tasks: [scheduled] }, '2026-11-02').percent, 0)
  assert.equal(goalSummary(taskOnly, { ...workspace, tasks: [{ ...task, completed_at: '2026-11-02T22:00:00Z' }] }, '2026-11-02').percent, 100)
  // A task already counted inside a milestone must not count a second time.
  assert.equal(summary([{ ...task, milestone_id: milestone.id }]).target, 1)
})

test('numerical goals use actual amount entries and preserve linked tasks on deletion', () => {
  const goal = make({ kind: 'numerical', target_value: 2000, current_value: 900, unit: 'USD' })
  assert.equal(goalSummary(goal, workspace, '2026-11-02').current, 0)
  let result = applyDemoGoal([], [], { action: 'save', goal, data: { starting_value: 500 } }, '2026-11-02', '2026-11-02T20:00:00Z')
  result = applyDemoGoal(result.goals, [], { action: 'log', goal: result.goals[0], data: { id: randomUUID(), value: 1500, notes: 'Deposit' } }, '2026-11-02', '2026-11-02T21:00:00Z')
  assert.equal(goalSummary(result.goals[0], workspace, '2026-11-02').percent, 100)
  assert.equal(result.goals[0].completed_at, null)
  const task = { id: randomUUID(), goal_id: goal.id, milestone_id: randomUUID(), version: 2 }
  const deleted = applyDemoGoal(result.goals, [task], { action: 'delete', goal: result.goals[0] }, '2026-11-02', '2026-11-02T22:00:00Z')
  assert.equal(deleted.tasks.length, 1); assert.equal(deleted.tasks[0].goal_id, null); assert.equal(deleted.tasks[0].milestone_id, null)
  const almost = { ...goal, history: [{ id: randomUUID(), entry_kind: 'amount', value: 1999.9, notes: '', unit: 'USD', logged_at: '2026-11-02T20:00Z' }] }
  assert.equal(goalSummary(almost, workspace, '2026-11-02').percent, 99)
})
test('consistency counts completed local dates once across routine and habit links', () => {
  const habit = { id: randomUUID(), title: 'Exercise', starts_on: '2026-11-01', kind: 'duration', target: 15, frequency: 'custom', scheduled_days: [0,1,2,3,4,5,6], archived_at: null }
  const routineId = randomUUID(), goal = make({ kind: 'consistency', target_value: 4, habit_ids: [habit.id], routine_ids: [routineId] })
  const data = { ...workspace, habits: [habit], habitRevisions: [{ habit_id: habit.id, effective_from: habit.starts_on, definition: habit }],
    habitLogs: ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05'].map(log_date => ({ habit_id: habit.id, log_date, value: 15 })),
    routines: [{ routine_id: routineId, occurrence_date: '2026-11-02', completed_at: '2026-11-02T20:00Z', skipped_at: null },
      { routine_id: routineId, occurrence_date: '2026-11-06', completed_at: '2026-11-06T20:00Z', skipped_at: null }] }
  assert.equal(goalSummary(goal, data, '2026-11-05').current, 4)
  assert.equal(goalSummary(goal, data, '2026-11-05').percent, 100)
  assert.equal(goal.completed_at, null)
  data.habitLogs[3].value = 14
  assert.equal(goalSummary(goal, data, '2026-11-05').current, 3)
  assert.equal(goalSummary(goal, data, '2026-11-09').current, 0)
})

test('goal transactions, links, history and account isolation', async suite => {
  const db = new PGlite(), alice = randomUUID(), blair = randomUUID(), legacy = randomUUID()
  const owner = id => db.exec(`set role authenticated;set request.jwt.claim.sub='${id}'`)
  const records = async () => (await db.query('select public.goal_records() as goals')).rows[0].goals
  const mutate = async (action, goal, data = {}) => (await db.query('select public.mutate_goal($1,$2::jsonb,$3::jsonb) as data', [action, JSON.stringify(goal), JSON.stringify(data)])).rows[0].data
  let goal, numerical, consistency, task, habit, routine, today
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);
      create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      grant usage on schema auth to anon,authenticated;insert into auth.users values('${alice}'),('${blair}');`)
    for (const file of (await readdir(new URL('../supabase/migrations/', import.meta.url))).sort()) {
      if (file.endsWith('goals_milestones.sql')) await db.query("insert into public.goals(id,user_id,title,kind,target_value,current_value,unit)values($1,$2,'Existing savings','numerical',2000,500,'USD')", [legacy, alice])
      await db.exec(await readFile(new URL('../supabase/migrations/' + file, import.meta.url), 'utf8'))
    }
    for (const id of [alice, blair]) { await owner(id); await db.query("select public.finish_onboarding('Casey','','','','','America/Los_Angeles','system','','')") }
    await owner(alice)
    today = (await db.query("select(now()at time zone'America/Los_Angeles')::date::text as date")).rows[0].date
    await suite.test('legacy numerical progress is imported once into real entries', async () => {
      const saved = (await records()).find(g => g.id === legacy)
      assert.equal(saved.history.filter(l => l.entry_kind === 'amount').length, 1)
      assert.equal(Number(saved.current_value), 500)
      await records(); assert.equal((await records()).find(g => g.id === legacy).history.length, 1)
    })
    await suite.test('all types, metadata, reordered milestones and notes persist', async () => {
      const m1 = { ...newMilestone(), title: 'Prepare', target_date: today, position: 1 }, m2 = { ...newMilestone(), title: 'Interview', position: 0 }
      const draft = make({ milestones: [m1, m2], motivation: 'My future', category: 'Career', notes: 'First note', description: 'Outcome description' })
      let data = await mutate('save', draft); goal = data.goals.find(g => g.id === draft.id)
      assert.deepEqual(goal.milestones.map(m => m.title), ['Interview', 'Prepare']); assert.equal(goal.notes, 'First note')
      data = await mutate('save', make({ kind: 'numerical', unit: 'USD', target_value: 2000 })); numerical = data.goals.find(g => g.kind === 'numerical' && g.id !== legacy)
      data = await mutate('save', make({ kind: 'consistency', target_value: 4, unit: 'days per week' })); consistency = data.goals.find(g => g.kind === 'consistency')
      await assert.rejects(mutate('save', { ...consistency, target_value: 8 }), /1 to 7/)
      await assert.rejects(mutate('save', { ...goal, milestones: [{ ...goal.milestones[0], title: '' }] }), /name/)
      assert.equal((await records()).find(g => g.id === goal.id).version, goal.version)
    })
    await suite.test('new and existing tasks link without duplication and task completion updates history only', async () => {
      const taskId = randomUUID(), milestone = goal.milestones[0]
      let data = await mutate('new_task', goal, { task: { id: taskId, title: 'Prepare interview', priority: 'High', due_date: today, steps: [], version: 0 }, milestone_id: milestone.id })
      goal = data.goals.find(g => g.id === goal.id); task = data.tasks.find(t => t.id === taskId)
      assert.equal(task.goal_id, goal.id); assert.equal(task.milestone_id, milestone.id)
      data = (await db.query("select public.mutate_task_with_goals('complete',$1::jsonb,null,true)as data", [JSON.stringify(task)])).rows[0].data
      goal = data.goals.find(g => g.id === goal.id); task = data.tasks.find(t => t.id === task.id)
      assert.equal(goal.completed_at, null)
      assert.ok(goal.history.some(l => l.notes === 'Task completed: Prepare interview'))
      assert.equal(milestoneProgress(goal.milestones[0], data.tasks).percent, 100)
      const existingId = randomUUID()
      const tasks = (await db.query("select public.mutate_task('save',$1::jsonb)as tasks", [JSON.stringify({ id: existingId, title: 'Existing task', steps: [] })])).rows[0].tasks
      const existing = tasks.find(t => t.id === existingId)
      data = await mutate('link_task', goal, { task_id: existing.id, task_version: existing.version, milestone_id: goal.milestones[1].id })
      goal = data.goals.find(g => g.id === goal.id)
      assert.equal(data.tasks.filter(t => t.id === existing.id).length, 1)
      await assert.rejects(mutate('link_task', goal, { task_id: existing.id, task_version: existing.version }), /task changed/)
      const version = goal.version
      await assert.rejects(mutate('link_task', goal, { task_id: existing.id, task_version: data.tasks.find(t => t.id === existing.id).version, milestone_id: randomUUID() }), /foreign key/)
      assert.equal((await records()).find(g => g.id === goal.id).version, version)
    })
    await suite.test('numeric entries are idempotent, removable, and do not auto-achieve', async () => {
      const entry = { id: randomUUID(), value: 2000, notes: 'Saved amount' }, stale = numerical
      let data = await mutate('log', numerical, entry); numerical = data.goals.find(g => g.id === numerical.id)
      assert.equal(Number(numerical.current_value), 2000); assert.equal(numerical.completed_at, null)
      data = await mutate('log', stale, entry)
      assert.equal(data.goals.find(g => g.id === numerical.id).history.filter(l => l.entry_kind === 'amount').length, 1)
      await assert.rejects(mutate('log', numerical, { ...entry, value: 3000 }), /ID is already/)
      await assert.rejects(mutate('log', numerical, { id: randomUUID(), value: -1 }), /positive/)
      await assert.rejects(mutate('save', { ...numerical, unit: 'km' }), /separate goal/)
      data = await mutate('remove_log', numerical, { id: entry.id }); numerical = data.goals.find(g => g.id === numerical.id)
      assert.equal(Number(numerical.current_value), 0)
    })
    await suite.test('habit and routine relationships are unique and milestone removal preserves tasks', async () => {
      habit = (await db.query("insert into public.habits(title)values('Workout')returning id")).rows[0]
      routine = (await db.query("insert into public.routines(title)values('Warmup')returning id")).rows[0]
      let data = await mutate('save', { ...consistency, habit_ids: [habit.id, habit.id], routine_ids: [routine.id] }); consistency = data.goals.find(g => g.id === consistency.id)
      assert.deepEqual(consistency.habit_ids, [habit.id]); assert.deepEqual(consistency.routine_ids, [routine.id])
      const before = task.id
      data = await mutate('save', { ...goal, milestones: [] }); goal = data.goals.find(g => g.id === goal.id); task = data.tasks.find(t => t.id === before)
      assert.equal(task.milestone_id, null); assert.equal(task.goal_id, goal.id)
    })
    await suite.test('pause, explicit completion, reopen, archive and restore preserve linked work', async () => {
      for (const [action, field, expected] of [['pause','paused_at',true],['resume','paused_at',false],['complete','completed_at',true],['reopen','completed_at',false],['archive','archived_at',true],['restore','archived_at',false]]) {
        const data = await mutate(action, goal); goal = data.goals.find(g => g.id === goal.id)
        assert.equal(Boolean(goal[field]), expected); assert.ok(data.tasks.some(t => t.id === task.id))
      }
      await assert.rejects(mutate('pause', { ...goal, version: goal.version - 1 }), /changed in another window/)
    })
    await suite.test('foreign owners cannot read, edit, complete, log or link goals', async () => {
      await owner(blair); assert.deepEqual(await records(), [])
      for (const action of ['save','delete','complete','log']) await assert.rejects(mutate(action, goal), /unavailable/)
      const foreignMilestone = { ...newMilestone(), title: 'Private milestone' }
      const own = (await mutate('save', make({ milestones: [foreignMilestone] }))).goals[0]
      await assert.rejects(mutate('link_task', own, { task_id: task.id, task_version: task.version }), /unavailable/)
      await assert.rejects(mutate('save', { ...own, habit_ids: [habit.id] }), /foreign key/)
      await assert.rejects(mutate('save', { ...own, routine_ids: [routine.id] }), /foreign key/)
      await assert.rejects(mutate('save', { ...own, milestones: consistency.milestones.length ? consistency.milestones : [{ ...newMilestone(), id: randomUUID(), title: '' }] }), /name/)
      await db.exec('set role anon'); await assert.rejects(records(), /permission denied/); await owner(alice)
      await assert.rejects(mutate('save', { ...consistency, milestones: [foreignMilestone] }), /row-level security|unavailable/)
    })
    await suite.test('deleting a goal removes only its goal records and unlinks saved tasks', async () => {
      await db.query("insert into public.calendar_events(title,starts_at,ends_at,task_id)values('Goal block',now(),now()+interval'1 hour',$1)", [task.id])
      const data = await mutate('delete', goal), kept = data.tasks.find(t => t.id === task.id)
      assert.ok(!data.goals.some(g => g.id === goal.id)); assert.equal(kept.goal_id, null); assert.equal(kept.milestone_id, null)
      assert.equal((await db.query("select task_id from public.calendar_events where title='Goal block'")).rows[0].task_id, task.id)
      assert.ok(data.goals.some(g => g.id === consistency.id))
    })
    await suite.test('legacy onboarding and direct inserts use the account-local creation date', async () => {
      for (const zone of ['Pacific/Kiritimati', 'Pacific/Honolulu']) {
        await db.query('update public.user_settings set timezone=$1 where user_id=auth.uid()', [zone])
        const expected = (await db.query('select(now()at time zone $1)::date::text as date', [zone])).rows[0].date
        const raw = (await db.query("insert into public.goals(title)values('Local date')returning starts_on::text as date")).rows[0]
        assert.equal(raw.date, expected)
      }
      await db.query('update public.profiles set onboarded_at=null where user_id=auth.uid()')
      await db.query("select public.finish_onboarding('Casey','','','','','Pacific/Honolulu','system','Onboarding goal','')")
      const saved = (await db.query("select starts_on::text as date from public.goals where title='Onboarding goal'")).rows[0]
      const expected = (await db.query("select(now()at time zone'Pacific/Honolulu')::date::text as date")).rows[0]
      assert.equal(saved.date, expected.date)
      await db.query("update public.user_settings set timezone='America/Los_Angeles' where user_id=auth.uid()")
    })
  } finally { await db.close() }
})
