import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import { PGlite } from '@electric-sql/pglite'
import { Temporal } from '@js-temporal/polyfill'

// Load the same portable TypeScript calculations used by the browser without writing build artifacts.
const source = await readFile(new URL('../src/lib/calendar.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
const calendar = await import('data:text/javascript;base64,' + Buffer.from(compiled.replace(
  /(['"])@js-temporal\/polyfill\1/, JSON.stringify(import.meta.resolve('@js-temporal/polyfill')))).toString('base64'))
const { normalizeEvent, localInstant, expandEvents, calendarRange, moveOccurrence, overlaps } = calendar
const event = (overrides = {}) => normalizeEvent({ id: randomUUID(), title: 'Study', category: 'School',
  starts_at: '2027-03-13T17:00:00Z', ends_at: '2027-03-13T18:00:00Z',
  timezone: 'America/Los_Angeles', version: 0, ...overrides })

test('calendar navigation and adjacent time blocks', () => {
  assert.deepEqual(calendarRange('2026-11-18', 'Week'), { from: '2026-11-16', to: '2026-11-23' })
  assert.deepEqual(calendarRange('2026-11-18', 'Month'), { from: '2026-10-26', to: '2026-12-07' })
  assert.equal(overlaps(event(), event({ starts_at: '2027-03-13T18:00:00Z', ends_at: '2027-03-13T19:00:00Z' })), false)
  const overlapping = [
    event({ ends_at: '2027-03-13T19:00:00Z' }),
    event({ starts_at: '2027-03-13T17:15:00Z' }),
    event({ starts_at: '2027-03-13T17:30:00Z' }),
  ]
  const positions = calendar.layoutDay(expandEvents(overlapping, '2027-03-13', '2027-03-14', 'America/Los_Angeles'),
    '2027-03-13', 'America/Los_Angeles')
  assert.equal(new Set(positions.map(item => item.lane)).size, 3)
  assert.ok(positions.every(item => item.lanes === 3))
  const precise = event({ starts_at: '2027-03-13T17:30:30.123456Z', ends_at: '2027-03-13T18:00:45.123456Z' })
  const [position] = calendar.layoutDay(expandEvents([precise], '2027-03-13', '2027-03-14', precise.timezone), '2027-03-13', precise.timezone)
  assert.ok(Number.isFinite(position.top) && Number.isFinite(position.bottom))
  assert.ok(position.top > 570 && position.top < 571)
})

test('timezone conversion rejects skipped inputs and selects the later repeated hour', () => {
  assert.throws(() => localInstant('2027-03-14', '02:30', 'America/Los_Angeles', true), /skipped/)
  assert.equal(localInstant('2026-11-01', '01:30', 'America/Los_Angeles', true), '2026-11-01T09:30:00Z')
  assert.equal(localInstant('2027-03-14', '09:00', 'America/Los_Angeles'), '2027-03-14T16:00:00Z')
  const legacy = event({ starts_at: '2026-11-01T08:30:00Z', ends_at: '2026-11-01T08:45:00Z', recurrence_rule: 'daily' })
  const occurrences = expandEvents([legacy], '2026-11-01', '2026-11-03', legacy.timezone)
  assert.equal(occurrences[0].starts_at, legacy.starts_at)
  assert.equal(occurrences[1].starts_at, '2026-11-02T09:30:00Z')
})

test('recurrences preserve wall-clock time, clamp monthly dates and keep all-day dates floating', () => {
  const daily = event({ recurrence_rule: 'daily', recurrence_until: '2027-03-15' })
  const days = expandEvents([daily], '2027-03-13', '2027-03-17', 'America/Los_Angeles')
  assert.equal(days.length, 3)
  assert.equal(days[1].starts_at, '2027-03-14T16:00:00Z')
  const monthly = event({ recurrence_rule: 'monthly', starts_at: '2028-01-31T17:00:00Z', ends_at: '2028-01-31T18:00:00Z' })
  assert.deepEqual(expandEvents([monthly], '2028-01-01', '2028-04-01', 'America/Los_Angeles').map(item => item.original_date),
    ['2028-01-31', '2028-02-29', '2028-03-31'])
  const allDay = event({ all_day: true, start_date: '2027-03-14', end_date: '2027-03-16',
    starts_at: '2027-03-14T08:00:00Z', ends_at: '2027-03-16T07:00:00Z' })
  assert.equal(expandEvents([allDay], '2027-03-15', '2027-03-16', 'Asia/Tokyo').length, 1)
  assert.equal(expandEvents([allDay], '2027-03-16', '2027-03-17', 'Asia/Tokyo').length, 0)
})

test('cancelled and moved occurrences keep independent identity across windows', () => {
  const base = event({ recurrence_rule: 'daily', recurrence_until: '2027-03-15' })
  const cancelled = event({ series_id: base.id, occurrence_date: '2027-03-14', cancelled: true })
  const moved = event({ series_id: base.id, occurrence_date: '2027-03-15',
    starts_at: '2027-04-01T16:00:00Z', ends_at: '2027-04-01T17:00:00Z' })
  assert.equal(expandEvents([base, cancelled, moved], '2027-03-13', '2027-03-16', base.timezone).length, 1)
  assert.equal(expandEvents([base, cancelled, moved], '2027-04-01', '2027-04-02', base.timezone)[0].key, base.id + '@2027-03-15')
  const block = expandEvents([event({ task_id: randomUUID() })], '2027-03-13', '2027-03-14', base.timezone)[0]
  const shifted = moveOccurrence(block, '2027-03-14', '10:00', base.timezone)
  assert.equal(shifted.task_id, block.task_id)
  assert.equal(shifted.starts_at, '2027-03-14T17:00:00Z')
})

test('calendar persistence, conflict enforcement and owner isolation', async (suite) => {
  const db = new PGlite()
  const alice = randomUUID()
  const blair = randomUUID()
  const owner = id => db.exec(`set role authenticated; set request.jwt.claim.sub='${id}'`)
  const mutate = async (action, record, scope = 'series', original = null, allow = false) =>
    (await db.query('select public.mutate_calendar($1,$2::jsonb,$3,$4,$5) as events', [action, JSON.stringify(record), scope, original, allow])).rows[0].events
  const records = async () => (await db.query('select public.calendar_records() as events')).rows[0].events
  let block
  let taskId
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to anon,authenticated;insert into auth.users values ('${alice}'),('${blair}');`)
    for (const file of (await readdir(new URL('../supabase/migrations/', import.meta.url))).sort()) {
      await db.exec(await readFile(new URL('../supabase/migrations/' + file, import.meta.url), 'utf8'))
    }
    for (const id of [alice, blair]) {
      await owner(id)
      await db.query("select public.finish_onboarding('Test','','','','','America/Los_Angeles','system','','')")
    }
    await owner(alice)

    await suite.test('time blocks refer to original tasks and moving preserves their deadlines', async () => {
      taskId = (await db.query("insert into public.tasks(title,due_date) values ('Read','2027-03-20') returning id")).rows[0].id
      const draft = event({ task_id: taskId, location: 'Library', notes: 'Chapter two', reminder_minutes: [5, 60] })
      block = (await mutate('save', draft)).find(item => item.id === draft.id)
      assert.equal(block.location, 'Library')
      assert.deepEqual(block.reminder_minutes, [5, 60])
      block = (await mutate('save', { ...block, starts_at: '2027-03-13T19:00:00Z', ends_at: '2027-03-13T20:00:00Z' })).find(item => item.id === block.id)
      assert.equal(block.task_id, taskId)
      assert.equal((await db.query('select count(*)::int as count from public.tasks')).rows[0].count, 1)
      assert.equal((await db.query('select due_date::text as due from public.tasks')).rows[0].due, '2027-03-20')
      await db.query("select public.mutate_task('complete',$1::jsonb,null,true)", [JSON.stringify({ id: taskId, version: 1 })])
      assert.ok((await db.query('select completed_at from public.tasks where id=$1', [taskId])).rows[0].completed_at)
      assert.equal((await records()).find(item => item.id === block.id).task_id, taskId)
    })

    await suite.test('overlapping saves roll back unless explicitly approved; stale saves fail', async () => {
      const overlapping = event({ starts_at: '2027-03-13T19:30:00Z', ends_at: '2027-03-13T20:30:00Z' })
      await assert.rejects(mutate('save', overlapping), /overlaps/)
      assert.equal((await records()).length, 1)
      const allowed = await mutate('save', overlapping, 'series', null, true)
      assert.equal(allowed.length, 2)
      const outdated = { ...block, version: 0 }
      await assert.rejects(mutate('save', outdated), /changed in another window/)
      const selfOverlapping = event({ recurrence_rule: 'daily', starts_at: '2031-01-01T17:00:00Z', ends_at: '2031-01-03T18:00:00Z' })
      await assert.rejects(mutate('save', selfOverlapping), /overlaps/)
    })

    await suite.test('database and browser agree across DST gaps and folds', async () => {
      for (const [start, end, from, to] of [
        ['2027-03-13T10:30:00Z', '2027-03-13T11:00:00Z', '2027-03-13', '2027-03-16'],
        ['2026-10-31T08:30:00Z', '2026-10-31T09:00:00Z', '2026-10-31', '2026-11-03'],
        ['2027-03-13T17:00:30.123456Z', '2027-03-13T18:00:45.654321Z', '2027-03-13', '2027-03-16'],
        ['2026-11-01T08:30:00Z', '2026-11-01T08:45:00Z', '2026-11-01', '2026-11-03'],
      ]) {
        const draft = event({ recurrence_rule: 'daily', starts_at: start, ends_at: end, recurrence_until: calendar.addDays(to, -1) })
        const saved = (await mutate('save', draft, 'series', null, true)).find(item => item.id === draft.id)
        const expected = expandEvents([saved], from, to, saved.timezone)
        const actual = (await db.query(`select original_date::text as date,
          to_char(starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as starts_text,
          to_char(ends_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as ends_text
          from public.calendar_instances($1,$2) where root_id=$3 order by starts_at`,
          [localInstant(from, '00:00', saved.timezone), localInstant(to, '00:00', saved.timezone), saved.id])).rows
        assert.deepEqual(actual.map(item => [item.date, Temporal.Instant.from(item.starts_text).epochNanoseconds, Temporal.Instant.from(item.ends_text).epochNanoseconds]),
          expected.map(item => [item.original_date, Temporal.Instant.from(item.starts_at).epochNanoseconds, Temporal.Instant.from(item.ends_at).epochNanoseconds]))
      }
    })

    await suite.test('occurrence edits, moves, cancellations and series deletion remain isolated', async () => {
      const draft = event({ recurrence_rule: 'weekly', starts_at: '2029-01-01T17:00:00Z', ends_at: '2029-01-01T18:00:00Z', recurrence_until: '2029-01-31' })
      let root = (await mutate('save', draft, 'series', null, true)).find(item => item.id === draft.id)
      let result = await mutate('save', { ...root, title: 'Moved meeting', starts_at: '2029-02-01T17:00:00Z', ends_at: '2029-02-01T18:00:00Z' }, 'occurrence', '2029-01-08', true)
      root = result.find(item => item.id === root.id)
      result = await mutate('delete', root, 'occurrence', '2029-01-15', true)
      root = result.find(item => item.id === root.id)
      assert.equal(result.filter(item => item.series_id === root.id).length, 2)
      const january = expandEvents(result.filter(item => item.id === root.id || item.series_id === root.id), '2029-01-01', '2029-02-01', root.timezone)
      assert.deepEqual(january.map(item => item.original_date), ['2029-01-01', '2029-01-22', '2029-01-29'])
      const february = expandEvents(result, '2029-02-01', '2029-02-02', root.timezone)
      assert.ok(february.some(item => item.original_date === '2029-01-08'))
      const removed = await mutate('delete', root)
      assert.ok(!removed.some(item => item.id === root.id || item.series_id === root.id))
      assert.equal((await db.query('select count(*)::int as count from public.tasks')).rows[0].count, 1)
    })

    await suite.test('all-day date ranges persist across timezone offsets', async () => {
      const draft = event({ all_day: true, start_date: '2030-05-01', end_date: '2030-05-03' })
      const saved = (await mutate('save', draft)).find(item => item.id === draft.id)
      assert.equal(saved.start_date, '2030-05-01')
      assert.equal(saved.end_date, '2030-05-03')
      assert.equal(Date.parse(saved.ends_at) - Date.parse(saved.starts_at), 48 * 3600000)
      await db.query("update public.user_settings set timezone='Asia/Tokyo' where user_id=auth.uid()")
      const earlyTokyo = event({ timezone: 'Asia/Tokyo', starts_at: '2030-05-01T01:00:00Z', ends_at: '2030-05-01T02:00:00Z' })
      await assert.rejects(mutate('save', earlyTokyo), /overlaps/)
      const visible = expandEvents([saved], '2030-05-01', '2030-05-02', 'Asia/Tokyo')[0]
      const actual = (await db.query('select starts_at from public.calendar_instances($1,$2) where event_id=$3',
        [localInstant('2030-05-01', '00:00', 'Asia/Tokyo'), localInstant('2030-05-02', '00:00', 'Asia/Tokyo'), saved.id])).rows[0]
      assert.equal(actual.starts_at.toISOString(), new Date(visible.starts_at).toISOString())
      await db.query("update public.user_settings set timezone='America/Los_Angeles' where user_id=auth.uid()")
    })

    await suite.test('anonymous and cross-owner calendar reads, edits and task links are denied', async () => {
      await owner(blair)
      assert.deepEqual(await records(), [])
      await assert.rejects(mutate('save', block), /unavailable/)
      await assert.rejects(mutate('delete', block), /unavailable/)
      await assert.rejects(mutate('save', event({ task_id: taskId })), /foreign key/)
      await db.exec('set role anon')
      await assert.rejects(records(), /permission denied/)
      await owner(alice)
    })
  } finally { await db.close() }
})
