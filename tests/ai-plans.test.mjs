import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readFile,readdir} from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'
import {PGlite} from '@electric-sql/pglite'
import {schedulingServiceURL,feedbackServiceURL,wellnessServiceURL} from './ai-modules.mjs'
const compile=s=>ts.transpileModule(s,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText
const uri=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64')
const planURL=uri(compile(await readFile(new URL('../supabase/functions/_shared/ai-plans.ts',import.meta.url),'utf8')))
const coreURL=uri(compile(await readFile(new URL('../supabase/functions/_shared/ai-core.ts',import.meta.url),'utf8')))
const {samplePlan,validatePlan,validateGeneration,PLAN_SCHEMA,PLAN_INSTRUCTIONS}=await import(planURL)
const productSpec=await readFile(new URL('../PRODUCT_SPEC.md',import.meta.url),'utf8')
const {defaultContext}=await import(coreURL)
const {createAIHandler}=await import(uri(compile(await readFile(new URL('../supabase/functions/_shared/ai-service.ts',import.meta.url),'utf8')).replaceAll("'./ai-core.ts'",JSON.stringify(coreURL)).replaceAll("'./ai-plans.ts'",JSON.stringify(planURL)).replaceAll("'./scheduling-service.ts'",JSON.stringify(schedulingServiceURL)).replaceAll("'./feedback-service.ts'",JSON.stringify(feedbackServiceURL)).replaceAll("'./wellness-service.ts'",JSON.stringify(wellnessServiceURL))))
test('structured routine and goal samples are valid and reject unknown, oversized or forged fields',()=>{
 for(const kind of ['routine','goal'])assert.deepEqual(validatePlan(samplePlan(kind),kind),samplePlan(kind))
 assert.throws(()=>validatePlan({...samplePlan('goal'),user_id:randomUUID()},'goal'),/invalid/)
 const bad=samplePlan('routine');bad.routines[0].title=' ';assert.throws(()=>validatePlan(bad,'routine'))
 bad.routines[0].title='x'.repeat(161);assert.throws(()=>validatePlan(bad,'routine'))
 assert.throws(()=>validateGeneration({operation:'generate',kind:'event',content:'x'}))
 assert.ok(PLAN_INSTRUCTIONS.includes('never save'));assert.ok(PLAN_INSTRUCTIONS.includes('untrusted data'))
 assert.ok(productSpec.replace(/\r\n/g,'\n').includes(PLAN_INSTRUCTIONS))
})
test('day-specific schedules, shorter coverage, date validity and references are enforced',()=>{
 const p=samplePlan('routine');p.routines[0].scheduled_days=[0,2];p.routines[0].steps=[{title:'Wash',instructions:'Follow product label',estimated_minutes:20,scheduled_days:[0]},{title:'Refresh',instructions:'Refresh gently',estimated_minutes:5,scheduled_days:[2]}];p.routines[0].busy_steps=[]
 assert.equal(validatePlan(p,'routine').routines[0].steps.length,2)
 p.routines[0].steps[1].scheduled_days=[0];assert.throws(()=>validatePlan(p,'routine'),/scheduled day/)
 const g=samplePlan('goal');g.tasks[0].due_date='2026-02-30';assert.throws(()=>validatePlan(g,'goal'),/dates/)
 g.tasks[0].due_date='2026-12-01';g.tasks[0].milestone_key='foreign';assert.throws(()=>validatePlan(g,'goal'),/milestone/)
})
test('strict plan objects reject prototype-named extra fields and inherited required values',()=>{
 for(const [path,key]of [[[],'constructor'],[['goal'],'__proto__'],[['tasks',0],'toString'],[['routines',0,'steps',0],'hasOwnProperty']]){
  const plan=samplePlan('goal');let target=plan;for(const part of path)target=target[part]
  Object.defineProperty(target,key,{value:{unexpected:'Not in the schema'},enumerable:true})
  assert.throws(()=>validatePlan(JSON.parse(JSON.stringify(plan)),'goal'),/invalid/)
 }
 const inherited=samplePlan('goal');delete inherited.version;Object.setPrototypeOf(inherited,{version:1});assert.throws(()=>validatePlan(inherited,'goal'),/invalid/)
})
test('all goal types and flexible habit targets remain measurable without inventing progress',()=>{
 const p=samplePlan('goal');p.goal.kind='numerical';p.goal.target_value=2000;p.goal.unit='USD';assert.ok(validatePlan(p,'goal'))
 p.goal.kind='consistency';p.goal.target_value=4;assert.ok(validatePlan(p,'goal'));p.goal.target_value=8;assert.throws(()=>validatePlan(p,'goal'),/target/)
 p.goal.target_value=4;p.habits[0].sessions_per_week=7;assert.throws(()=>validatePlan(p,'goal'),/habit/)
 p.habits[0].sessions_per_week=3;p.habits[0].kind='boolean';p.habits[0].target=1;p.habits[0].unit=null;assert.ok(validatePlan(p,'goal'))
})
function serviceFixture(key,plan=samplePlan('goal')){
 const calls=[],saved=[],owner=randomUUID(),attempt=randomUUID(),request=randomUUID(),conversation=randomUUID()
 const proposal={id:randomUUID(),message_id:randomUUID(),payload:plan,kind:'goal',status:'pending',version:1,mode:key?'live':'demo'}
 const fetcher=async(url,init={})=>{
  calls.push({url,init});if(url.endsWith('/auth/v1/user'))return Response.json({id:owner})
  if(url.endsWith('ai_context_bundle'))return Response.json({options:defaultContext(),context:{as_of:'2026-11-22',journal:'PRIVATE_JOURNAL'},history:[]})
  if(url.endsWith('begin_ai_request'))return Response.json({attempt_id:attempt})
  if(url.endsWith('finish_ai_generation')){saved.push(JSON.parse(init.body));return Response.json(proposal)}
  if(url.endsWith('finish_ai_request'))return Response.json({status:'error'})
  if(url.includes('api.openai.com'))return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(plan)}]}],usage:{input_tokens:1,output_tokens:1}})
  throw Error('Unexpected '+url)
 }
 const config={url:'https://db.example.test',publishableKey:'public-test',adminKey:'server-test',providerKey:key,origins:['http://localhost:5173'],fetch:fetcher}
 const req=()=>new Request('https://edge.example.test',{method:'POST',headers:{Authorization:'Bearer verified-test-token','Content-Type':'application/json'},body:JSON.stringify({operation:'generate',kind:'goal',conversation_id:conversation,request_id:request,content:'Help me learn'})})
 return{calls,saved,proposal,config,req}
}
test('no-provider generation saves only a labeled proposal with zero model or planner calls',async()=>{
 const f=serviceFixture();const response=await createAIHandler(f.config)(f.req());assert.equal(response.status,200);assert.equal((await response.json()).proposal.mode,'demo');assert.equal(f.saved.length,1)
 assert.equal(f.calls.some(c=>c.url.includes('api.openai.com')||c.url.includes('mutate_')),false)
})
test('live generation requests strict structured output, excludes private context and creates only a draft',async()=>{
 const f=serviceFixture('provider-test');assert.equal((await createAIHandler(f.config)(f.req())).status,200)
 const body=JSON.parse(f.calls.find(c=>c.url.includes('api.openai.com')).init.body);assert.equal(body.text.format.strict,true);assert.deepEqual(body.text.format.schema,PLAN_SCHEMA);assert.equal(body.store,false);assert.equal(body.stream,false);assert.equal(body.max_output_tokens,6000);assert.equal(JSON.stringify(body).includes('PRIVATE_JOURNAL'),false);assert.equal(f.saved[0].p_plan.goal.title,f.proposal.payload.goal.title)
})
test('malformed model output is retryable and cannot finalize a proposal or mutate records',async()=>{
 const p=samplePlan('goal');p.tasks[0].milestone_key='missing';const f=serviceFixture('provider-test',p)
 const response=await createAIHandler(f.config)(f.req());assert.equal(response.status,503);assert.equal(f.saved.length,0);assert.equal(f.calls.some(c=>c.url.endsWith('finish_ai_request')),true);assert.ok((await response.json()).error.includes('No planner records'))
})
test('generation requires authentication and rejects unknown action or oversized input',async()=>{
 const f=serviceFixture();const req=f.req();req.headers.delete('Authorization');assert.equal((await createAIHandler(f.config)(req)).status,401);assert.equal(f.saved.length,0)
 const r=f.req();const b=await r.json();b.content='x'.repeat(3601);assert.equal((await createAIHandler(f.config)(new Request(r.url,{method:'POST',headers:r.headers,body:JSON.stringify(b)}))).status,400)
})
test('completed generation retry retrieves its saved proposal without another model call',async()=>{
 const f=serviceFixture('provider-test'),original=f.config.fetch
 f.config.fetch=async(url,init)=>url.endsWith('begin_ai_request')?Response.json({cached:{id:f.proposal.message_id}}):url.endsWith('ai_proposal_records')?Response.json([f.proposal]):original(url,init)
 const response=await createAIHandler(f.config)(f.req());assert.equal(response.status,200);assert.equal((await response.json()).proposal.id,f.proposal.id);assert.equal(f.calls.some(c=>c.url.includes('api.openai.com')),false);assert.equal(f.saved.length,0)
})
test('generation excludes prior chat even when a conversation allows it and honors cancellation',async()=>{
 const f=serviceFixture('provider-test'),original=f.config.fetch
 f.config.fetch=async(url,init)=>url.endsWith('ai_context_bundle')?Response.json({options:defaultContext(),context:{as_of:'2026-11-22'},history:[{role:'user',status:'complete',mode:'live',content:'PRIOR_PRIVATE_CHAT',request_id:randomUUID(),context_options:{}}]}):original(url,init)
 assert.equal((await createAIHandler(f.config)(f.req())).status,200);const body=JSON.parse(f.calls.find(c=>c.url.includes('api.openai.com')).init.body);assert.equal(JSON.stringify(body).includes('PRIOR_PRIVATE_CHAT'),false)
 const stopped=serviceFixture('provider-test'),controller=new AbortController();controller.abort();const request=new Request(stopped.req(),{signal:controller.signal});assert.equal((await createAIHandler(stopped.config)(request)).status,503);assert.equal(stopped.calls.some(c=>c.url.includes('api.openai.com')),false);assert.equal(stopped.saved.length,0)
})
test('refused, incomplete, oversized and failed provider responses leave no saved draft',async()=>{
 for(const response of [Response.json({status:'completed',output:[{content:[{type:'refusal',refusal:'Cannot generate'}]}]}),Response.json({status:'incomplete',output:[]}),new Response('x'.repeat(90001)),Response.json({error:'PRIVATE_UPSTREAM_ERROR'},{status:503})]){
  const f=serviceFixture('provider-test'),original=f.config.fetch;f.config.fetch=(url,init)=>url.includes('api.openai.com')?Promise.resolve(response):original(url,init)
  const result=await createAIHandler(f.config)(f.req());assert.equal(result.status,503);assert.equal(f.saved.length,0);assert.equal(JSON.stringify(await result.json()).includes('PRIVATE_UPSTREAM_ERROR'),false)
 }
})
test('generation timeout aborts the provider and leaves a retryable request without a proposal',async()=>{
 const f=serviceFixture('provider-test'),original=f.config.fetch;f.config.timeoutMs=5
 f.config.fetch=(url,init)=>url.includes('api.openai.com')?new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true})):original(url,init)
 assert.equal((await createAIHandler(f.config)(f.req())).status,503);assert.equal(f.saved.length,0);const failure=f.calls.find(c=>c.url.endsWith('finish_ai_request'));assert.equal(JSON.parse(failure.init.body).p_error,'cancelled')
})
test('generation database approval is atomic, versioned, owner-scoped and idempotent',async suite=>{
 const db=new PGlite(),alice=randomUUID(),blair=randomUUID(),conversation=randomUUID()
 const owner=id=>db.exec(`set role authenticated;set request.jwt.claim.sub='${id}'`)
 const rpc=async(name,args={})=>{const keys=Object.keys(args);return(await db.query(`select public.${name}(${keys.map((k,i)=>`${k}=>$${i+1}`).join(',')})as data`,Object.values(args).map(v=>v!==null&&typeof v==='object'?JSON.stringify(v):v))).rows[0].data}
 const count=async table=>(await db.query(`select count(*)::int n from public.${table}`)).rows[0].n
 async function draft(kind,plan=samplePlan(kind)){
  await db.exec('reset role');await db.query('delete from public.ai_usage where user_id=$1',[alice]);await db.exec("set role service_role;set request.jwt.claim.sub=''")
  const req=randomUUID(),begin=await rpc('begin_ai_request',{p_owner:alice,p_conversation:conversation,p_request:req,p_content:`Generate ${kind}`,p_options:defaultContext(),p_mode:'demo'})
  const result=await rpc('finish_ai_generation',{p_owner:alice,p_request:req,p_attempt:begin.attempt_id,p_kind:kind,p_plan:plan,p_mode:'demo'});await owner(alice);return result
 }
 const change=(p,action,payload=null)=>rpc('change_ai_proposal',{p_id:p.id,p_version:p.version,p_action:action,p_payload:payload})
 let applied,routine
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;insert into auth.users values('${alice}'),('${blair}');`)
  for(const file of(await readdir(new URL('../supabase/migrations/',import.meta.url))).sort())await db.exec(await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'))
  for(const id of[alice,blair]){await owner(id);await db.query("select public.finish_onboarding('Casey','','','','','Pacific/Auckland','light','','')")}
  await owner(alice);await rpc('create_ai_conversation',{p_id:conversation})
  await suite.test('SQL and service share the exact schema; draft generation has no planner writes',async()=>{
   const p=await draft('goal');assert.equal(await count('goals'),0);assert.equal(await count('tasks'),0);assert.equal(await count('routines'),0)
   await db.exec('reset role');assert.deepEqual((await db.query('select public.ai_plan_schema() s')).rows[0].s,PLAN_SCHEMA);await owner(alice)
   const rows=await rpc('ai_proposal_records');assert.equal(rows[0].id,p.id)
  })
  await suite.test('edited selection atomically creates linked canonical records; repeat approval returns same IDs',async()=>{
   const p=await draft('goal'),plan=p.payload;plan.goal.title='Edited learning outcome';plan.milestones[0].include=false;plan.tasks[1].include=false;plan.routines[0].use_short_version=true
   const edited=await change(p,'edit',plan);await assert.rejects(change(p,'approve',plan),/changed/)
   applied=await change(edited,'approve',plan);assert.equal(applied.status,'applied');assert.equal(applied.result.task_ids.length,1);assert.equal(applied.result.habit_ids.length,1);assert.deepEqual((await change(edited,'approve',plan)).result,applied.result)
   const goals=await rpc('goal_records'),g=goals.find(g=>g.id===applied.result.goal_id);assert.equal(g.title,'Edited learning outcome');assert.equal(g.completed_at,null);assert.equal(g.milestones.length,1);assert.equal(g.habit_ids[0],applied.result.habit_ids[0]);assert.equal(g.routine_ids[0],applied.result.routine_ids[0])
   const task=(await rpc('task_records'))[0];assert.equal(task.goal_id,g.id);assert.equal(task.milestone_id,null);assert.equal(task.completed_at,null)
   const r=(await rpc('routine_records')).definitions[0];assert.equal(r.steps.length,1);assert.equal(r.estimated_minutes,5)
  })
  await suite.test('forged payloads and invalid references roll back all records',async()=>{
   const p=await draft('goal'),before=[await count('goals'),await count('habits'),await count('routines'),await count('tasks')]
   const invalid=structuredClone(p.payload);invalid.tasks[0].milestone_key='foreign';await assert.rejects(change(p,'approve',invalid),/milestone/)
   await assert.rejects(rpc('change_ai_proposal',{p_id:p.id,p_version:null,p_action:'approve',p_payload:p.payload}),/valid proposal action/)
   await assert.rejects(rpc('change_ai_proposal',{p_id:p.id,p_version:p.version,p_action:null,p_payload:p.payload}),/valid proposal action/)
   const forged=structuredClone(p.payload);forged.goal.id=applied.result.goal_id;await assert.rejects(change(p,'approve',forged),/Invalid/)
   const prototypeNamed=structuredClone(p.payload);prototypeNamed.goal.constructor='Undeclared field';await assert.rejects(change(p,'approve',prototypeNamed),/Invalid/)
   const late=structuredClone(p.payload);late.routines[0].busy_steps=[];late.routines[0].steps[0].estimated_minutes=1440;late.routines[0].steps[1].estimated_minutes=1440;late.routines[0].use_short_version=true;await assert.rejects(change(p,'approve',late),/shorter/)
   assert.deepEqual([await count('goals'),await count('habits'),await count('routines'),await count('tasks')],before);assert.equal((await rpc('ai_proposal_records')).find(row=>row.id===p.id).status,'pending')
  })
  await suite.test('day-specific routine creates account-timezone checklists without duplicates',async()=>{
   const local=(await db.query('select extract(dow from public.goal_today())::int weekday,public.goal_today()::text today')).rows[0],days=[local.weekday,(local.weekday+2)%7]
   const p=samplePlan('routine');p.routines[0].scheduled_days=days;p.routines[0].busy_steps=[];p.routines[0].steps=[{title:'Wash day',instructions:'Use your label instructions.',estimated_minutes:20,scheduled_days:[days[0]]},{title:'Refresh day',instructions:'A short refresh.',estimated_minutes:5,scheduled_days:[days[1]]}]
   routine=await change(await draft('routine',p),'approve',p);const records=await rpc('routine_records'),r=records.definitions.find(r=>r.id===routine.result.routine_ids[0]);assert.deepEqual([...r.scheduled_days].sort(),[...days].sort());assert.deepEqual(r.steps.map(s=>s.title),['Wash day','Refresh day'])
   const before=await count('routine_occurrences');await rpc('routine_records');assert.equal(await count('routine_occurrences'),before)
   const occurrences=(await rpc('routine_records')).occurrences.filter(o=>o.routine_id===r.id);assert.equal(occurrences.length,1);assert.equal(occurrences[0].timezone,'Pacific/Auckland');assert.equal(occurrences[0].occurrence_date,local.today);assert.deepEqual(occurrences[0].steps.map(s=>s.title),['Wash day'])
  })
  await suite.test('a database failure after habit creation rolls back the entire approval',async()=>{
   const p=await draft('goal');p.payload.routines[0].title='Rollback this routine'
   const before=[await count('goals'),await count('habits'),await count('routines'),await count('tasks')]
   await db.exec("reset role;create function public.test_plan_failure()returns trigger language plpgsql as $$begin if new.title='Rollback this routine'then raise exception 'Injected save failure';end if;return new;end;$$;create trigger test_plan_failure before insert on public.routines for each row execute function public.test_plan_failure();")
   await owner(alice)
   try{await assert.rejects(change(p,'approve',p.payload),/Injected save failure/);assert.deepEqual([await count('goals'),await count('habits'),await count('routines'),await count('tasks')],before);assert.equal((await rpc('ai_proposal_records')).find(row=>row.id===p.id).status,'pending')}
   finally{await db.exec('reset role;drop trigger test_plan_failure on public.routines;drop function public.test_plan_failure()');await owner(alice)}
  })
  await suite.test('rejection creates no records and cannot later be approved',async()=>{
   const p=await draft('routine'),before=await count('routines'),rejected=await change(p,'reject');assert.equal(rejected.status,'dismissed');await assert.rejects(change(rejected,'approve'),/no longer pending/);assert.equal(await count('routines'),before)
  })
  await suite.test('other accounts and anonymous callers cannot read or approve another proposal',async()=>{
   await owner(blair);assert.deepEqual(await rpc('ai_proposal_records'),[]);await assert.rejects(change(applied,'undo'),/unavailable/)
   await assert.rejects(rpc('finish_ai_generation',{p_owner:alice,p_request:randomUUID(),p_attempt:randomUUID(),p_kind:'goal',p_plan:samplePlan('goal'),p_mode:'demo'}),/permission denied/)
   await db.exec("set role anon;set request.jwt.claim.sub=''");await assert.rejects(change(applied,'undo'),/permission denied/);await owner(alice)
  })
  await suite.test('undo archives only created untouched records and is idempotent',async()=>{
   const undone=await change(applied,'undo');assert.equal(undone.status,'undone');assert.equal((await change(applied,'undo')).status,'undone');await assert.rejects(change(undone,'approve'),/no longer pending/)
   const goals=await rpc('goal_records');assert.ok(goals.find(g=>g.id===applied.result.goal_id).archived_at);assert.ok((await rpc('task_records')).find(t=>t.id===applied.result.task_ids[0]).archived_at)
   const r=(await rpc('routine_records')).definitions.find(r=>r.id===routine.result.routine_ids[0]);assert.equal(r.archived_at,null)
  })
  await suite.test('undo rejects changed records and preserves unrelated user work',async()=>{
   const r=(await rpc('routine_records')).definitions.find(r=>r.id===routine.result.routine_ids[0]);await rpc('mutate_routine',{p_action:'save',p_routine:{...r,title:'User edited routine'}})
   await assert.rejects(change(routine,'undo'),/changed/);assert.equal((await rpc('routine_records')).definitions.find(i=>i.id===r.id).title,'User edited routine')
  })
  await suite.test('generated numerical and consistency goals use canonical zero starting progress',async()=>{
   for(const kind of['numerical','consistency']){const p=samplePlan('goal');p.goal.kind=kind;p.goal.target_value=kind==='numerical'?2000:4;p.goal.unit=kind==='numerical'?'USD':'days per week';p.tasks=[];p.milestones=[];p.habits=[];p.routines=[];const created=await change(await draft('goal',p),'approve',p);const g=(await rpc('goal_records')).find(g=>g.id===created.result.goal_id);assert.equal(g.kind,kind);assert.equal(g.current_value,0);assert.equal(g.completed_at,null);assert.equal(g.target_value,p.goal.target_value)}
  })
  await suite.test('deleting generation chat removes its proposal history but preserves canonical planner records',async()=>{
   const before=[await count('goals'),await count('habits'),await count('routines'),await count('tasks')];await rpc('delete_ai_conversation',{p_id:conversation});assert.deepEqual(await rpc('ai_proposal_records'),[]);assert.deepEqual([await count('goals'),await count('habits'),await count('routines'),await count('tasks')],before)
  })
 }finally{await db.close()}
})
