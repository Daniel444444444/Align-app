import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { PGlite } from '@electric-sql/pglite'
import { Temporal } from '@js-temporal/polyfill'

const source = await readFile(new URL('../src/lib/routines.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
const routines = await import('data:text/javascript;base64,' + Buffer.from(compiled.replace(/(['"])@js-temporal\/polyfill\1/, JSON.stringify(import.meta.resolve('@js-temporal/polyfill')))).toString('base64'))
const { fromTemplate, snapshot, ensureDemoDay, applyDemoRoutine, applyDemoCompletion, stepsOnDate, copyRoutine } = routines

test('templates and dated demo checklists preserve weekday steps and independent completion', () => {
  const definition = fromTemplate('hair', '2026-11-15')
  assert.deepEqual(stepsOnDate(definition, '2026-11-15').map(s => s.title), ['Wash and condition', 'Detangle and style', 'Protect hair overnight'])
  assert.deepEqual(stepsOnDate(definition, '2026-11-16').map(s => s.title), ['Refresh curls', 'Protect hair overnight'])
  const original = structuredClone(definition)
  let data = ensureDemoDay({ definitions: [definition], occurrences: [] }, '2026-11-15', 'America/Los_Angeles')
  data = ensureDemoDay(data, '2026-11-16', 'America/Los_Angeles')
  data = ensureDemoDay(data, '2026-11-16', 'America/Los_Angeles')
  assert.equal(data.occurrences.length, 2)
  data = applyDemoCompletion(data, { occurrence: data.occurrences[0], action: 'complete' }, '2026-11-15T20:00:00Z')
  assert.equal(data.occurrences[1].doneSteps, 0)
  assert.deepEqual(definition, original)
  const savedSunday = structuredClone(data.occurrences[0])
  const changed = { ...definition, title: 'Edited hair care', steps: definition.steps.map(s => ({ ...s, title: 'Updated ' + s.title })) }
  data = applyDemoRoutine(data, { action: 'save', routine: changed }, '2026-11-16', 'America/Los_Angeles')
  assert.deepEqual(data.occurrences[0], savedSunday)
  assert.equal(data.occurrences[1].title, 'Edited hair care')
  const duplicate = copyRoutine(definition, '2026-11-18')
  assert.notEqual(duplicate.id, definition.id)
  assert.ok(duplicate.steps.every((s, i) => s.id !== definition.steps[i].id))
  const longCopy = copyRoutine({ ...definition, title: 'A'.repeat(160) }, '2026-11-18')
  assert.equal(longCopy.title.length, 160)
  assert.ok(longCopy.title.endsWith(' (copy)'))
})

test('routine dates are local calendar dates across midnight and daylight saving', () => {
  const instant = Temporal.Instant.from('2026-11-18T07:30:00Z')
  const west = instant.toZonedDateTimeISO('America/Los_Angeles').toPlainDate().toString()
  const east = instant.toZonedDateTimeISO('Asia/Tokyo').toPlainDate().toString()
  assert.equal(west, '2026-11-17'); assert.equal(east, '2026-11-18')
  const definition = fromTemplate('morning', '2026-01-01')
  for (const date of ['2026-11-01', '2027-03-14']) {
    const occurrence = snapshot(definition, date, 'America/Los_Angeles')
    assert.equal(occurrence.occurrence_date, date)
    assert.equal(occurrence.steps.length, 3)
  }
})

test('routine database snapshots, transactions, history and owner isolation', async suite => {
  const db = new PGlite()
  const alice = randomUUID(), blair = randomUUID()
  const owner = id => db.exec(`set role authenticated;set request.jwt.claim.sub='${id}'`)
  const records = async () => (await db.query('select public.routine_records() as data')).rows[0].data
  const mutate = async (action, routine) => (await db.query('select public.mutate_routine($1,$2::jsonb) as data', [action, JSON.stringify(routine)])).rows[0].data
  const complete = async (occurrence, action, step = null, checked = null) => (await db.query('select public.mutate_routine_occurrence($1,$2,$3,$4,$5) as data',
    [occurrence.id, action, occurrence.version, step, checked])).rows[0].data
  let today, definition, data, occurrence
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      grant usage on schema auth to anon,authenticated;insert into auth.users values('${alice}'),('${blair}');`)
    for (const file of (await readdir(new URL('../supabase/migrations/', import.meta.url))).sort()) await db.exec(await readFile(new URL('../supabase/migrations/' + file, import.meta.url), 'utf8'))
    for (const id of [alice, blair]) {
      await owner(id)
      await db.query("select public.finish_onboarding('Casey','','','','','America/Los_Angeles','system','','')")
    }
    await owner(alice)
    today = (await db.query("select (now() at time zone 'America/Los_Angeles')::date::text as today")).rows[0].today
    await suite.test('create and repeat reads make one occurrence with the correct ordered weekday steps', async () => {
      definition = fromTemplate('hair', today)
      data = await mutate('save', definition)
      definition = data.definitions[0]; occurrence = data.occurrences[0]
      assert.equal(occurrence.occurrence_date, today)
      assert.deepEqual(occurrence.steps.map(s => s.title), stepsOnDate(definition, today).map(s => s.title))
      assert.equal((await records()).occurrences.length, 1)
      assert.equal((await records()).occurrences.length, 1)
      assert.equal((await db.query('select count(*)::int as n from public.routine_templates')).rows[0].n, 0)
    })
    await suite.test('unstarted edits and reordering update today atomically; invalid edits roll back', async () => {
      const steps = [...definition.steps].reverse().map((s, position) => ({ ...s, position }))
      data = await mutate('save', { ...definition, title: 'Updated hair', steps, preferred_time: '08:30', reminder_minutes: [0, 15] })
      definition = data.definitions[0]; occurrence = data.occurrences[0]
      assert.equal(occurrence.title, 'Updated hair')
      assert.equal(definition.preferred_time, '08:30:00')
      assert.deepEqual(definition.reminder_minutes, [0, 15])
      assert.deepEqual(occurrence.steps.map(s => s.title), stepsOnDate(definition, today).map(s => s.title))
      const before = structuredClone(data)
      await assert.rejects(mutate('save', { ...definition, title: 'Invalid', steps: [{ ...steps[0], title: '' }] }), /name/)
      assert.deepEqual(await records(), before)
      await assert.rejects(mutate('save', { ...definition, steps: steps.map(s => ({ ...s, scheduled_days: [] })) }), /day/)
    })
    await suite.test('completion, stale writes, skip and resume use one dated checklist', async () => {
      const stale = occurrence
      data = await complete(occurrence, 'step', occurrence.steps[0].id, true)
      occurrence = data.occurrences[0]
      assert.ok(occurrence.steps[0].completed_at)
      assert.equal(occurrence.completed_at, null)
      await assert.rejects(complete(stale, 'complete'), /changed/)
      data = await complete(occurrence, 'skip'); occurrence = data.occurrences[0]
      assert.ok(occurrence.skipped_at); assert.equal(occurrence.completed_at, null)
      data = await complete(occurrence, 'reopen'); occurrence = data.occurrences[0]
      assert.equal(occurrence.skipped_at, null); assert.ok(occurrence.steps[0].completed_at)
      data = await complete(occurrence, 'complete'); occurrence = data.occurrences[0]
      assert.ok(occurrence.completed_at)
      data = await complete(occurrence, 'complete'); occurrence = data.occurrences[0]
      assert.equal((await db.query('select count(*)::int as n from public.routine_step_logs where occurrence_id=$1', [occurrence.id])).rows[0].n, occurrence.steps.length)
    })
    await suite.test('undoing every step does not make a started snapshot replaceable', async () => {
      for (const step of occurrence.steps) {
        data = await complete(occurrence, 'step', step.id, false)
        occurrence = data.occurrences[0]
      }
      assert.equal(occurrence.completed_at, null)
      assert.ok(occurrence.started_at)
      const before = structuredClone(occurrence)
      data = await mutate('save', { ...definition, description: 'A new definition after undo' })
      definition = data.definitions[0]
      assert.deepEqual(data.occurrences[0], before)
      data = await complete(occurrence, 'complete'); occurrence = data.occurrences[0]
    })
    await suite.test('editing and removing definition steps preserve started and historical snapshots', async () => {
      const started = structuredClone(occurrence)
      const yesterday = Temporal.PlainDate.from(today).subtract({ days: 1 }).toString()
      const historic = (await db.query(`insert into public.routine_occurrences(routine_id,occurrence_date,definition,timezone,completed_at)
        values($1,$2,$3::jsonb,'America/Los_Angeles',now()) returning id`, [definition.id, yesterday, JSON.stringify(occurrence.definition)])).rows[0]
      const before = (await records()).occurrences.find(o => o.id === historic.id)
      const step = { ...definition.steps[0], scheduled_days: [0, 1, 2, 3, 4, 5, 6], title: 'New future step', position: 0 }
      data = await mutate('save', { ...definition, title: 'Future version', steps: [step] })
      definition = data.definitions[0]
      assert.deepEqual(data.occurrences.find(o => o.id === started.id), started)
      assert.deepEqual(data.occurrences.find(o => o.id === historic.id), before)
      const tomorrow = Temporal.PlainDate.from(today).add({ days: 1 }).toString()
      assert.equal(snapshot(definition, tomorrow, 'America/Los_Angeles').steps[0].title, 'New future step')
      assert.ok(started.steps.every(s => s.title !== 'New future step'))
      const future = (await db.query(`insert into public.routine_occurrences(routine_id,occurrence_date,definition) values($1,$2,$3::jsonb) returning *`,
        [definition.id, tomorrow, JSON.stringify(definition)])).rows[0]
      await assert.rejects(complete(future, 'complete'), /Future/)
    })
    await suite.test('archive retains history, duplicate has no shared completion, and deletion removes only its own data', async () => {
      data = await mutate('archive', definition); definition = data.definitions[0]
      assert.ok(definition.archived_at); assert.ok(data.occurrences.some(o => o.id === occurrence.id))
      data = await mutate('restore', definition); definition = data.definitions[0]
      assert.equal(definition.archived_at, null)
      const duplicate = copyRoutine(definition, today)
      data = await mutate('save', duplicate)
      const copy = data.definitions.find(r => r.id === duplicate.id)
      assert.ok(data.occurrences.find(o => o.routine_id === copy.id).steps.every(s => s.completed_at === null))
      data = await mutate('delete', copy)
      assert.ok(data.occurrences.some(o => o.id === occurrence.id))
      assert.ok(!data.occurrences.some(o => o.routine_id === copy.id))
    })
    await suite.test('timezone changes generate the correct local date without duplicates', async () => {
      for (const zone of ['Pacific/Kiritimati', 'Pacific/Honolulu', 'America/Los_Angeles']) {
        await db.query('update public.user_settings set timezone=$1 where user_id=auth.uid()', [zone])
        const date = (await db.query('select (now() at time zone $1)::date::text as date', [zone])).rows[0].date
        data = await records()
        assert.equal(data.occurrences.filter(o => o.routine_id === definition.id && o.occurrence_date === date).length, 1)
      }
    })
    await suite.test('old onboarding signature remains compatible with snapshot reads', async () => {
      await db.query("update public.profiles set onboarded_at=null where user_id=auth.uid()")
      await db.query("select public.finish_onboarding('Casey','','','','','America/Los_Angeles','system','','Onboarding routine')")
      data = await records()
      const onboarded = data.definitions.find(r => r.title === 'Onboarding routine')
      assert.equal(data.occurrences.find(o => o.routine_id === onboarded.id).title, 'Onboarding routine')
    })
    await suite.test('anonymous and foreign owners cannot read, mutate or link routines and occurrences', async () => {
      await owner(blair)
      assert.deepEqual((await records()).definitions, [])
      assert.equal((await db.query('select count(*)::int as n from public.routine_step_logs')).rows[0].n, 0)
      await assert.rejects(mutate('save', definition), /unavailable/)
      await assert.rejects(mutate('delete', definition), /unavailable/)
      await assert.rejects(complete(occurrence, 'complete'), /unavailable/)
      const malicious = copyRoutine(definition, today)
      malicious.steps[0].id = definition.steps[0].id
      await assert.rejects(mutate('save', malicious), /row-level security|unavailable/)
      const foreignHabit = (await db.query("insert into public.habits(title) values('Owned habit') returning id")).rows[0].id
      await owner(alice)
      const invalid = { ...definition, steps: definition.steps.map(s => ({ ...s, habit_id: foreignHabit })) }
      await assert.rejects(mutate('save', invalid), /foreign key/)
      await db.exec('set role anon')
      await assert.rejects(records(), /permission denied/)
    })
  } finally { await db.close() }
})
