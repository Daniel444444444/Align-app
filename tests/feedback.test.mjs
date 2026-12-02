import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import ts from 'typescript'
import { feedbackURL, feedbackServiceURL, schedulingServiceURL, plansURL, wellnessServiceURL } from './ai-modules.mjs'
const f = await import(feedbackURL), {feedbackResponse} = await import(feedbackServiceURL)
const empty = () => ({today:'2026-11-30',timezone:'America/Los_Angeles',from:'2026-11-23',to:'2026-11-29',tasks:[],routines:[],habits:[],goals:[],deadlines:[]})
const request = changes => ({operation:'feedback',conversation_id:randomUUID(),request_id:randomUUID(),week:'2026-11-23',question:f.reviewQuestions[3],use_ai:false,settings_version:0,...changes})
const habitDays = (changes={}) => Array.from({length:7},(_,i)=>({id:'habit',title:'Exercise',date:'2026-11-'+(23+i),active:true,scheduled:i<5,complete:i<4,frequency:'weekly',quota:4,...changes}))
const modules = new Map()
async function domainURL(name) {
 if(modules.has(name))return modules.get(name)
 let code=ts.transpileModule(await readFile(new URL('../src/lib/'+name+'.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText
 code=code.replace(/(['"])@js-temporal\/polyfill\1/g,JSON.stringify(import.meta.resolve('@js-temporal/polyfill')))
 for(const[,dep]of code.matchAll(/from ['"]\.\/([^'"]+)['"]/g))code=code.replaceAll(`'./${dep}'`,JSON.stringify(await domainURL(dep)))
 const url='data:text/javascript;base64,'+Buffer.from(code).toString('base64');modules.set(name,url);return url
}
const {buildAnalytics}=await import(await domainURL('analytics'))
const {mergeFeedbackPreferences}=await import(await domainURL('feedback-preferences'))

test('empty reviews use null rates and do not invent inactivity causes',()=>{
 const s=f.summarizeFeedback(empty());assert.equal(s.routines.percent,null);assert.equal(s.habits.percent,null);assert.equal(s.tasks.length,0);assert.ok(s.support[0].includes('Missing records do not prove'));assert.equal(f.defaultFeedbackSettings().proactive,false);assert.equal(f.defaultFeedbackSettings().share_analytics,false)
})
test('canonical refresh preserves unsaved privacy edits while adopting unedited fields and the latest version',()=>{
 const previous={...f.defaultFeedbackSettings(),share_analytics:true,version:3},draft={...previous,share_analytics:false,daily:false},canonical={...previous,weekly:false,version:4}
 const merged=mergeFeedbackPreferences(draft,previous,canonical)
 assert.equal(merged.share_analytics,false);assert.equal(merged.daily,false);assert.equal(merged.weekly,false);assert.equal(merged.version,4)
 assert.equal(canonical.share_analytics,true);assert.equal(previous.daily,true)
 assert.deepEqual(mergeFeedbackPreferences(previous,previous,canonical),canonical)
 assert.deepEqual(mergeFeedbackPreferences(merged,canonical,{...canonical,version:5}),{...merged,version:5})
 assert.deepEqual(mergeFeedbackPreferences(null,null,canonical),canonical)
 assert.deepEqual(mergeFeedbackPreferences(merged,canonical,previous),merged)
})
test('weekly habit quotas, rest days and custom finished days use actual effective states',()=>{
 const facts=empty();facts.habits=habitDays();let s=f.summarizeFeedback(facts);assert.equal(s.habits.done,4);assert.equal(s.habits.total,4);assert.equal(s.habits.percent,100)
 facts.habits=habitDays({frequency:'custom'});s=f.summarizeFeedback(facts);assert.equal(s.habits.total,5);assert.equal(s.habits.done,4);assert.equal(s.habits.percent,80)
 facts.habits=habitDays({active:false,scheduled:false,complete:false});assert.equal(f.summarizeFeedback(facts).habits.percent,null)
})
test('today and unfinished weeks are observations rather than finished-period failures',()=>{
 const facts=empty();facts.today='2026-11-26';facts.to=facts.today;facts.habits=habitDays().slice(0,4);const s=f.summarizeFeedback(facts);assert.equal(s.partial,true);assert.equal(s.habits.total,0);assert.equal(s.habits.pending,4);assert.equal(s.habits.percent,null)
 facts.habits=habitDays({frequency:'daily'}).slice(0,4);assert.equal(f.summarizeFeedback(facts).habits.total,3)
})
test('routine rates exclude skipped snapshots and do not fabricate absent dates',()=>{
 const facts=empty();facts.routines=[{id:'r',title:'Study',date:'2026-11-23',time:'19:00',done:1,total:2,skipped:false,complete:false},{id:'r',title:'Study',date:'2026-11-24',time:'19:00',done:1,total:2,skipped:true,complete:false}];const s=f.summarizeFeedback(facts);assert.equal(s.routines.percent,50);assert.equal(s.routines.total,2);assert.equal(s.routines.skipped,1);assert.equal(s.support.some(x=>x.includes('3 saved')),false)
})
test('repeated evening misses suggest an experiment without claiming causation',()=>{
 const facts=empty();facts.routines=Array.from({length:3},(_,i)=>({id:'r',title:'Evening study',date:'2026-11-'+(23+i),time:'19:00',done:0,total:2,skipped:false,complete:false}));const s=f.summarizeFeedback(facts);assert.ok(s.adjustments.some(x=>x.includes('earlier time')));assert.ok(s.support.some(x=>x.includes('not a cause')))
})
test('milestones achieved require an actual in-range explicit check; goal snapshots remain current',()=>{
 const facts=empty();facts.goals=[{id:'g',title:'Internship',kind:'milestone',current:2,target:2,achieved:false,milestones:[{id:'m',title:'Preparation',percent:100,completed_on:null},{id:'m2',title:'Confirmed',percent:100,completed_on:'2026-11-24'}]}];const s=f.summarizeFeedback(facts);assert.equal(s.milestones.length,1);assert.equal(s.goals[0].achieved,false);assert.ok(s.evidence.at(-1).text.includes('not historical'))
})
test('review request and structured model evidence reject invalid input',()=>{
 assert.throws(()=>f.validateFeedbackRequest(request({week:'2026-02-30'})));assert.throws(()=>f.validateFeedbackRequest({...request(),user_id:randomUUID()}));assert.throws(()=>f.validateFeedbackOutput({insights:[{evidence_key:'invented',text:'Made up'}]},f.summarizeFeedback(empty())));assert.throws(()=>f.validateFeedbackOutput({insights:[{evidence_key:'tasks',text:'ok'}],constructor:1},f.summarizeFeedback(empty())));assert.equal(f.weekStart('2026-11-29'),'2026-11-23')
})
test('all reflection questions work in rules mode using actual evidence',()=>{
 for(const q of f.reviewQuestions){const insights=f.rulesFeedback(f.summarizeFeedback(empty()),q);assert.ok(insights.length);assert.ok(insights.every(i=>f.summarizeFeedback(empty()).evidence.some(e=>e.key===i.evidence_key)))}
})

function apiFixture(changes={}) {
 const calls=[],prefs=f.defaultFeedbackSettings(),facts=empty()
 const api={userId:randomUUID(),headers:{},model:'test',fetcher:()=>{throw Error('No provider expected')},rpc:async(name,args)=>{calls.push({name,args});if(name==='feedback_preferences')return prefs;if(name==='feedback_context')return facts;if(name==='begin_ai_request')return{attempt_id:randomUUID()};if(name==='finish_feedback')return{id:randomUUID(),summary:args.p_summary,mode:args.p_mode,insights:args.p_insights};if(name==='finish_ai_request')return{};throw Error(name)},...changes};return{api,calls,prefs,facts}
}
test('rules feedback saves a reflection, makes zero provider/planner calls',async()=>{
 const {api,calls}=apiFixture();const r=await feedbackResponse(new Request('https://example.test'),request(),api);assert.equal(r.status,200);assert.equal((await r.json()).report.mode,'demo');assert.equal(calls.filter(c=>c.name==='finish_feedback').length,1);assert.equal(calls.some(c=>/mutate|change_.*proposal/.test(c.name)),false)
})
test('live feedback requires saved opt-in and uses bounded evidence, not private fields',async()=>{
 const fixture=apiFixture({providerKey:'fixture'}),requests=[];fixture.facts.private_notes='NEVER_SHARE';fixture.facts.goals=[{id:'g',title:'Authorized title',kind:'numerical',current:100,target:200,achieved:false,milestones:[]}]
 fixture.api.fetcher=async(url,init)=>{requests.push(JSON.parse(init.body));return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({insights:[{evidence_key:'tasks',text:'The available records are limited.'}]})}]}]})}
 let r=await feedbackResponse(new Request('https://example.test'),request({use_ai:true}),fixture.api);assert.equal(r.status,400);assert.equal(requests.length,0)
 fixture.prefs.share_analytics=true;r=await feedbackResponse(new Request('https://example.test'),request({use_ai:true}),fixture.api);assert.equal(r.status,200);assert.equal(requests[0].store,false);assert.equal(requests[0].text.format.strict,true);assert.equal(JSON.stringify(requests[0]).includes('NEVER_SHARE'),false);assert.ok(JSON.stringify(requests[0]).includes('Authorized title'))
 const spec=await readFile(new URL('../PRODUCT_SPEC.md',import.meta.url),'utf8');assert.ok(spec.replaceAll('\r\n','\n').includes(f.FEEDBACK_INSTRUCTIONS))
})
test('malformed or invented evidence from provider fails safely without saved reflection',async()=>{
 const {api,calls,prefs}=apiFixture({providerKey:'fixture',fetcher:async()=>Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({insights:[{evidence_key:'fiction',text:'Unsupported'}]})}]}]})});prefs.share_analytics=true;const r=await feedbackResponse(new Request('https://example.test'),request({use_ai:true}),api);assert.equal(r.status,503);assert.equal(calls.some(c=>c.name==='finish_feedback'),false);assert.equal(calls.some(c=>c.name==='finish_ai_request'),true)
})
test('completed retry returns saved reflection without another provider call',async()=>{
 const report={id:randomUUID(),message_id:randomUUID()},fixture=apiFixture();const original=fixture.api.rpc;fixture.api.rpc=async(name,args)=>name==='begin_ai_request'?{cached:{id:report.message_id}}:name==='feedback_report_records'?[report]:original(name,args);const r=await feedbackResponse(new Request('https://example.test'),request(),fixture.api);assert.equal(r.status,200);assert.equal((await r.json()).report.id,report.id);assert.equal(fixture.calls.some(c=>c.name==='finish_feedback'),false)
})
test('stale settings and rate limits preserve safe errors without new records',async()=>{
 let fixture=apiFixture();let r=await feedbackResponse(new Request('https://example.test'),request({settings_version:2}),fixture.api);assert.equal(r.status,400);assert.match((await r.json()).error,/settings changed/)
 fixture=apiFixture();const original=fixture.api.rpc;fixture.api.rpc=(name,args)=>{if(name==='begin_ai_request')throw Object.assign(Error('Message limit reached.'),{status:429});return original(name,args)};r=await feedbackResponse(new Request('https://example.test'),request(),fixture.api);assert.equal(r.status,429)
})
test('normal Edge entry authenticates feedback and uses caller JWT for evidence and server credentials only for finalization',async()=>{
 const uri=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64'),compile=s=>ts.transpileModule(s,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText
 const core=uri(compile(await readFile(new URL('../supabase/functions/_shared/ai-core.ts',import.meta.url),'utf8')))
 const source=compile(await readFile(new URL('../supabase/functions/_shared/ai-service.ts',import.meta.url),'utf8')).replaceAll("'./ai-core.ts'",JSON.stringify(core)).replaceAll("'./ai-plans.ts'",JSON.stringify(plansURL)).replaceAll("'./scheduling-service.ts'",JSON.stringify(schedulingServiceURL)).replaceAll("'./feedback-service.ts'",JSON.stringify(feedbackServiceURL)).replaceAll("'./wellness-service.ts'",JSON.stringify(wellnessServiceURL))
 const {createAIHandler}=await import(uri(source)),owner=randomUUID(),calls=[]
 const handler=createAIHandler({url:'https://backend.test',publishableKey:'public-fixture',adminKey:'sb_secret_fixture',origins:['https://align.test'],fetch:async(url,init)=>{calls.push({url,init});if(url.endsWith('/auth/v1/user'))return Response.json({id:owner});const name=url.split('/').at(-1),args=JSON.parse(init.body);if(name==='feedback_preferences')return Response.json(f.defaultFeedbackSettings());if(name==='feedback_context')return Response.json(empty());if(name==='begin_ai_request')return Response.json({attempt_id:randomUUID()});if(name==='finish_feedback')return Response.json({id:randomUUID(),mode:args.p_mode,summary:args.p_summary,insights:args.p_insights});throw Error(name)}})
 const body=JSON.stringify(request()),headers={'Content-Type':'application/json',Origin:'https://align.test'}
 assert.equal((await handler(new Request('https://edge.test',{method:'POST',headers,body}))).status,401)
 const result=await handler(new Request('https://edge.test',{method:'POST',headers:{...headers,Authorization:'Bearer user-fixture'},body}));assert.equal(result.status,200)
 const context=calls.find(c=>c.url.endsWith('/feedback_context')),finish=calls.find(c=>c.url.endsWith('/finish_feedback'))
 assert.equal(context.init.headers.Authorization,'Bearer user-fixture');assert.equal(context.init.headers.apikey,'public-fixture');assert.equal(finish.init.headers.apikey,'sb_secret_fixture');assert.equal(finish.init.headers.Authorization,undefined);assert.equal(JSON.parse(finish.init.body).p_owner,owner)
})

test('feedback database whitelists records, persists preferences, isolates accounts and prevents unsafe finalization',async suite=>{
 const db=new PGlite(),alice=randomUUID(),bob=randomUUID(),convo=randomUUID();let prefs,ctx,req,attempt,summary
 const owner=id=>db.exec(`set role authenticated;set request.jwt.claim.sub='${id}'`)
 const rpc=async(name,args={})=>{const keys=Object.keys(args);return(await db.query(`select public.${name}(${keys.map((k,i)=>`${k}=>$${i+1}`).join(',')})as data`,Object.values(args).map(v=>v!==null&&typeof v==='object'?JSON.stringify(v):v))).rows[0].data}
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;insert into auth.users values('${alice}'),('${bob}');`)
  for(const file of(await readdir(new URL('../supabase/migrations/',import.meta.url))).sort())await db.exec(await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'))
  for(const id of[alice,bob]){await owner(id);await db.query("select public.finish_onboarding('Casey','','','','','America/Los_Angeles','light','','')")}
  await owner(bob);await db.query("insert into public.tasks(user_id,title)values($1,'FOREIGN_TASK')",[bob]);await owner(alice)
  const today=(await db.query('select public.goal_today()::text as d')).rows[0].d,week=f.weekStart(today)
  await suite.test('preferences default off, validate types/versions and persist',async()=>{prefs=await rpc('feedback_preferences');assert.equal(prefs.proactive,false);prefs=await rpc('save_feedback_preferences',{p_settings:{...prefs,proactive:true}});assert.equal((await rpc('feedback_preferences')).proactive,true);await assert.rejects(rpc('save_feedback_preferences',{p_settings:{...prefs,version:0}}),/changed/);await assert.rejects(rpc('save_feedback_preferences',{p_settings:{...prefs,daily:'yes'}}),/Invalid/);await assert.rejects(db.exec("update public.feedback_settings set share_analytics=true"),/permission denied/)})
  await suite.test('canonical context includes own task facts and excludes descriptions/foreign records',async()=>{const task=randomUUID();await rpc('mutate_task',{p_action:'save',p_task:{id:task,title:'Actual completion',description:'PRIVATE_DESCRIPTION',due_date:today,priority:'Medium',steps:[],version:null}});let t=(await rpc('task_records')).find(t=>t.id===task);await rpc('mutate_task',{p_action:'complete',p_task:t,p_completed:true});ctx=await rpc('feedback_context',{p_week:week});assert.equal(ctx.tasks.length,1);assert.equal(ctx.tasks[0].known,true);assert.equal(JSON.stringify(ctx).includes('PRIVATE_DESCRIPTION'),false);assert.equal(JSON.stringify(ctx).includes('FOREIGN_TASK'),false);summary=f.summarizeFeedback(ctx);await assert.rejects(rpc('feedback_context',{p_week:'2026-01-01'}),/Monday-start/);await rpc('create_ai_conversation',{p_id:convo});await rpc('save_ai_privacy',{p_id:convo,p_options:{preferences:false,tasks:false,calendar:false,routines:false,habits:false,goals:false,history:false}})})
  await suite.test('SQL review facts match canonical Analytics and all goal types on known historical records',async()=>{
   const prior=new Date(week+'T12:00:00Z');prior.setUTCDate(prior.getUTCDate()-7);const from=prior.toISOString().slice(0,10),weekly=randomUUID(),custom=randomUUID(),routine=randomUUID(),step=randomUUID(),goal=randomUUID(),numeric=randomUUID(),consistency=randomUUID(),milestone=randomUUID()
   await db.query("insert into public.habits(id,user_id,title,frequency,sessions_per_week,scheduled_days,starts_on)values($1,$2,'Weekly workouts','weekly',4,'{1,2,3,4,5}',$3),($4,$2,'Reading','custom',null,'{1,3,5}',$3)",[weekly,alice,from,custom])
   await db.query("insert into public.habit_revisions select user_id,id,starts_on,to_jsonb(h)-'user_id' from public.habits h where user_id=$1",[alice])
   for(let i=0;i<4;i++){const d=new Date(from+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+i);await db.query('insert into public.habit_logs(user_id,habit_id,log_date,value)values($1,$2,$3,1)',[alice,weekly,d.toISOString().slice(0,10)])}
   await db.query('insert into public.habit_logs(user_id,habit_id,log_date,value)values($1,$2,$3,1)',[alice,custom,from])
   await db.query("insert into public.routines(id,user_id,title)values($1,$2,'Evening routine')",[routine,alice])
   const definition={id:routine,title:'Evening routine',category:'Study',preferred_time:'19:00',steps:[{id:step,title:'Read',position:0,scheduled_days:[0,1,2,3,4,5,6],habit_id:null}]}
   for(let i=0;i<3;i++){const d=new Date(from+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+i);const occurrence=randomUUID(),date=d.toISOString().slice(0,10);await db.query('insert into public.routine_occurrences(id,user_id,routine_id,occurrence_date,definition,timezone,completed_at)values($1,$2,$3,$4,$5,\'America/Los_Angeles\',$6)',[occurrence,alice,routine,date,JSON.stringify(definition),i===0?date+'T20:00:00Z':null]);if(i===0)await db.query('insert into public.routine_step_logs(user_id,routine_id,occurrence_id,snapshot_step_id,step_snapshot)values($1,$2,$3,$4,$5)',[alice,routine,occurrence,step,JSON.stringify(definition.steps[0])])}
   await db.query("insert into public.goals(id,user_id,title,kind,target_value,starts_on)values($1,$2,'Preparation','milestone',null,$3),($4,$2,'Savings','numerical',2000,$3),($5,$2,'Consistency','consistency',4,$3)",[goal,alice,from,numeric,consistency])
   await db.query("insert into public.milestones(id,user_id,goal_id,title,completed_at)values($1,$2,$3,'Confirmed milestone',$4)",[milestone,alice,goal,from+'T20:00:00Z'])
   await db.query('insert into public.goal_progress_logs(user_id,goal_id,value)values($1,$2,150)',[alice,numeric]);await db.query('insert into public.goal_habits(user_id,goal_id,habit_id)values($1,$2,$3)',[alice,consistency,weekly]);await db.query('insert into public.goal_routines(user_id,goal_id,routine_id)values($1,$2,$3)',[alice,consistency,routine])
   await db.query('insert into public.habit_logs(user_id,habit_id,log_date,value)values($1,$2,$3,1)',[alice,weekly,today])
   await db.query('insert into public.routine_occurrences(user_id,routine_id,occurrence_date,definition,timezone,completed_at)values($1,$2,$3,$4,\'America/Los_Angeles\',now())',[alice,routine,today,JSON.stringify(definition)])
   const facts=await rpc('feedback_context',{p_week:from}),review=f.summarizeFeedback(facts),h=await rpc('habit_records'),r=await rpc('routine_records')
   const workspace={preferences:{timezone:'America/Los_Angeles'},tasks:await rpc('task_records'),taskFacts:await rpc('analytics_task_records'),habits:h.habits,habitLogs:h.logs,habitRevisions:h.revisions,routines:r.occurrences,goals:await rpc('goal_records')}
   const analytics=buildAnalytics(workspace,{from,to:facts.to},facts.today)
   assert.deepEqual(review.routines.percent,analytics.routines.rate.percent);assert.deepEqual(review.habits.percent,analytics.habitRate.percent);assert.equal(review.milestones.length,1)
   for(const g of review.goals){const match=analytics.goals.find(x=>x.goal.id===g.id);assert.equal(g.current,match.summary.current);assert.equal(g.target,match.summary.target);assert.equal(g.achieved,false)}
   assert.equal(review.goals.find(g=>g.id===numeric).current,150);assert.equal(review.goals.find(g=>g.id===consistency).current,1);assert.equal(review.habits.rows.find(h=>h.id===weekly).done,4);summary=f.summarizeFeedback(await rpc('feedback_context',{p_week:week}))
  })
  async function begin(mode='demo'){await db.exec("reset role;set role service_role;set request.jwt.claim.sub=''");req=randomUUID();const b=await rpc('begin_ai_request',{p_owner:alice,p_conversation:convo,p_request:req,p_content:'Review '+req,p_options:{preferences:false,tasks:false,calendar:false,routines:false,habits:false,goals:false,history:false},p_mode:mode});attempt=b.attempt_id}
  const finish=(extra={})=>rpc('finish_feedback',{p_owner:alice,p_request:req,p_attempt:attempt,p_question:'What next?',p_mode:'demo',p_summary:summary,p_insights:f.rulesFeedback(summary,'What next?'),p_settings_version:prefs.version,...extra})
  await suite.test('server finalization saves owner-only history with no planner mutations',async()=>{await begin();const r=await finish();assert.equal(r.mode,'demo');await owner(alice);assert.equal((await rpc('feedback_report_records')).length,1);assert.equal((await rpc('task_records')).length,1);await assert.rejects(finish(),/permission denied/);await assert.rejects(db.query("insert into public.feedback_reports(user_id,message_id,question,mode,summary,insights)values($1,$2,'x','demo','{}','[]')",[alice,r.message_id]),/permission denied/)})
  await suite.test('revoked live sharing rejects finalization transactionally',async()=>{await owner(alice);prefs=await rpc('save_feedback_preferences',{p_settings:{...prefs,share_analytics:true}});await begin('live');const version=prefs.version;await owner(alice);prefs=await rpc('save_feedback_preferences',{p_settings:{...prefs,share_analytics:false}});await db.exec("reset role;set role service_role");await assert.rejects(finish({p_mode:'live',p_settings_version:version}),/permissions changed/);await rpc('finish_ai_request',{p_owner:alice,p_request:req,p_attempt:attempt,p_content:'',p_error:'cancelled'});await owner(alice);assert.equal((await rpc('feedback_report_records')).length,1)})
  await suite.test('other accounts and anonymous roles cannot see evidence or write review records',async()=>{await owner(bob);assert.equal((await rpc('feedback_report_records')).length,0);const other=await rpc('feedback_context',{p_week:week});assert.equal(other.tasks.length,0);assert.equal(JSON.stringify(other).includes('Actual completion'),false);await db.exec("set role anon;set request.jwt.claim.sub=''");await assert.rejects(rpc('feedback_context',{p_week:week}),/permission denied/);await assert.rejects(rpc('save_feedback_preferences',{p_settings:prefs}),/permission denied/)})
 }finally{await db.close()}
})
