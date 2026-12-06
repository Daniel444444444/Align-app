import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import ts from 'typescript'
import { PGlite } from '@electric-sql/pglite'

const source = await readFile(new URL('../supabase/functions/_shared/account-service.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
const { createAccountHandler, recentlyAuthenticated } = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'))
const alice = randomUUID(), bob = randomUUID(), now = Date.now()
const token = (id = alice, timestamp = Math.floor(now / 1000), method = 'password') =>
  'header.' + Buffer.from(JSON.stringify({ sub: id, role: 'authenticated', amr: [{ method, timestamp }] })).toString('base64url') + '.signature'
const request = (body = { confirmation: 'DELETE MY ACCOUNT' }, jwt = token(), origin = 'https://align.test') =>
  new Request('https://backend.test/functions/v1/align-account', { method: 'POST', headers: { authorization: 'Bearer ' + jwt, origin, 'content-type': 'application/json' }, body: JSON.stringify(body) })
function fixture({ auth = true, deletion = true, throws = false } = {}) {
  const calls = []
  const handler = createAccountHandler({ url: 'https://backend.test', publishableKey: 'public-fixture', adminKey: 'server-fixture', origins: ['https://align.test'], now: () => now,
    fetch: async (url, options) => {
      calls.push({ url, options }); if (throws) throw Error('internal private details')
      return url.endsWith('/user') ? Response.json(auth ? { id: alice } : { error: 'no' }, { status: auth ? 200 : 401 }) :
        Response.json(deletion ? {} : { error: 'private internal failure' }, { status: deletion ? 200 : 500 })
    } })
  return { handler, calls }
}
test('account deletion authenticates the same bearer before trusting recent-password claims', async () => {
  const { handler, calls } = fixture()
  const result = await handler(request())
  assert.equal(result.status, 200); assert.equal(calls.length, 2)
  assert.equal(calls[0].options.headers.apikey, 'public-fixture')
  assert.equal(calls[1].url, 'https://backend.test/auth/v1/admin/users/' + alice)
  assert.equal(calls[1].options.headers.apikey, 'server-fixture')
  assert.deepEqual(JSON.parse(calls[1].options.body), { should_soft_delete: false })
  assert.equal(result.headers.get('cache-control'), 'no-store')
  const denied = fixture({ auth: false }); assert.equal((await denied.handler(request())).status, 401); assert.equal(denied.calls.length, 1)
})
test('deletion rejects supplied owner IDs, missing confirmation, bad origins, huge bodies and missing bearer', async () => {
  const f = fixture()
  assert.equal((await f.handler(request({ confirmation: 'DELETE MY ACCOUNT', user_id: bob }))).status, 400)
  assert.equal((await f.handler(request({ confirmation: 'DELETE' }))).status, 400)
  assert.equal((await f.handler(request(undefined, token(), 'https://evil.test'))).status, 403)
  assert.equal((await f.handler(request({ confirmation: 'x'.repeat(600) }))).status, 413)
  const r = request(); r.headers.delete('authorization'); assert.equal((await f.handler(r)).status, 401)
  assert.equal(f.calls.length, 0)
})
test('refresh-only, stale, malformed, future and mismatched identity claims cannot delete an account', async () => {
  for (const jwt of [token(alice, now / 1000 - 301), token(alice, now / 1000 + 30), token(bob), token(alice, now / 1000, 'token_refresh'), 'not-a-jwt']) {
    assert.equal(recentlyAuthenticated(jwt, alice, now), false)
    const f = fixture(); assert.equal((await f.handler(request(undefined, jwt))).status, 403); assert.equal(f.calls.length, 1)
  }
})
test('deletion fails closed on upstream failures and never returns internal details or credentials', async () => {
  for (const options of [{ deletion: false }, { throws: true }]) {
    const result = await fixture(options).handler(request()); const text = await result.text()
    assert.equal(result.status, 503); assert.doesNotMatch(text, /private|server-fixture|signature/)
  }
})

test('browser privacy adapter preserves identity, passwords and failure recovery boundaries', async suite => {
  const fixtureKey = '__align_account_test_' + randomUUID().replaceAll('-', '')
  const state = { calls: [], failure: '', exportOwner: alice, signedOwner: alice, mainOwner: alice, fetchOK: true }
  const user = { id: alice, email: 'synthetic@example.test', created_at: '2026-01-01' }
  const backend = {
    auth: { getUser: async () => ({ data: { user }, error: null }), getSession: async () => ({ data: { session: { user: { id: state.mainOwner } } }, error: null }), signOut: async value => { state.calls.push(['signOut', value]); return { error: null } } },
    rpc: name => ({ abortSignal: async () => {
      state.calls.push(['rpc', name]); return { data: { format: 'align-personal-data', user_id: state.exportOwner, tables: { journal_entries: [{ content: 'private fixture' }] } }, error: null }
    } }),
  }
  globalThis[fixtureKey] = { backend, create: (url, key, options) => {
    state.calls.push(['create', options]); return { auth: { signInWithPassword: async credentials => {
      state.calls.push(['reauth', credentials.email]); if (state.switchBefore) state.mainOwner = bob
      return state.failure ? { error: { message: state.failure } } : { data: { user: { id: state.signedOwner }, session: { access_token: 'fresh-synthetic-token' } } }
    } } }
  } }
  const stub = `export const supabase=globalThis.${fixtureKey}.backend;export const createClient=globalThis.${fixtureKey}.create;export const errorMessage=e=>e.message;`
  const uri = text => 'data:text/javascript;base64,' + Buffer.from(text).toString('base64')
  const compile = text => ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
  const requestModule = uri(compile(await readFile(new URL('../src/lib/request.ts', import.meta.url), 'utf8')))
  const accountSource = (await readFile(new URL('../src/lib/account.ts', import.meta.url), 'utf8'))
    .replace("'@supabase/supabase-js'", JSON.stringify(uri(stub))).replace("'./supabase'", JSON.stringify(uri(stub))).replace("'./request'", JSON.stringify(requestModule))
    .replaceAll('import.meta.env.VITE_SUPABASE_URL', JSON.stringify('https://fixture.supabase.co'))
    .replaceAll('import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY', JSON.stringify('sb_publishable_fixture'))
  const api = await import(uri(compile(accountSource)))
  const oldFetch = globalThis.fetch, oldWindow = globalThis.window
  globalThis.window = { location: { hash: '#today', reload: () => state.calls.push(['reload']) } }
  globalThis.fetch = async (url, options) => {
    state.calls.push(['fetch', url, options]); if (state.switchAfter) state.mainOwner = bob
    return Response.json({ message: 'Deletion unavailable' }, { status: state.fetchOK ? 200 : 503 })
  }
  try {
    await suite.test('export retains private data and minimal account metadata; mismatched owner fails', async () => {
      const result = await api.exportPersonalData()
      assert.equal(result.tables.journal_entries[0].content, 'private fixture')
      assert.deepEqual(result.account, user); assert.doesNotMatch(JSON.stringify(result), /access_token|refresh_token/)
      state.exportOwner = bob; await assert.rejects(api.exportPersonalData(), /verified/); state.exportOwner = alice
    })
    await suite.test('incorrect confirmation, failed password and changed identity never call deletion', async () => {
      state.calls = []; await assert.rejects(api.deleteAccount('private-password', 'wrong'), /Type DELETE/)
      state.failure = 'bad password'; await assert.rejects(api.deleteAccount('private-password', 'DELETE MY ACCOUNT'), /Password/)
      state.failure = ''; state.signedOwner = bob; await assert.rejects(api.deleteAccount('private-password', 'DELETE MY ACCOUNT'), /Account changed/)
      assert.equal(state.calls.some(c => c[0] === 'fetch' || c[0] === 'signOut'), false)
      state.signedOwner = alice
    })
    await suite.test('failed deletion retains canonical session and does not silently retry', async () => {
      state.calls = []; state.fetchOK = false
      await assert.rejects(api.deleteAccount('private-password', 'DELETE MY ACCOUNT'), /Deletion unavailable/)
      assert.equal(state.calls.filter(c => c[0] === 'fetch').length, 1)
      assert.equal(state.calls.some(c => c[0] === 'signOut' || c[0] === 'reload'), false)
    })
    await suite.test('successful deletion uses isolated memory-only reauth then clears main local session', async () => {
      state.calls = []; state.fetchOK = true; await api.deleteAccount('private-password', 'DELETE MY ACCOUNT')
      const options = state.calls.find(c => c[0] === 'create')[1]
      assert.deepEqual(options.auth, { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false })
      const sent = state.calls.find(c => c[0] === 'fetch')[2]
      assert.equal(sent.headers.Authorization, 'Bearer fresh-synthetic-token')
      assert.deepEqual(JSON.parse(sent.body), { confirmation: 'DELETE MY ACCOUNT' })
      assert.equal(JSON.stringify(state.calls).includes('private-password'), false)
      assert.deepEqual(state.calls.at(-2), ['signOut', { scope: 'local' }]); assert.deepEqual(state.calls.at(-1), ['reload'])
    })
    await suite.test('account switch during password confirmation cancels before deletion', async () => {
      state.calls = []; state.switchBefore = true
      await assert.rejects(api.deleteAccount('private-password', 'DELETE MY ACCOUNT'), /Account changed/)
      assert.equal(state.calls.some(c => c[0] === 'fetch' || c[0] === 'signOut'), false)
      state.switchBefore = false; state.mainOwner = alice
    })
    await suite.test('account switch during confirmed deletion never signs out the new account', async () => {
      state.calls = []; state.switchAfter = true
      await api.deleteAccount('private-password', 'DELETE MY ACCOUNT')
      assert.equal(state.calls.filter(c => c[0] === 'fetch').length, 1)
      assert.equal(state.calls.some(c => c[0] === 'signOut' || c[0] === 'reload'), false)
      state.switchAfter = false; state.mainOwner = alice
    })
  } finally { globalThis.fetch = oldFetch; globalThis.window = oldWindow; delete globalThis[fixtureKey] }
})

test('personal export, complete cascade deletion, RLS and privilege audit against the actual migrations', async suite => {
  const db = new PGlite()
  const owner = id => db.exec(`set role authenticated; set request.jwt.claim.sub='${id}'`)
  const exported = async () => (await db.query('select public.export_personal_data() as data')).rows[0].data
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to anon,authenticated;insert into auth.users values('${alice}'),('${bob}');`)
    for (const file of (await readdir(new URL('../supabase/migrations/', import.meta.url))).sort())
      await db.exec(await readFile(new URL('../supabase/migrations/' + file, import.meta.url), 'utf8'))
    for (const id of [alice, bob]) {
      await owner(id)
      await db.query("select public.finish_onboarding('Privacy test','','','','','America/Los_Angeles','light','','')")
      await db.query('insert into public.tasks(title) values($1)', [id === alice ? 'ALICE_ONLY' : 'BOB_ONLY'])
    }
    await owner(alice)
    const day = (await db.query('select public.goal_today()::text d')).rows[0].d
    await db.query('select public.mutate_journal($1,$2)', ['save', JSON.stringify({ id: randomUUID(), log_date: day, title: 'Private journal', content: 'PRIVATE_JOURNAL_EXPORT', mood_tag: null, version: 0 })])
    await suite.test('linked planner and conversation fixtures exercise account-wide cascade paths', async () => {
      const goal = randomUUID(), milestone = randomUUID(), project = randomUUID(), routine = randomUUID(), habit = randomUUID(), convo = randomUUID()
      await db.exec('reset role')
      await db.query("insert into public.goals(id,user_id,title) values($1,$2,'Privacy goal')", [goal, alice])
      await db.query("insert into public.milestones(id,user_id,goal_id,title) values($1,$2,$3,'Privacy milestone')", [milestone, alice, goal])
      await db.query("insert into public.projects(id,user_id,title) values($1,$2,'Privacy project')", [project, alice])
      await db.query('update public.tasks set project_id=$1,goal_id=$2,milestone_id=$3 where user_id=$4', [project, goal, milestone, alice])
      await db.query("insert into public.calendar_events(user_id,title,starts_at,ends_at,task_id) select $1,'Privacy block',now(),now()+interval '1 hour',id from public.tasks where user_id=$1", [alice])
      await db.query("insert into public.habits(id,user_id,title) values($1,$2,'Privacy habit')", [habit, alice])
      await db.query("insert into public.routines(id,user_id,title) values($1,$2,'Privacy routine')", [routine, alice])
      await db.query("insert into public.routine_steps(user_id,routine_id,habit_id,title) values($1,$2,$3,'Linked step')", [alice, routine, habit])
      await db.query('insert into public.goal_habits(user_id,goal_id,habit_id) values($1,$2,$3)', [alice, goal, habit])
      await db.query('insert into public.goal_routines(user_id,goal_id,routine_id) values($1,$2,$3)', [alice, goal, routine])
      await db.query("insert into public.ai_conversations(id,user_id,title) values($1,$2,'Privacy conversation')", [convo, alice])
      await db.query("insert into public.ai_messages(user_id,conversation_id,role,content,position) values($1,$2,'user','Owner message',1)", [alice, convo])
      await owner(alice)
    })
    await suite.test('private records are exported only on explicit owner RPC, with empty tables retained', async () => {
      const data = await exported()
      assert.equal(data.format, 'align-personal-data'); assert.equal(data.user_id, alice)
      assert.equal(data.tables.journal_entries[0].content, 'PRIVATE_JOURNAL_EXPORT')
      assert.equal(data.tables.tasks[0].title, 'ALICE_ONLY'); assert.equal(data.tables.ai_messages[0].content, 'Owner message')
      assert.deepEqual(data.tables.focus_sessions, [])
      assert.doesNotMatch(JSON.stringify(data), /BOB_ONLY|access_token|refresh_token|encrypted_password/)
      for (const rows of Object.values(data.tables)) for (const row of rows) assert.equal(row.user_id, alice)
      await owner(bob); const other = await exported(); assert.equal(other.tables.tasks[0].title, 'BOB_ONLY')
      assert.equal(other.tables.journal_entries.length, 0); await owner(alice)
    })
    await suite.test('export covers every personal application table; all have RLS and no public/anon function access', async () => {
      const data = await exported()
      await db.exec('reset role')
      const tables = (await db.query(`select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relkind='r' and exists(select 1 from pg_attribute a where a.attrelid=c.oid and a.attname='user_id')`)).rows
      assert.deepEqual(Object.keys(data.tables).sort(), tables.map(t => t.relname).sort())
      assert.ok(tables.every(t => t.relrowsecurity))
      const accessible = await db.query("select has_function_privilege('anon','public.export_personal_data()','execute') allowed")
      assert.equal(accessible.rows[0].allowed, false)
      await db.exec("set role anon;set request.jwt.claim.sub=''")
      await assert.rejects(exported(), /permission denied/)
      await owner(alice); await db.exec("set request.jwt.claim.sub=''"); await assert.rejects(exported(), /Sign in/)
      await owner(alice)
    })
    await suite.test('exports are rate limited and internal counters cannot be reset by browser writes', async () => {
      await exported(); await assert.rejects(exported(), /Export limit/)
      await assert.rejects(db.exec('delete from public.privacy_export_limits'), /permission denied/)
    })
    await suite.test('oversized exports fail explicitly rather than returning a partial archive', async () => {
      await db.exec('reset role')
      await db.query('update public.privacy_export_limits set window_started=now()-interval \'2 hours\' where user_id=$1', [alice])
      await db.query("insert into public.notes(user_id,title,body) values($1,'Large export fixture',repeat('x',20000001))", [alice])
      await owner(alice); await assert.rejects(exported(), /exceeds the self-service limit/)
      await db.exec('reset role'); await db.query("delete from public.notes where user_id=$1", [alice]); await owner(alice)
    })
    await suite.test('deleting an Auth owner cascades all personal rows and preserves the other account', async () => {
      await db.exec("reset role;set request.jwt.claim.sub=''")
      await db.query('delete from auth.users where id=$1', [alice])
      const tables = (await db.query("select table_name from information_schema.columns where table_schema='public' and column_name='user_id'")).rows
      for (const { table_name } of tables) {
        const rows = (await db.query(`select count(*)::int count from public.${table_name} where user_id=$1`, [alice])).rows
        assert.equal(rows[0].count, 0, table_name + ' retained deleted account data')
      }
      await owner(bob); assert.equal((await exported()).tables.tasks[0].title, 'BOB_ONLY')
      await owner(alice); await assert.rejects(exported(), /unavailable/)
      await assert.rejects(db.query("insert into public.tasks(title) values('stale bearer')"), /foreign key/)
    })
  } finally { await db.close() }
})
