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
const { buildAnalytics, analyticsRange, validateAnalyticsRange, completionFact, updateDemoTaskFacts, activityBuckets, numericalHistory, weeklyStatistics } = await import(await moduleURL('analytics'))
const { newHabit } = await import(await moduleURL('habits')), { newGoal, newMilestone } = await import(await moduleURL('goals')), { fromTemplate, snapshot } = await import(await moduleURL('routines'))
const base = () => ({ preferences: { timezone: 'America/Los_Angeles' }, tasks: [], taskFacts: [], habits: [], habitLogs: [], habitRevisions: [], routines: [], routineDefinitions: [], goals: [] })
const task = (changes = {}) => ({ id: randomUUID(), title: 'Saved task', category: 'School', completed_at: '2026-11-16T20:00:00Z', due_date: '2026-11-16', ...changes })
const range = { from: '2026-11-16', to: '2026-11-22' }, today = '2026-11-23'
test('focus analytics uses confirmed intervals while manual screen records retain missing-date semantics and structured export', () => {
 const w=base(),session={id:randomUUID(),kind:'focus',status:'completed',elapsed_seconds:60,completed_at:'2026-11-22T08:00:30Z',segments:[{start:'2026-11-22T07:59:30Z',end:'2026-11-22T08:00:30Z'}]}
 w.focus={sessions:[session,{...session,id:randomUUID(),kind:'short_break'},{...session,id:randomUUID(),status:'running'},{...session,id:randomUUID(),status:'cancelled'}],screen_days:[{log_date:'2026-11-20',minutes:120,distracting_minutes:30},{log_date:'2026-11-21',minutes:0,distracting_minutes:0}]}
 const data=buildAnalytics(w,range,today);assert.equal(data.focus.seconds,60);assert.equal(data.focus.daily.find(d=>d.date==='2026-11-21').seconds,30);assert.equal(data.focus.daily.find(d=>d.date==='2026-11-22').seconds,30);assert.equal(data.screenDays.length,2)
 const summary=weeklyStatistics(w,'2026-11-22');assert.equal(summary.schema_version,1);assert.equal(summary.future_metrics.focus_time.status,'available');assert.equal(summary.future_metrics.focus_time.value,1);assert.equal(summary.future_metrics.screen_time.status,'manual_only');assert.equal(summary.future_metrics.screen_time.value,120);assert.equal(summary.future_metrics.sleep.value,null)
})

test('empty and invalid analytics ranges do not fabricate percentages', () => {
  const d = buildAnalytics(base(), range, today)
  assert.equal(d.tasks.length, 0); assert.equal(d.onTime.percent, null); assert.equal(d.routines.rate.percent, null); assert.equal(d.habitRate.percent, null)
  assert.deepEqual(analyticsRange('week', '2026-11-20'), { from: '2026-11-16', to: '2026-11-20' })
  assert.deepEqual(analyticsRange('month', '2026-11-20'), { from: '2026-11-01', to: '2026-11-20' })
  assert.equal(validateAnalyticsRange({ from: '2026-11-16', to: '2026-12-01' }, '2026-11-20').to, '2026-11-20')
  assert.throws(() => validateAnalyticsRange({ from: '2026-12-01', to: '2026-12-02' }, today), /on or before today/)
  assert.throws(() => validateAnalyticsRange({ from: '2026-11-22', to: '2026-11-16' }, today), /Start date/)
  assert.throws(() => validateAnalyticsRange({ from: '2020-01-01', to: today }, today), /366/)
})
test('task analytics use captured deadlines, count distinct retained tasks and retract reopened/deleted facts', () => {
  const w = base(), ontime = task(), late = task({ due_date: '2026-11-15' }), legacy = task(), noDate = task({ due_date: null })
  w.tasks = [ontime,late,legacy,noDate]; w.taskFacts = [completionFact(ontime,w.preferences.timezone,true),completionFact(late,w.preferences.timezone,true),completionFact(legacy,w.preferences.timezone,false),completionFact(noDate,w.preferences.timezone,true)]
  late.due_date = '2026-12-01'; late.category = 'Changed later'
  let d = buildAnalytics(w,range,today); assert.equal(d.tasks.length,4); assert.equal(d.onTime.percent,50); assert.equal(d.unknownDeadlines,1); assert.equal(d.noDeadlines,1); assert.equal(d.categories[0].category,'School')
  ontime.completed_at = null; d = buildAnalytics(w,range,today); assert.equal(d.tasks.length,3); assert.equal(d.onTime.percent,0)
  w.tasks = []; assert.equal(buildAnalytics(w,range,today).tasks.length,0)
})
test('completion snapshots keep original local dates across timezone changes and demo metadata edits', () => {
  const w = base(), t = task({ completed_at: '2026-11-17T07:30:00Z' }); w.tasks = [t]; w.taskFacts = [completionFact(t,w.preferences.timezone,true)]
  w.preferences.timezone='Asia/Tokyo';t.due_date='2026-12-01';const facts=updateDemoTaskFacts(w,[t]);assert.equal(facts[0].completed_on,'2026-11-16');assert.equal(facts[0].due_date,'2026-11-16')
  const reopened={...t,completed_at:null};assert.equal(updateDemoTaskFacts(w,[reopened]).length,0)
  const completed={...t,completed_at:'2026-11-18T00:00:00Z'};const next=updateDemoTaskFacts(w,[completed]);assert.equal(next[0].deadline_known,true);assert.equal(next[0].due_date,'2026-12-01')
})
test('routine rates use real snapshot steps, preserve partial work and separate skipped/empty checklists', () => {
  const w = base(), definition = fromTemplate('morning',range.from), row = snapshot(definition,range.from,w.preferences.timezone)
  row.steps = row.steps.slice(0,2).map((step,index)=>({...step,completed_at:index===0?'2026-11-16T20:00Z':null}));w.routines=[row,{...row,id:randomUUID(),occurrence_date:'2026-11-17',skipped_at:'2026-11-17T20:00Z'},{...row,id:randomUUID(),occurrence_date:'2026-11-18',steps:[]}]
  const d=buildAnalytics(w,range,today);assert.equal(d.routines.rate.percent,50);assert.equal(d.routines.skipped,1);assert.equal(d.routines.total,1);assert.equal(d.daily.reduce((sum,p)=>sum+p.routineSteps,0),2)
})
test('four weekly workouts succeed without seven required days; rest days and boundary weeks are excluded', () => {
  const w=base(),h={...newHabit(range.from),title:'Workout',frequency:'weekly',sessions_per_week:4};w.habits=[h];w.habitLogs=['16','17','19','21'].map(day=>({habit_id:h.id,log_date:'2026-11-'+day,value:1}))
  const d=buildAnalytics(w,range,today);assert.equal(d.habitRate.percent,100);assert.equal(d.habitRate.total,4)
  const open=buildAnalytics(w,{from:range.from,to:'2026-11-19'},'2026-11-19');assert.equal(open.habitRate.percent,null);assert.equal(open.habits[0].pending[0].done,3)
  const partial=buildAnalytics(w,{from:'2026-11-18',to:range.to},today);assert.equal(partial.habitRate.percent,null);assert.equal(partial.habits[0].pending[0].reason,'Partial week in selected range')
  h.frequency='custom';h.scheduled_days=[1,3,5];w.habitLogs=[{habit_id:h.id,log_date:'2026-11-16',value:1}];assert.equal(buildAnalytics(w,range,today).habitRate.total,3)
})
test('new daily habits, historical rules and unfinished current days have honest denominators', () => {
  const w=base(),h={...newHabit('2026-11-20'),kind:'number',target:8,unit:'glasses'};w.habits=[h];w.habitLogs=[{habit_id:h.id,log_date:'2026-11-20',value:8}]
  assert.equal(buildAnalytics(w,{from:'2026-11-20',to:'2026-11-20'},'2026-11-20').habitRate.percent,null)
  assert.equal(buildAnalytics(w,{from:'2026-11-20',to:'2026-11-20'},'2026-11-21').habitRate.percent,100)
  w.habitRevisions=[{habit_id:h.id,effective_from:'2026-11-20',definition:{...h,target:8}},{habit_id:h.id,effective_from:'2026-11-21',definition:{...h,target:10}}]
  h.target=10;assert.equal(buildAnalytics(w,{from:'2026-11-20',to:'2026-11-20'},today).habitRate.percent,100)
})
test('activity bucket totals and categories retain separate units and numerical history uses retained real amounts', () => {
  const w=base();w.tasks=[task()];w.taskFacts=[completionFact(w.tasks[0],w.preferences.timezone,true)]
  const goal={...newGoal(range.from),title:'Save',kind:'numerical',unit:'USD',target_value:2000,history:[{id:randomUUID(),entry_kind:'amount',value:500,logged_at:'2026-11-15T20:00Z',notes:'Opening'},{id:randomUUID(),entry_kind:'amount',value:1500,logged_at:'2026-11-17T20:00Z',notes:'Deposit'}]};w.goals=[goal]
  const d=buildAnalytics(w,range,today);assert.equal(activityBuckets(d.daily,'week')[0].tasks,1);assert.equal(activityBuckets(d.daily,'month')[0].tasks,1);assert.equal(d.categories[0].tasks,1)
  const history=numericalHistory(goal,range,w.preferences.timezone);assert.equal(history[0].value,500);assert.equal(history.at(-1).value,2000);assert.equal(d.goals[0].summary.percent,100);assert.equal(goal.completed_at,null)
  goal.history.pop();assert.equal(numericalHistory(goal,range,w.preferences.timezone).at(-1).value,500)
})
test('numerical history does not draw invented balances before goal creation; timestamp formatting preserves captured facts', () => {
  const w = base(), t = task(); w.tasks = [t]; w.taskFacts = [completionFact(t,w.preferences.timezone,true)]
  t.completed_at = '2026-11-16T20:00:00+00:00'
  assert.equal(buildAnalytics(w,range,today).onTime.total,1)
  const goal = { ...newGoal('2026-11-20'), title: 'New savings', kind: 'numerical', history: [] }
  assert.equal(numericalHistory(goal,{from:'2026-11-16',to:'2026-11-19'},w.preferences.timezone).length,0)
  assert.equal(numericalHistory(goal,range,w.preferences.timezone)[0].date,'2026-11-20')
})
test('a weekly habit created near week end uses only its available scheduled dates', () => {
  const w=base(),h={...newHabit('2026-11-22'),frequency:'weekly',sessions_per_week:4};w.habits=[h];w.habitLogs=[{habit_id:h.id,log_date:'2026-11-22',value:1}]
  const result=buildAnalytics(w,range,today)
  assert.equal(result.habitRate.total,1);assert.equal(result.habitRate.percent,100)
})
test('milestone and consistency goal snapshots reuse their actual source calculations; summary remains structured and unscored', () => {
  const w=base(),m={...newMilestone(),title:'Prepare'},g={...newGoal(range.from),title:'Offer',milestones:[m]};w.goals=[g];w.tasks=[task({goal_id:g.id,milestone_id:m.id})]
  let d=buildAnalytics(w,range,today);assert.equal(d.goals[0].summary.percent,100);assert.equal(g.completed_at,null)
  const h=newHabit(range.from);w.habits=[h];w.habitLogs=[{habit_id:h.id,log_date:today,value:1}];w.goals=[{...newGoal(range.from),title:'Consistent',kind:'consistency',target_value:4,habit_ids:[h.id]}]
  d=buildAnalytics(w,range,today);assert.equal(d.goals[0].summary.percent,25)
  const summary=weeklyStatistics(w,today);assert.equal(summary.schema_version,1);assert.equal(summary.future_metrics.sleep.value,null);assert.equal('score' in summary,false);assert.ok(summary.definitions.habits)
})

test('analytics completion facts migration, snapshots and account isolation', async suite => {
  const db=new PGlite(),alice=randomUUID(),blair=randomUUID(),legacy=randomUUID(),id=randomUUID()
  const owner=id=>db.exec(`set role authenticated;set request.jwt.claim.sub='${id}'`)
  const facts=async()=> (await db.query('select public.analytics_task_records() as rows')).rows[0].rows
  try{
    await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;insert into auth.users values('${alice}'),('${blair}');`)
    for(const file of(await readdir(new URL('../supabase/migrations/',import.meta.url))).sort()){
      if(file.endsWith('progress_analytics.sql'))await db.query("insert into public.tasks(id,user_id,title,completed_at,due_date)values($1,$2,'Old completion','2026-11-01T20:00Z','2026-11-01')",[legacy,alice])
      await db.exec(await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'))
    }
    for(const user of[alice,blair]){await owner(user);await db.query("select public.finish_onboarding('Casey','','','','','America/Los_Angeles','system','','')")}
    await owner(alice)
    await suite.test('backfill counts real old completions but marks deadline uncertainty',async()=>{const rows=await facts();assert.equal(rows.length,1);assert.equal(rows[0].deadline_known,false);assert.equal(rows[0].task_id,legacy)})
    await suite.test('task completion captures deadline/category/timezone and returns canonical facts atomically',async()=>{
      await db.query("insert into public.tasks(id,user_id,title,due_date,category)values($1,$2,'Real task',public.goal_today()-1,'School')",[id,alice])
      const t=(await db.query('select public.task_records() as rows')).rows[0].rows.find(t=>t.id===id)
      const result=(await db.query("select public.mutate_task_with_goals('complete',$1::jsonb,null,true) as data",[JSON.stringify(t)])).rows[0].data
      const f=result.task_facts.find(f=>f.task_id===id);assert.equal(f.deadline_known,true);assert.equal(f.timezone,'America/Los_Angeles');assert.equal(f.category,'School');assert.ok(f.completed_on>f.due_date)
    })
    await suite.test('metadata edits and timezone changes do not rewrite captured completion data',async()=>{
      const before=(await facts()).find(f=>f.task_id===id);await db.query("update public.tasks set due_date=current_date+30,category='Personal' where id=$1",[id]);await db.query("update public.user_settings set timezone='Asia/Tokyo' where user_id=$1",[alice]);assert.deepEqual((await facts()).find(f=>f.task_id===id),before)
    })
    await suite.test('reopening retracts a fact; repeated completion makes one new fact; deletion removes it',async()=>{
      await db.query('update public.tasks set completed_at=null where id=$1',[id]);assert.equal((await facts()).some(f=>f.task_id===id),false)
      await db.query('update public.tasks set completed_at=now() where id=$1',[id]);assert.equal((await facts()).filter(f=>f.task_id===id).length,1)
      assert.equal((await facts()).find(f=>f.task_id===id).timezone,'Asia/Tokyo')
      await db.query('delete from public.tasks where id=$1',[id]);assert.equal((await facts()).some(f=>f.task_id===id),false)
    })
    await suite.test('foreign owners and anonymous clients cannot read or forge another account facts',async()=>{
      await owner(blair);assert.equal((await facts()).length,0);await assert.rejects(db.query("insert into public.task_completion_facts(task_id,user_id,completed_at,completed_on,timezone,title)values($1,$2,now(),current_date,'UTC','Forged')",[legacy,blair]),/foreign key/)
      await assert.rejects(db.query("insert into public.task_completion_facts(task_id,user_id,completed_at,completed_on,timezone,title)values($1,$2,now(),current_date,'UTC','Forged')",[legacy,alice]),/row-level security/)
      await db.exec("set role anon;set request.jwt.claim.sub=''");await assert.rejects(db.query('select public.analytics_task_records()'),/permission denied/)
    })
  }finally{await db.close()}
})
