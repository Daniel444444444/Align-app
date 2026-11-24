import { validateScheduleInput,buildSchedule,validateIntent,INTENT_SCHEMA,SCHEDULING_INSTRUCTIONS,type ScheduleContext,type ScheduleIntent,type ScheduleProposal } from './scheduling.ts'
export interface SchedulingAPI { userId:string;headers:Record<string,string>;rpc:(name:string,args:Record<string,unknown>,admin?:boolean)=>Promise<unknown>;fetcher:typeof fetch;providerKey?:string;model:string;timeoutMs?:number }
export async function schedulingResponse(request:Request,body:unknown,api:SchedulingAPI):Promise<Response>{
 let requestId='',attempt='',finished=false
 const abort=new AbortController(),cancel=()=>abort.abort(),timeout=setTimeout(cancel,api.timeoutMs??45000)
 request.signal.addEventListener('abort',cancel);if(request.signal.aborted)cancel()
 try{
  const input=validateScheduleInput(body),days=['week','reschedule','simplify','capture'].includes(input.action)?7:1
  const ctx=await api.rpc('scheduling_context',{p_start:input.start_date,p_days:days,p_settings:input.settings})as ScheduleContext
  if(input.task_ids.some(id=>!ctx.tasks.some(t=>t.id===id))||input.move_ids.some(id=>!ctx.movable.some(e=>e.id===id&&input.task_ids.includes(e.task_id!))))return Response.json({error:'A selected task or flexible block changed or is unavailable. Reload the planner.'},{status:409,headers:api.headers})
  const canonical=JSON.stringify(input),digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical)),hash=Array.from(new Uint8Array(digest)).map(v=>v.toString(16).padStart(2,'0')).join('')
  const mode=input.use_ai&&api.providerKey?'live':'demo'
  requestId=input.request_id
  const begin=await api.rpc('begin_ai_request',{p_owner:api.userId,p_conversation:input.conversation_id,p_request:input.request_id,p_content:`[${input.action} ${hash}] ${input.text}`,p_options:{preferences:false,tasks:false,calendar:false,routines:false,habits:false,goals:false,history:false},p_mode:mode},true)as {attempt_id:string;cached?:{id:string}}
  if(begin.cached){const rows=await api.rpc('schedule_proposal_records',{})as ScheduleProposal[],proposal=rows.find(p=>p.message_id===begin.cached!.id);if(!proposal)return Response.json({error:'This preview is no longer available. Open saved schedules.'},{status:409,headers:api.headers});return Response.json({proposal},{headers:api.headers})}
  attempt=begin.attempt_id
  if(abort.signal.aborted)throw Error('cancelled')
  let intent:ScheduleIntent|null=null,usage={}
  if(mode==='live'){
   const data=input.share_context?{tasks:ctx.tasks.filter(t=>input.task_ids.includes(t.id)).map(t=>({id:t.id,title:t.title,due_date:t.due_date,priority:t.priority,estimated_minutes:t.estimated_minutes,goal_title:t.goal_title,goal_target_date:t.goal_target_date})),commitments:ctx.busy.filter(b=>b.kind==='event'||b.kind==='routine').slice(0,30).map(b=>({title:b.title,start:b.start,end:b.end})),working_preferences:{work_start:input.settings.work_start,work_end:input.settings.work_end,work_days:input.settings.work_days,gap_minutes:input.settings.gap_minutes,max_daily_minutes:input.settings.max_daily_minutes}}:{}
   const response=await api.fetcher('https://api.openai.com/v1/responses',{method:'POST',headers:{Authorization:`Bearer ${api.providerKey}`,'Content-Type':'application/json'},body:JSON.stringify({model:api.model,instructions:SCHEDULING_INSTRUCTIONS,input:[{role:'user',content:JSON.stringify({action:input.action,request:input.text,today:ctx.today,timezone:ctx.timezone,authorized_data:data})}],store:false,stream:false,reasoning:{effort:'none'},max_output_tokens:3500,text:{format:{type:'json_schema',name:'align_schedule_intent_v1',strict:true,schema:INTENT_SCHEMA}}}),signal:abort.signal,redirect:'error'})
   if(!response.ok)throw Error('provider unavailable')
   const reader=response.body?.getReader();if(!reader)throw Error('Missing response');let raw='',bytes=0;const decoder=new TextDecoder()
   try{while(true){const part=await reader.read();if(part.done)break;bytes+=part.value.length;if(bytes>70000)throw Error('Too large');raw+=decoder.decode(part.value,{stream:true})}raw+=decoder.decode()}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
   const value=JSON.parse(raw),parts=(value.output??[]).flatMap((i:{content?:{type:string;text?:string}[]})=>i.content??[])
   if(value.status!=='completed'||parts.some((p:{type:string})=>p.type==='refusal'))throw Error('Incomplete response')
   intent=validateIntent(JSON.parse(parts.filter((p:{type:string})=>p.type==='output_text').map((p:{text:string})=>p.text).join('')),ctx);usage={input_tokens:Number(value.usage?.input_tokens)||0,output_tokens:Number(value.usage?.output_tokens)||0}
  }
  const plan=buildSchedule(input,ctx,intent)
  if(mode==='demo')plan.warnings.unshift('Rules-based preview: no live AI was called. Uses your actual authorized planner data and supported capture phrases; review every suggestion.')
  if(abort.signal.aborted)throw Error('cancelled')
  const proposal=await api.rpc('finish_schedule_generation',{p_owner:api.userId,p_request:input.request_id,p_attempt:attempt,p_plan:plan,p_mode:mode,p_usage:usage},true);finished=true
  return Response.json({proposal},{headers:api.headers})
 }catch(error){
  if(attempt&&!finished)await api.rpc('finish_ai_request',{p_owner:api.userId,p_request:requestId,p_attempt:attempt,p_content:'',p_error:abort.signal.aborted?'cancelled':'provider_unavailable'},true).catch(()=>{})
  const message=error instanceof Error?error.message:''
  const status=error&&typeof error==='object'&&'status'in error&&typeof error.status==='number'&&[400,409,429,503].includes(error.status)?error.status:400
  return Response.json({error:attempt?'Planning stopped or could not be validated. No planner changes were saved. Retry this request or adjust your input.':message.includes('AI_RATE_LIMIT')?'Message limit reached. Try again later.':message.includes('Message limit')||message.includes('reply is still')?message:message.startsWith('Select ')||message.startsWith('Enter ')||message.startsWith('Use ')||message.startsWith('Choose ')||message.startsWith('Check ')?message:'Scheduling is unavailable. Check the latest migration, deployment and selected records.'},{status:attempt?503:status,headers:api.headers})
 }finally{clearTimeout(timeout);request.signal.removeEventListener('abort',cancel)}
}
