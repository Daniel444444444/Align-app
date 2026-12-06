import { runRequest } from './request'
import { accountAI, aiService, defaultContext, type ContextOptions } from './ai'
import { supabase, errorMessage } from './supabase'
import { samplePlan, validatePlan, type AIProposal, type GeneratedPlan, type PlanKind } from '../../supabase/functions/_shared/ai-plans'
import { newRoutine, applyDemoRoutine } from './routines'
import { newHabit, applyDemoHabit } from './habits'
import { newGoal, applyDemoGoal } from './goals'
import { normalizeTask } from './tasks'
import type { Workspace } from './model'
export { validatePlan } from '../../supabase/functions/_shared/ai-plans'
export type { AIProposal, GeneratedPlan, PlanKind, PlanRoutine, PlanStep } from '../../supabase/functions/_shared/ai-plans'
export type ProposalAction = 'edit' | 'reject' | 'approve' | 'undo'
export interface GenerationRequest { kind: PlanKind; content: string; requestId: string; conversationId?: string; options: ContextOptions }
export interface ProposalActions {
 list(): Promise<AIProposal[]>
 generate(input: GenerationRequest, signal: AbortSignal): Promise<AIProposal>
 change(proposal: AIProposal, action: ProposalAction, plan?: GeneratedPlan): Promise<AIProposal>
}
async function rpc<T>(name: string, args = {}): Promise<T> { if (!supabase) throw new Error('Sign in to use saved proposals.'); const { data, error } = await runRequest(()=>supabase!.rpc(name,args),undefined,20000); if (error) throw new Error(errorMessage(error)); return data as T }
export const accountProposals: ProposalActions = {
 list: () => rpc('ai_proposal_records'),
 generate: async (input,signal) => {
  // A stable conversation ID makes retries safe even if the first response was lost.
  const conversation = await accountAI.create(input.conversationId ?? input.requestId)
  await accountAI.privacy(conversation.id,{...defaultContext(),...input.options,history:false})
  const response = await aiService('POST',{operation:'generate',kind:input.kind,conversation_id:conversation.id,request_id:input.requestId,content:input.content},signal)
  return (await response.json()).proposal
 },
 change: (proposal,action,plan) => rpc('change_ai_proposal',{p_id:proposal.id,p_version:proposal.version,p_action:action,p_payload:plan ?? null}),
}
export function demoGeneration(workspace: Workspace, input: GenerationRequest): { workspace: Workspace; proposal: AIProposal } {
 const existing = workspace.aiProposals?.find(p => p.id === input.requestId)
 if (existing) return {workspace,proposal:existing}
 if ((workspace.aiProposals?.length ?? 0) >= 100) throw new Error('The sample proposal history is full.')
 const proposal: AIProposal = { id:input.requestId,message_id:crypto.randomUUID(),kind:input.kind,payload:samplePlan(input.kind),status:'pending',version:1,mode:'demo',created_at:new Date().toISOString(),result:null }
 return {workspace:{...workspace,aiProposals:[proposal,...workspace.aiProposals ?? []]},proposal}
}
export function changeDemoProposal(workspace: Workspace, proposal: AIProposal, action: ProposalAction, payload: GeneratedPlan | undefined, today: string) {
 const existing = workspace.aiProposals?.find(p => p.id === proposal.id)
 if (!existing) throw new Error('Proposal unavailable.')
 if (action === 'approve' && existing.status === 'applied' || action === 'undo' && existing.status === 'undone') return {workspace,proposal:existing}
 if (existing.version !== proposal.version) throw new Error('Proposal changed. Reload before saving.')
 let next = structuredClone(workspace), changed = structuredClone(existing)
 const timestamp = new Date().toISOString()
 if (action === 'undo') {
  if (existing.status !== 'applied' || !existing.result) throw new Error('Only applied proposals can be undone.')
  const result = existing.result
  if (result.goal_id && next.goals.find(g => g.id === result.goal_id)?.version !== 1 || result.task_ids.some(id => next.tasks.find(t => t.id === id)?.version !== 1 || next.events.some(e => e.task_id === id)) || result.habit_ids.some(id => next.habits.find(h => h.id === id)?.version !== 1 || next.habitLogs.some(l => l.habit_id === id) || next.goals.some(g => g.id !== result.goal_id && g.habit_ids.includes(id)) || next.routineDefinitions.some(r => r.steps.some(s => s.habit_id === id))) || result.routine_ids.some(id => next.routineDefinitions.find(r => r.id === id)?.version !== 1 || next.routines.some(o => o.routine_id === id && o.started_at) || next.goals.some(g => g.id !== result.goal_id && g.routine_ids.includes(id)))) throw new Error('Generated records changed or are in use. Manage them in their feature screens instead.')
  next.tasks = next.tasks.map(t => result.task_ids.includes(t.id)?{...t,archived_at:timestamp,version:t.version+1}:t)
  for (const id of result.habit_ids) { const data=applyDemoHabit({habits:next.habits,logs:next.habitLogs,revisions:next.habitRevisions},{action:'archive',habit:next.habits.find(h=>h.id===id)!},today);next={...next,habits:data.habits,habitLogs:data.logs,habitRevisions:data.revisions} }
  for (const id of result.routine_ids) {const data=applyDemoRoutine({definitions:next.routineDefinitions,occurrences:next.routines},{action:'archive',routine:next.routineDefinitions.find(r=>r.id===id)!},today,next.preferences.timezone);next={...next,routineDefinitions:data.definitions,routines:data.occurrences}}
  if (result.goal_id) { const data=applyDemoGoal(next.goals,next.tasks,{action:'archive',goal:next.goals.find(g=>g.id===result.goal_id)!},today,timestamp);next={...next,...data} }
  changed.status='undone'
 } else {
  if (existing.status !== 'pending') throw new Error('This proposal is no longer pending.')
  if (action === 'reject') changed.status='dismissed'
  else {
   const plan=validatePlan(payload ?? existing.payload,existing.kind);changed.payload=plan
   if (action === 'approve') {
    if (existing.kind==='routine'&&!plan.routines.some(r=>r.include)) throw new Error('Select a routine or reject the proposal.')
    const result: NonNullable<AIProposal['result']>={goal_id:null,task_ids:[],habit_ids:[],routine_ids:[]},midmap:Record<string,string>={}
    for(const h of plan.habits.filter(h=>h.include)){const habit={...newHabit(today),...h,id:crypto.randomUUID(),version:0};const data=applyDemoHabit({habits:next.habits,logs:next.habitLogs,revisions:next.habitRevisions},{action:'save',habit},today);next={...next,habits:data.habits,habitLogs:data.logs,habitRevisions:data.revisions};result.habit_ids.push(habit.id)}
    for(const r of plan.routines.filter(r=>r.include)){const selected=r.use_short_version?r.busy_steps:r.steps;const routine={...newRoutine(today),...r,id:crypto.randomUUID(),schedule_type:'weekly' as const,steps:selected.map((s,position)=>({...s,id:crypto.randomUUID(),position,habit_id:null})),estimated_minutes:r.use_short_version?Math.max(...r.scheduled_days.map(d=>selected.filter(s=>s.scheduled_days.includes(d)).reduce((sum,s)=>sum+s.estimated_minutes,0))):r.estimated_minutes};const data=applyDemoRoutine({definitions:next.routineDefinitions,occurrences:next.routines},{action:'save',routine},today,next.preferences.timezone);next={...next,routineDefinitions:data.definitions,routines:data.occurrences};result.routine_ids.push(routine.id)}
    if(plan.goal){const goal={...newGoal(today),...plan.goal,id:crypto.randomUUID(),habit_ids:result.habit_ids,routine_ids:result.routine_ids,milestones:plan.milestones.filter(m=>m.include).map((m,position)=>{const id=crypto.randomUUID();midmap[m.key]=id;return{...m,id,position,completed_at:null}}),notes:`Estimated weekly minutes: ${plan.weekly_minutes}\nAssumptions: ${plan.assumptions}`};const data=applyDemoGoal(next.goals,next.tasks,{action:'save',goal},today,timestamp);next={...next,...data};result.goal_id=goal.id
     for(const t of plan.tasks.filter(t=>t.include)){const task=normalizeTask({...t,id:crypto.randomUUID(),category:goal.category,completed_at:null,goal_id:goal.id,milestone_id:t.milestone_key?midmap[t.milestone_key]??null:null});next.tasks.push(task);result.task_ids.push(task.id)}
    }
    changed={...changed,status:'applied',result}
   }
  }
 }
 changed.version++;next.aiProposals=next.aiProposals!.map(p=>p.id===changed.id?changed:p)
 next.categories=[...new Set([...next.categories,...next.routineDefinitions.map(r=>r.category),...next.goals.map(g=>g.category),...next.habits.map(h=>h.category)].filter(Boolean))]
 return{workspace:next,proposal:changed}
}
