import assert from 'node:assert/strict'
import test from 'node:test'
import {randomUUID}from'node:crypto'
import{readFile,readdir}from'node:fs/promises'
import ts from'typescript'
import{PGlite}from'@electric-sql/pglite'
const code=ts.transpileModule(await readFile(new URL('../src/lib/focus.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText.replace(/(['"])@js-temporal\/polyfill\1/,JSON.stringify(import.meta.resolve('@js-temporal/polyfill')))
const f=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))
const start='2026-11-30T17:00:00.000Z',zone='America/Los_Angeles',links={tasks:[{id:'task',title:'Actual task'}],goals:[{id:'goal',title:'Actual goal'}]}
const input=changes=>({action:'start',id:randomUUID(),version:0,kind:'focus',planned_seconds:60,task_id:'task',goal_id:'goal',...changes})
const move=(data,action,now)=>f.changeFocus(data,{action,id:data.sessions[0].id,version:data.sessions[0].version},now,zone,links)
test('timestamp focus survives elapsed wall time without decrement counters and caps at planned duration',()=>{
 const c=input(),d=f.changeFocus(f.emptyFocusData(start),c,start,zone,links),s=d.sessions[0]
 assert.equal(f.remainingFocus(s,Date.parse(start)+10000),50);assert.equal(f.remainingFocus(s,Date.parse(start)+3600000),0);assert.equal(s.task_id,'task');assert.equal(s.goal_id,'goal');assert.equal(s.completed_at,null);assert.equal(f.activeFocus(d).id,s.id)
 assert.throws(()=>f.changeFocus(d,input(),start,zone,links),/already active/);assert.equal(f.changeFocus(d,c,start,zone,links).sessions.length,1)
})
test('pause/resume excludes paused time, keeps remaining time and records only explicit completion once',()=>{
 let d=f.changeFocus(f.emptyFocusData(start),input(),start,zone,links);d=move(d,'pause','2026-11-30T17:00:15Z');assert.equal(d.sessions[0].elapsed_ms,15000);assert.equal(f.remainingFocus(d.sessions[0],Date.parse(start)+3600000),45)
 const paused=d.sessions[0],command={action:'pause',id:paused.id,version:paused.version-1};assert.equal(f.changeFocus(d,command,start,zone,links).sessions[0].version,paused.version)
 d=move(d,'resume','2026-11-30T18:00:00Z');assert.equal(d.sessions[0].expected_end_at,'2026-11-30T18:00:45.000Z');assert.equal(f.focusStatistics(d.sessions,'2026-11-30','2026-11-30',zone).seconds,0)
 d=move(d,'complete','2026-11-30T18:00:30Z');assert.equal(d.sessions[0].elapsed_seconds,45);assert.equal(d.sessions[0].segments.length,2);assert.equal(f.focusStatistics(d.sessions,'2026-11-30','2026-11-30',zone).seconds,45)
 const retry=move(d,'complete','2026-11-30T19:00:00Z');assert.equal(retry.sessions.length,1);assert.equal(retry.sessions[0].version,d.sessions[0].version)
})
test('discarded sessions and breaks never count as focus, and stale/foreign links fail',()=>{
 let d=f.changeFocus(f.emptyFocusData(start),input(),start,zone,links);assert.throws(()=>f.changeFocus(d,{action:'pause',id:d.sessions[0].id,version:9},start,zone,links),/changed/);d=move(d,'cancel','2026-11-30T17:00:30Z');assert.equal(f.focusStatistics(d.sessions,'2026-11-30','2026-11-30',zone).seconds,0)
 d=f.changeFocus(d,input({kind:'short_break'}),start,zone,links);d=move(d,'complete','2026-11-30T17:01:00Z');assert.equal(f.focusStatistics(d.sessions,'2026-11-30','2026-11-30',zone).seconds,0)
 assert.throws(()=>f.changeFocus(f.emptyFocusData(start),input({task_id:'foreign'}),start,zone,links),/unavailable/);assert.throws(()=>f.validateFocusCommand(input({planned_seconds:59})),/duration/);assert.throws(()=>f.validateFocusCommand({...input(),elapsed_seconds:999}),/valid/)
})
test('confirmed intervals split at local midnight; late confirmation does not move elapsed time to another date',()=>{
 let d=f.changeFocus(f.emptyFocusData(),input(),'2026-11-30T07:59:30Z',zone,links);d=move(d,'complete','2026-12-01T17:00:00Z')
 assert.equal(d.sessions[0].completed_at,'2026-11-30T08:00:30.000Z');const stats=f.focusStatistics(d.sessions,'2026-11-29','2026-11-30',zone);assert.equal(stats.seconds,60);assert.deepEqual(stats.daily.map(d=>d.seconds),[30,30]);assert.equal(f.focusStatistics(d.sessions,'2026-12-01','2026-12-01',zone).seconds,0)
})
test('DST and alternate timezones use timestamp instants, legacy history is explicitly allocated by completion date',()=>{
 let d=f.changeFocus(f.emptyFocusData(),input(),'2026-03-08T09:59:30Z',zone,links);d=move(d,'complete','2026-03-08T10:01:00Z');assert.equal(f.focusStatistics(d.sessions,'2026-03-08','2026-03-08',zone).seconds,60)
 d=f.changeFocus(f.emptyFocusData(),input({planned_seconds:7200}),'2026-11-01T08:30:00Z',zone,links);d=move(d,'complete','2026-11-01T10:30:00Z');assert.equal(f.focusStatistics(d.sessions,'2026-11-01','2026-11-01',zone).seconds,7200)
 const legacy={...d.sessions[0],segments:[]};assert.equal(f.focusStatistics([legacy],'2026-11-01','2026-11-01','Asia/Kathmandu').legacy,1)
})
test('out-of-order refreshes cannot replace newer session or manual tracking versions',()=>{
 const a=f.changeFocus(f.emptyFocusData(start),input(),start,zone,links),b=move(a,'pause','2026-11-30T17:00:10Z');assert.equal(f.mergeFocusData(b,{...a,server_now:'2026-11-30T17:00:20Z'}),b);assert.equal(f.mergeFocusData(a,b),b);assert.equal(f.mergeFocusData(b,f.emptyFocusData('2026-12-01T00:00:00Z')),b)
 const plan={...b,screen_plan:{title:'less scrolling',target_minutes:30,version:2}};assert.equal(f.mergeFocusData(plan,b),plan)
 const newerVersionOlderClock={...b,server_now:'2026-11-30T16:00:00Z'};assert.equal(f.mergeFocusData(a,newerVersionOlderClock),newerVersionOlderClock)
})
test('additive focus migration preserves legacy completed time and never turns unfinished legacy rows into running timers',async()=>{
 const db=new PGlite(),owner=randomUUID()
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;insert into auth.users values('${owner}');`)
  for(const file of(await readdir(new URL('../supabase/migrations/',import.meta.url))).sort()){
   if(file==='202612010001_focus_system.sql')await db.query('insert into public.focus_sessions(user_id,planned_seconds,elapsed_seconds,completed_at)values($1,1500,1500,now()),($1,1500,60,null)',[owner])
   await db.exec(await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'))
  }
  await db.exec(`set role authenticated;set request.jwt.claim.sub='${owner}'`)
  const rows=(await db.query('select public.focus_records() d')).rows[0].d.sessions
  assert.equal(rows.find(s=>s.status==='completed').elapsed_seconds,1500);assert.equal(rows.find(s=>s.status==='completed').elapsed_ms,1500000);assert.equal(rows.find(s=>s.status==='cancelled').elapsed_seconds,60);assert.equal(f.activeFocus({sessions:rows}),null)
 }finally{await db.close()}
})

test('actual database focus mutations enforce ownership, recovery, idempotence and manual tracking constraints',async suite=>{
 const db=new PGlite(),alice=randomUUID(),bob=randomUUID(),task=randomUUID(),goal=randomUUID();let data,session,day
 const owner=id=>db.exec(`set role authenticated;set request.jwt.claim.sub='${id}'`)
 const rpc=async(name,args={})=>{const keys=Object.keys(args);return(await db.query(`select public.${name}(${keys.map((k,i)=>`${k}=>$${i+1}`).join(',')})as data`,Object.values(args).map(v=>v!==null&&typeof v==='object'?JSON.stringify(v):v))).rows[0].data}
 const mutate=c=>rpc('mutate_focus',{p_command:c})
 async function forceElapsed(seconds){await db.exec('reset role');await db.query("update public.focus_sessions set resumed_at=clock_timestamp()-$1::int*interval '1 second',expected_end_at=clock_timestamp()+interval '60 seconds' where id=$2",[seconds,session.id]);await owner(alice)}
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;insert into auth.users values('${alice}'),('${bob}');`)
  for(const file of(await readdir(new URL('../supabase/migrations/',import.meta.url))).sort())await db.exec(await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'))
  for(const id of[alice,bob]){await owner(id);await db.query("select public.finish_onboarding('Casey','','','','','America/Los_Angeles','light','','')")}
  await owner(alice);await db.query("insert into public.tasks(id,user_id,title)values($1,$2,'Linked task')",[task,alice]);await db.query("insert into public.goals(id,user_id,title)values($1,$2,'Linked goal')",[goal,alice]);day=(await db.query('select public.goal_today()::text d')).rows[0].d
  await suite.test('start reads canonical server timestamps and retries cannot create duplicate active sessions',async()=>{const c=input({task_id:task,goal_id:goal});data=await mutate(c);session=data.sessions[0];assert.equal(session.status,'running');assert.equal(session.task_title,'Linked task');assert.equal(session.goal_title,'Linked goal');assert.ok(session.resumed_at&&session.expected_end_at&&data.server_now);assert.equal((await mutate(c)).sessions.length,1);await assert.rejects(mutate(input({task_id:task,goal_id:goal})),/already active/);await assert.rejects(db.query("update public.focus_sessions set elapsed_seconds=100 where id=$1",[session.id]),/permission denied/)})
  await suite.test('pause/resume snapshots are recoverable and duplicate pause retries do not add time',async()=>{await forceElapsed(10);const command={action:'pause',id:session.id,version:session.version};data=await mutate(command);session=data.sessions[0];assert.equal(session.status,'paused');assert.ok(session.elapsed_ms>=10000&&session.elapsed_ms<12000);assert.equal(session.resumed_at,null);assert.equal(session.segments.length,1);assert.equal((await mutate(command)).sessions[0].version,session.version);const recovered=(await rpc('focus_records')).sessions[0];assert.equal(recovered.paused_at,session.paused_at);data=await mutate({action:'resume',id:session.id,version:session.version});session=data.sessions[0];assert.equal(session.status,'running');assert.ok(Date.parse(session.expected_end_at)>Date.parse(session.resumed_at));await assert.rejects(mutate({action:'pause',id:session.id,version:0}),/changed/)})
  await suite.test('completion caps actual elapsed, remains one record, and preserves linked task/goal state',async()=>{await forceElapsed(100);const command={action:'complete',id:session.id,version:session.version};data=await mutate(command);session=data.sessions[0];assert.equal(session.elapsed_seconds,60);assert.equal(session.status,'completed');assert.equal(session.segments.length,2);assert.equal((await mutate(command)).sessions.length,1);assert.equal((await rpc('task_records'))[0].completed_at,null);assert.equal((await rpc('goal_records'))[0].completed_at,null);assert.ok(f.focusStatistics(data.sessions,day,day,zone).seconds>=59);assert.equal(f.activeFocus(data),null)})
  await suite.test('breaks and cancelled records stay out of focus totals',async()=>{for(const kind of['short_break','long_break','focus']){data=await mutate(input({kind,task_id:null,goal_id:null}));session=data.sessions.find(s=>s.status==='running');await forceElapsed(100);data=await mutate({action:kind==='focus'?'cancel':'complete',id:session.id,version:session.version})}assert.equal(data.sessions.length,4);assert.ok(f.focusStatistics(data.sessions,day,day,zone).seconds<=60)})
  await suite.test('manual screen days update once with versions and reject future/excess minutes',async()=>{let entry={log_date:day,minutes:120,distracting_minutes:30,version:0};data=await rpc('save_screen_day',{p_day:entry});assert.equal(data.screen_days.length,1);await assert.rejects(rpc('save_screen_day',{p_day:entry}),/changed/);entry={...entry,minutes:150,version:1};data=await rpc('save_screen_day',{p_day:entry});assert.equal(data.screen_days[0].minutes,150);assert.equal(data.screen_days.length,1);await assert.rejects(rpc('save_screen_day',{p_day:{...entry,version:2,distracting_minutes:200}}),/valid minutes/);await assert.rejects(rpc('save_screen_day',{p_day:{...entry,log_date:'2099-01-01'}}),/recorded date/);await assert.rejects(db.exec('delete from public.screen_time_days'),/permission denied/)})
  await suite.test('personal distraction plan persists with version checks and no device permissions',async()=>{const plan={title:'Less evening scrolling',target_minutes:30,version:0};data=await rpc('save_screen_plan',{p_plan:plan});assert.equal(data.screen_plan.target_minutes,30);await assert.rejects(rpc('save_screen_plan',{p_plan:plan}),/changed/);await assert.rejects(rpc('save_screen_plan',{p_plan:{...plan,version:1,target_minutes:1441}}),/minutes/);data=await rpc('save_screen_plan',{p_plan:{...plan,version:1,target_minutes:null}});assert.equal(data.screen_plan.target_minutes,null)})
  await suite.test('other users, foreign links and anonymous access are denied',async()=>{await owner(bob);assert.equal((await rpc('focus_records')).sessions.length,0);assert.equal((await rpc('focus_records')).screen_days.length,0);await assert.rejects(mutate(input({task_id:task,goal_id:goal})),/unavailable/);await assert.rejects(mutate({action:'complete',id:session.id,version:session.version}),/unavailable/);await db.exec("set role anon;set request.jwt.claim.sub=''");await assert.rejects(rpc('focus_records'),/permission denied/);await assert.rejects(mutate(input({task_id:null,goal_id:null})),/permission denied/)})
 }finally{await db.close()}
})
