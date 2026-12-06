import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'

const compile = source => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
const uri = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
const load = async path => compile(await readFile(new URL(path, import.meta.url), 'utf8'))
const { runRequest } = await import(uri(await load('../src/lib/request.ts')))
const core = await import(uri(await load('../supabase/functions/_shared/ai-core.ts')))
const calendarURL = uri((await load('../src/lib/calendar.ts')).replace(/(['"])@js-temporal\/polyfill\1/, JSON.stringify(import.meta.resolve('@js-temporal/polyfill'))))
const calendar = await import(calendarURL)
const editor = await import(uri((await load('../src/lib/calendar-editor.ts')).replace("'./calendar'",JSON.stringify(calendarURL)).replace(/(['"])@js-temporal\/polyfill\1/,JSON.stringify(import.meta.resolve('@js-temporal/polyfill')))))

test('request timeout settles even when setup ignores AbortSignal and rejects late', async () => {
  let rejectLate
  await assert.rejects(runRequest(() => new Promise((_, reject) => { rejectLate = reject }), undefined, 10), /took too long/)
  rejectLate(Error('late setup failure'))
  await new Promise(resolve => setImmediate(resolve))
})
test('Stop settles noncooperative preflight immediately and forwards cancellation', async () => {
  const control = new AbortController(); let downstream
  const promise = runRequest(signal => { downstream = signal; return new Promise(() => {}) },control.signal,1000)
  control.abort(); await assert.rejects(promise,/stopped/); assert.equal(downstream.aborted,true)
})
test('successful requests retain values; already cancelled requests never start', async () => {
  assert.equal(await runRequest(async () => 'saved'), 'saved')
  const control = new AbortController();control.abort();let started=false
  await assert.rejects(runRequest(async () => { started=true },control.signal),/stopped/)
  assert.equal(started,false)
})
test('initial release cannot enable a provider just by adding a key', () => {
  for (const enabled of [undefined,'','false','TRUE']) assert.equal(core.releaseProviderKey(enabled,'test-provider-key'),undefined)
  assert.equal(core.releaseProviderKey('true','  test-provider-key  '),'test-provider-key')
  assert.equal(core.releaseProviderKey('true',' '),undefined)
})
test('premade topic examples differ and disclose no personalization or mutation', () => {
  const replies=['routine','goal','focus','plan my day'].map(core.sampleReply)
  assert.equal(new Set(replies).size,4)
  for(const reply of replies){assert.match(reply,/coming soon/);assert.match(reply,/not a personalized AI analysis/);assert.match(reply,/not created, scheduled or changed/)}
})
const foreignEvent = () => calendar.normalizeEvent({id:'event',title:'A repeating meeting',category:'Work',starts_at:'2027-03-13T14:00:00.123456Z',ends_at:'2027-03-13T15:00:00.123456Z',timezone:'America/New_York',recurrence_rule:'daily',version:2},'America/New_York')
test('event editor shows account-local time and retains unchanged exact instants and recurrence zone', () => {
  const event=foreignEvent(), fields=editor.eventFields(event,'America/Los_Angeles')
  assert.equal(fields.startTime,'06:00:00.123');assert.equal(fields.startDate,'2027-03-13')
  const saved=editor.eventRecord(fields)
  assert.equal(saved.starts_at,event.starts_at);assert.equal(saved.ends_at,event.ends_at)
  assert.equal(saved.timezone,'America/New_York');assert.equal(saved.recurrence_rule,'daily')
})
test('editing local time converts to an instant while preserving the original recurrence timezone', () => {
  const fields=editor.eventFields(foreignEvent(),'America/Los_Angeles')
  const changed=editor.eventRecord({...fields,startTime:'07:00',endTime:'08:00'})
  assert.equal(changed.starts_at,'2027-03-13T15:00:00Z');assert.equal(changed.ends_at,'2027-03-13T16:00:00Z')
  assert.equal(changed.timezone,'America/New_York')
})
test('event editor denies skipped local times and invalid repetition end dates', () => {
  const fields=editor.eventFields(foreignEvent(),'America/Los_Angeles')
  assert.throws(()=>editor.eventRecord({...fields,startDate:'2027-03-14',endDate:'2027-03-14',startTime:'02:30',endTime:'04:00'}))
  assert.throws(()=>editor.eventRecord({...fields,event:{...fields.event,recurrence_until:'2027-03-12'}}),/repeat end/)
})
test('all-day edits preserve canonical date boundaries in the original event zone across DST', () => {
  const event = calendar.normalizeEvent({ ...foreignEvent(), all_day:true, start_date:'2027-03-14', end_date:'2027-03-15',
    starts_at:calendar.localInstant('2027-03-14','00:00','America/New_York'), ends_at:calendar.localInstant('2027-03-15','00:00','America/New_York') },'America/New_York')
  const saved=editor.eventRecord(editor.eventFields(event,'America/Los_Angeles'))
  assert.equal(saved.start_date,event.start_date);assert.equal(saved.end_date,event.end_date)
  assert.equal(Date.parse(saved.starts_at),Date.parse(event.starts_at));assert.equal(Date.parse(saved.ends_at),Date.parse(event.ends_at))
})
