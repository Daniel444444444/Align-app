import { runRequest } from './request'
import {accountAI,aiService,defaultContext}from'./ai'
import {supabase,errorMessage}from'./supabase'
import {dateKey,type Workspace}from'./model'
import {expandEvents,normalizeEvent}from'./calendar'
import {scheduled,stepsOnDate}from'./routines'
import {normalizeTask}from'./tasks'
import {addDate,buildSchedule,localTimestamp,scheduleConflicts,validateScheduleInput,validateSchedulePlan,validateSettings,type BusyTime,type ScheduleAction,type ScheduleContext,type ScheduleInput,type SchedulePlan,type ScheduleProposal,type WorkSettings}from'../../supabase/functions/_shared/scheduling'
export {scheduleActions,defaultWorkSettings,scheduleConflicts,localParts,localTimestamp,addDate}from'../../supabase/functions/_shared/scheduling'
export type{ScheduleAction,ScheduleInput,ScheduleContext,SchedulePlan,ScheduleProposal,ScheduleOp,WorkSettings}from'../../supabase/functions/_shared/scheduling'
export interface SchedulingActions{settings():Promise<WorkSettings>;saveSettings(settings:WorkSettings):Promise<void>;context(input:ScheduleInput):Promise<ScheduleContext>;list():Promise<ScheduleProposal[]>;generate(input:ScheduleInput,signal:AbortSignal):Promise<ScheduleProposal>;change(proposal:ScheduleProposal,action:'edit'|'reject'|'approve',plan?:SchedulePlan):Promise<ScheduleProposal>}
async function rpc<T>(name:string,args={}):Promise<T>{if(!supabase)throw Error('Sign in to use saved schedules.');const{data,error}=await runRequest(()=>supabase!.rpc(name,args),undefined,20000);if(error)throw Error(errorMessage(error));return data as T}
export const scheduleDays=(action:ScheduleAction)=>['week','reschedule','simplify','capture'].includes(action)?7:1
export const accountScheduling:SchedulingActions={settings:()=>rpc('work_settings'),saveSettings:async settings=>{await rpc('save_work_settings',{s:validateSettings(settings)})},context:input=>rpc('scheduling_context',{p_start:input.start_date,p_days:scheduleDays(input.action),p_settings:input.settings}),list:()=>rpc('schedule_proposal_records'),generate:async(input,signal)=>{await accountAI.create(input.conversation_id);await accountAI.privacy(input.conversation_id,{...defaultContext(),history:false});return(await(await aiService('POST',input,signal)).json()).proposal},change:(proposal,action,plan)=>rpc('change_schedule_proposal',{p_id:proposal.id,p_version:proposal.version,p_action:action,p_payload:plan??null})}
export function demoScheduleContext(w:Workspace,input:ScheduleInput,now=new Date()):ScheduleContext{
 const timezone=w.preferences.timezone,today=dateKey(now,timezone),settings=validateSettings(input.settings),end=addDate(input.start_date,scheduleDays(input.action))
 if(input.start_date<today||input.start_date>addDate(today,366))throw Error('Choose a future planning date within one year.')
 const busy:BusyTime[]=expandEvents(w.events,input.start_date,end,timezone).map(e=>({id:e.id,title:e.title,start:e.starts_at,end:e.ends_at,kind:'event',task_id:e.task_id,version:e.version,movable:Boolean(e.task_id&&!e.recurrence_rule&&!e.series_id&&!e.all_day)})),warnings:string[]=[],days:ScheduleContext['days']=[]
 for(let date=input.start_date;date<end;date=addDate(date,1)){
  let reserved=0;const add=(id:string,title:string,kind:BusyTime['kind'],a:number,b:number)=>busy.push({id:id+date,title,kind,start:localTimestamp(date,a,timezone,true),end:localTimestamp(date,b,timezone,true),task_id:null,version:null,movable:false})
  add('break','Preferred break','break',settings.break_start,settings.break_end)
  if(settings.sleep_start>settings.sleep_end){if(settings.sleep_end)add('sleep-am','Sleep','sleep',0,settings.sleep_end);add('sleep-pm','Sleep','sleep',settings.sleep_start,1440)}else add('sleep','Sleep','sleep',settings.sleep_start,settings.sleep_end)
  for(const r of w.routineDefinitions.filter(r=>scheduled(r,date))){const minutes=r.estimated_minutes??(stepsOnDate(r,date).reduce((n,s)=>n+(s.estimated_minutes??0),0)||30);reserved+=minutes;if(r.preferred_time){const [h,m]=r.preferred_time.split(':').map(Number),start=localTimestamp(date,h*60+m,timezone,true);busy.push({id:r.id+'@'+date,title:r.title,kind:'routine',start,end:new Date(Date.parse(start)+minutes*60000).toISOString(),task_id:null,version:r.version,movable:false})}else warnings.push(`${r.title} on ${date}: no preferred time; its estimate reduces the daily budget but is not timed.`)}
  let workStart=localTimestamp(date,0,timezone,true),workEnd=workStart,working=settings.work_days.includes(new Date(date+'T00:00:00Z').getUTCDay());try{workStart=localTimestamp(date,settings.work_start,timezone);workEnd=localTimestamp(date,settings.work_end,timezone)}catch{working=false;warnings.push(date+': working boundary crosses a skipped local time; this date is unavailable')}
  days.push({date,day_start:localTimestamp(date,0,timezone,true),day_end:localTimestamp(date,1440,timezone,true),start:workStart,end:workEnd,working,reserved_minutes:reserved})
 }
 const tasks=w.tasks.filter(t=>!t.archived_at&&!t.completed_at).sort((a,b)=>(a.due_date??'9999').localeCompare(b.due_date??'9999')||a.id.localeCompare(b.id)).slice(0,100).map(t=>({id:t.id,title:t.title,due_date:t.due_date,priority:t.priority,estimated_minutes:t.estimated_minutes,version:t.version,steps:[],goal_title:w.goals.find(g=>g.id===t.goal_id&&!g.archived_at&&!g.paused_at&&!g.completed_at)?.title??null,goal_target_date:w.goals.find(g=>g.id===t.goal_id&&!g.archived_at&&!g.paused_at&&!g.completed_at)?.target_date??null}))
 const movable=w.events.filter(e=>e.task_id&&tasks.some(t=>t.id===e.task_id)&&!e.cancelled&&!e.all_day&&!e.recurrence_rule&&!e.series_id&&e.ends_at>=localTimestamp(addDate(input.start_date,-14),0,timezone,true)&&e.starts_at<localTimestamp(end,0,timezone,true)&&(Date.parse(e.ends_at)-Date.parse(e.starts_at))/60000>=5&&(Date.parse(e.ends_at)-Date.parse(e.starts_at))/60000<=480).slice(0,100).map(e=>({id:e.id,title:e.title,start:e.starts_at,end:e.ends_at,kind:'event' as const,task_id:e.task_id,version:e.version,movable:true}))
 return{timezone,today,now:now.toISOString(),start_date:input.start_date,end_date:end,settings,tasks,busy,days,movable,warnings}
}
export function generateDemoSchedule(w:Workspace,input:ScheduleInput){validateScheduleInput(input,false);const existing=w.scheduleProposals?.find(p=>p.id===input.request_id);if(existing)return{workspace:w,proposal:existing};const payload=buildSchedule(input,demoScheduleContext(w,input));payload.warnings.unshift('Rules-based preview · no live AI. Uses this separate demo workspace.');const proposal:ScheduleProposal={id:input.request_id,message_id:crypto.randomUUID(),kind:'schedule',mode:'demo',payload,status:'pending',version:1,created_at:new Date().toISOString(),result:null};return{workspace:{...w,scheduleProposals:[proposal,...w.scheduleProposals??[]]},proposal}}
export function changeDemoSchedule(w:Workspace,proposal:ScheduleProposal,action:'edit'|'reject'|'approve',payload?:SchedulePlan){
 const original=w.scheduleProposals?.find(p=>p.id===proposal.id);if(!original)throw Error('Scheduling preview unavailable.');if(action==='approve'&&original.status==='applied')return{workspace:w,proposal:original};if(original.version!==proposal.version||original.status!=='pending')throw Error('Preview changed or is no longer pending.')
 const plan=validateSchedulePlan(payload??original.payload),next=structuredClone(w),changed={...original,payload:plan,version:original.version+1},result={task_ids:[]as string[],event_ids:[]as string[]}
 if(action==='reject')changed.status='dismissed'
 if(action==='approve'){
  const input:ScheduleInput={operation:'schedule',action:plan.action,start_date:plan.start_date,settings:plan.settings,task_ids:[],move_ids:[],text:'',request_id:proposal.id,conversation_id:proposal.id,use_ai:false,share_context:false},fresh=demoScheduleContext(w,input)
  if(fresh.timezone!==plan.context.timezone)throw Error('Account timezone changed. Generate a fresh preview.')
  const conflicts=scheduleConflicts(plan,fresh);if(conflicts.length)throw Error(conflicts[0]);if(!plan.operations.some(o=>o.include))throw Error('Select at least one change.')
  for(const o of plan.operations.filter(o=>o.include)){let id=o.task_id;const t=next.tasks.find(t=>t.id===id)
   if(o.kind==='priority'&&t)next.tasks=next.tasks.map(x=>x.id===t.id?{...x,priority:o.priority,version:x.version+1}:x)
   if(o.kind==='steps'&&t){const steps=[...t.steps];for(const s of o.steps.filter(s=>s.include))if(!steps.some(v=>v.title.trim().toLowerCase()===s.title.trim().toLowerCase()))steps.push({id:crypto.randomUUID(),title:s.title,position:Math.max(-1,...steps.map(v=>v.position))+1,completed_at:null});next.tasks=next.tasks.map(x=>x.id===t.id?{...x,steps,version:x.version+1}:x)}
   if(o.kind==='task'){id=crypto.randomUUID();next.tasks.push(normalizeTask({id,title:o.title,description:o.description,priority:o.priority,category:o.category,due_date:o.due_date,estimated_minutes:o.estimated_minutes,completed_at:null}))}
   if(id)result.task_ids.push(id)
   if(o.starts_at&&o.ends_at){const old=o.event_id?next.events.find(e=>e.id===o.event_id):null,event=old?{...old,title:o.title,starts_at:o.starts_at,ends_at:o.ends_at,version:old.version+1}:normalizeEvent({id:crypto.randomUUID(),title:o.title,category:o.category,starts_at:o.starts_at,ends_at:o.ends_at,task_id:id,notes:o.description},fresh.timezone);next.events=[...next.events.filter(e=>e.id!==event.id),event];result.event_ids.push(event.id)}
  }changed.status='applied';changed.result=result
 }
 next.scheduleProposals=next.scheduleProposals!.map(p=>p.id===changed.id?changed:p);next.categories=[...new Set([...next.categories,...next.tasks.map(t=>t.category),...next.events.map(e=>e.category)].filter(Boolean))];return{workspace:next,proposal:changed}
}
