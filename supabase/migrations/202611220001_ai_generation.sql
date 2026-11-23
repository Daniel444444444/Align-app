begin;
alter table public.ai_proposals drop constraint ai_proposals_status_check;
alter table public.ai_proposals add constraint ai_proposals_status_check check(status in('pending','approved','dismissed','applied','undone'));
alter table public.ai_proposals add column version integer not null default 1,
 add column mode text not null default 'demo' check(mode in('demo','live')),
 add column result jsonb, add column approved_payload jsonb,
 add column updated_at timestamptz not null default now();
create unique index ai_proposal_message on public.ai_proposals(user_id,message_id);
-- Kept identical to PLAN_SCHEMA in _shared/ai-plans.ts; regression checks equality.
create function public.ai_plan_schema()returns jsonb language sql immutable set search_path='' as $$select '{"type":"object","properties":{"version":{"type":"integer","enum":[1]},"weekly_minutes":{"type":"integer","minimum":0,"maximum":10080},"assumptions":{"type":"string","minLength":0,"maxLength":2000},"goal":{"anyOf":[{"type":"object","properties":{"title":{"type":"string","minLength":1,"maxLength":160},"description":{"type":"string","minLength":0,"maxLength":4000},"motivation":{"type":"string","minLength":0,"maxLength":2000},"category":{"type":"string","minLength":0,"maxLength":80},"target_date":{"anyOf":[{"type":"string","minLength":10,"maxLength":10},{"type":"null"}]},"kind":{"type":"string","enum":["milestone","numerical","consistency"]},"success_criteria":{"type":"string","minLength":1,"maxLength":2000},"target_value":{"anyOf":[{"type":"number","minimum":0.001,"maximum":1000000000000},{"type":"null"}]},"unit":{"anyOf":[{"type":"string","minLength":1,"maxLength":40},{"type":"null"}]}},"required":["title","description","motivation","category","target_date","kind","success_criteria","target_value","unit"],"additionalProperties":false},{"type":"null"}]},"milestones":{"type":"array","items":{"type":"object","properties":{"key":{"type":"string","minLength":1,"maxLength":24},"include":{"type":"boolean"},"title":{"type":"string","minLength":1,"maxLength":160},"target_date":{"anyOf":[{"type":"string","minLength":10,"maxLength":10},{"type":"null"}]}},"required":["key","include","title","target_date"],"additionalProperties":false},"minItems":0,"maxItems":8},"tasks":{"type":"array","items":{"type":"object","properties":{"key":{"type":"string","minLength":1,"maxLength":24},"include":{"type":"boolean"},"title":{"type":"string","minLength":1,"maxLength":160},"description":{"type":"string","minLength":0,"maxLength":2000},"due_date":{"anyOf":[{"type":"string","minLength":10,"maxLength":10},{"type":"null"}]},"priority":{"type":"string","enum":["Low","Medium","High"]},"estimated_minutes":{"type":"integer","minimum":1,"maximum":1440},"milestone_key":{"anyOf":[{"type":"string","minLength":1,"maxLength":24},{"type":"null"}]}},"required":["key","include","title","description","due_date","priority","estimated_minutes","milestone_key"],"additionalProperties":false},"minItems":0,"maxItems":16},"habits":{"type":"array","items":{"type":"object","properties":{"key":{"type":"string","minLength":1,"maxLength":24},"include":{"type":"boolean"},"title":{"type":"string","minLength":1,"maxLength":160},"category":{"type":"string","minLength":0,"maxLength":80},"kind":{"type":"string","enum":["boolean","number","duration"]},"target":{"type":"number","minimum":0.001,"maximum":1000000},"unit":{"anyOf":[{"type":"string","minLength":1,"maxLength":40},{"type":"null"}]},"frequency":{"type":"string","enum":["daily","weekly","custom"]},"scheduled_days":{"type":"array","items":{"type":"integer","minimum":0,"maximum":6},"minItems":1,"maxItems":7},"sessions_per_week":{"anyOf":[{"type":"integer","minimum":1,"maximum":7},{"type":"null"}]}},"required":["key","include","title","category","kind","target","unit","frequency","scheduled_days","sessions_per_week"],"additionalProperties":false},"minItems":0,"maxItems":4},"routines":{"type":"array","items":{"type":"object","properties":{"key":{"type":"string","minLength":1,"maxLength":24},"include":{"type":"boolean"},"title":{"type":"string","minLength":1,"maxLength":160},"description":{"type":"string","minLength":0,"maxLength":4000},"category":{"type":"string","minLength":0,"maxLength":80},"scheduled_days":{"type":"array","items":{"type":"integer","minimum":0,"maximum":6},"minItems":1,"maxItems":7},"preferred_time":{"anyOf":[{"type":"string","minLength":5,"maxLength":5},{"type":"null"}]},"estimated_minutes":{"type":"integer","minimum":1,"maximum":1440},"steps":{"type":"array","items":{"type":"object","properties":{"title":{"type":"string","minLength":1,"maxLength":160},"instructions":{"type":"string","minLength":0,"maxLength":2000},"estimated_minutes":{"type":"integer","minimum":1,"maximum":1440},"scheduled_days":{"type":"array","items":{"type":"integer","minimum":0,"maximum":6},"minItems":1,"maxItems":7}},"required":["title","instructions","estimated_minutes","scheduled_days"],"additionalProperties":false},"minItems":1,"maxItems":16},"busy_steps":{"type":"array","items":{"type":"object","properties":{"title":{"type":"string","minLength":1,"maxLength":160},"instructions":{"type":"string","minLength":0,"maxLength":2000},"estimated_minutes":{"type":"integer","minimum":1,"maximum":1440},"scheduled_days":{"type":"array","items":{"type":"integer","minimum":0,"maximum":6},"minItems":1,"maxItems":7}},"required":["title","instructions","estimated_minutes","scheduled_days"],"additionalProperties":false},"minItems":0,"maxItems":8},"use_short_version":{"type":"boolean"}},"required":["key","include","title","description","category","scheduled_days","preferred_time","estimated_minutes","steps","busy_steps","use_short_version"],"additionalProperties":false},"minItems":0,"maxItems":3}},"required":["version","weekly_minutes","assumptions","goal","milestones","tasks","habits","routines"],"additionalProperties":false}'::jsonb;$$;
create function public.ai_schema_matches(v jsonb,s jsonb)returns boolean language plpgsql immutable set search_path='' as $$
declare e record;candidate jsonb;n numeric;
begin
 if s ? 'anyOf' then for candidate in select value from jsonb_array_elements(s->'anyOf')loop if public.ai_schema_matches(v,candidate)then return true;end if;end loop;return false;end if;
 if s ? 'enum' and not(s->'enum' @> jsonb_build_array(v))then return false;end if;
 if s->>'type'='integer' then if jsonb_typeof(v) is distinct from 'number' then return false;end if;n:=(v#>>'{}')::numeric;if n<>trunc(n)then return false;end if;
 elsif jsonb_typeof(v) is distinct from s->>'type' then return false;end if;
 case s->>'type'
 when 'object' then
  if exists(select 1 from jsonb_object_keys(v)k where not(s->'properties'?k))then return false;end if;
  for e in select key,value from jsonb_each(s->'properties')loop if not(v?e.key)or not public.ai_schema_matches(v->e.key,e.value)then return false;end if;end loop;
 when 'array' then
  if jsonb_array_length(v)<(s->>'minItems')::int or jsonb_array_length(v)>(s->>'maxItems')::int then return false;end if;
  for candidate in select value from jsonb_array_elements(v)loop if not public.ai_schema_matches(candidate,s->'items')then return false;end if;end loop;
 when 'string' then
  if length(v#>>'{}')<(s->>'minLength')::int or length(v#>>'{}')>(s->>'maxLength')::int or (s->>'minLength')::int>0 and btrim(v#>>'{}')='' then return false;end if;
 when 'integer','number' then
  n:=(v#>>'{}')::numeric;if n<(s->>'minimum')::numeric or n>(s->>'maximum')::numeric then return false;end if;
 else null;end case;return true;
end;$$;
create function public.validate_ai_plan(p jsonb,k text)returns void language plpgsql immutable set search_path='' as $$
declare r jsonb;steps jsonb;s jsonb;grp jsonb;d jsonb;v text;g jsonb:=p->'goal';
begin
 if p is null or length(p::text)>70000 or not public.ai_schema_matches(p,public.ai_plan_schema())then raise exception 'Invalid or oversized plan fields';end if;
 if k is null or k not in('routine','goal')or k='routine'and(g<>'null'::jsonb or jsonb_array_length(p->'routines')<>1 or jsonb_array_length(p->'tasks')+jsonb_array_length(p->'habits')+jsonb_array_length(p->'milestones')<>0)or k='goal'and g='null'::jsonb then raise exception 'Invalid plan type';end if;
 for grp in select value from jsonb_each(p)where key in('routines','habits','tasks','milestones')loop
  if exists(select 1 from jsonb_array_elements(grp)e group by e->>'key' having count(*)>1)or exists(select 1 from jsonb_array_elements(grp)e where e->>'key'!~'^[a-zA-Z][a-zA-Z0-9_-]{0,23}$')then raise exception 'Suggestions need distinct keys';end if;
 end loop;
 for v in select g->>'target_date' union all select e->>'target_date'from jsonb_array_elements(p->'milestones')e union all select e->>'due_date'from jsonb_array_elements(p->'tasks')e loop
  if v is not null and(v!~'^\d{4}-\d{2}-\d{2}$'or v::date<'1900-01-01'::date or v::date>'2199-12-31'::date or to_char(v::date,'YYYY-MM-DD')<>v)then raise exception 'Use valid calendar dates';end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(p->'tasks')t where t->>'milestone_key' is not null and not exists(select 1 from jsonb_array_elements(p->'milestones')m where m->>'key'=t->>'milestone_key'))then raise exception 'Unavailable milestone';end if;
 if g->>'kind'='milestone'and g->'target_value'<>'null'::jsonb or g->>'kind'<>'milestone'and g->'target_value'='null'::jsonb or g->>'kind'='consistency'and((g->>'target_value')::numeric not between 1 and 7 or (g->>'target_value')::numeric<>trunc((g->>'target_value')::numeric))then raise exception 'Invalid goal target';end if;
 for r in select value from jsonb_array_elements(p->'routines')loop
  if jsonb_array_length(r->'scheduled_days')<>(select count(distinct value)from jsonb_array_elements(r->'scheduled_days'))or r->>'preferred_time' is not null and r->>'preferred_time'!~'^([01][0-9]|2[0-3]):[0-5][0-9]$'then raise exception 'Invalid routine days or time';end if;
  if (r->>'use_short_version')::boolean and jsonb_array_length(r->'busy_steps')=0 then raise exception 'No shorter checklist';end if;
  for steps in select r->'steps' union all select r->'busy_steps' where jsonb_array_length(r->'busy_steps')>0 loop
   if exists(select 1 from jsonb_array_elements(steps)entry cross join lateral jsonb_array_elements(entry.value->'scheduled_days')day_entry group by day_entry.value having sum((entry.value->>'estimated_minutes')::int)>1440)then raise exception 'Routine steps exceed one day';end if;
   for s in select value from jsonb_array_elements(steps)loop
    if not((r->'scheduled_days') @> (s->'scheduled_days'))or jsonb_array_length(s->'scheduled_days')<>(select count(distinct value)from jsonb_array_elements(s->'scheduled_days'))then raise exception 'Step days must match the routine';end if;
   end loop;
   for d in select value from jsonb_array_elements(r->'scheduled_days')loop if not exists(select 1 from jsonb_array_elements(steps)entry where entry.value->'scheduled_days' @> jsonb_build_array(d))then raise exception 'Every scheduled day needs a step';end if;end loop;
  end loop;
 end loop;
 for r in select value from jsonb_array_elements(p->'habits')loop
  if jsonb_array_length(r->'scheduled_days')<>(select count(distinct value)from jsonb_array_elements(r->'scheduled_days'))or r->>'frequency'='daily'and jsonb_array_length(r->'scheduled_days')<>7
   or r->>'frequency'='weekly'and(r->'sessions_per_week'='null'::jsonb or (r->>'sessions_per_week')::int>jsonb_array_length(r->'scheduled_days'))or r->>'frequency'<>'weekly'and r->'sessions_per_week'<>'null'::jsonb
   or r->>'kind'='boolean'and((r->>'target')::numeric<>1 or r->'unit'<>'null'::jsonb)or r->>'kind'='duration'and r->>'unit' is distinct from 'minutes' then raise exception 'Invalid habit schedule or target';end if;
 end loop;
end;$$;
create function public.ai_proposal_records()returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(p)-'user_id'-'approved_payload' order by updated_at desc),'[]'::jsonb)from(select * from public.ai_proposals where user_id=auth.uid()and kind in('routine','goal')order by updated_at desc limit 100)p;
$$;
create function public.finish_ai_generation(p_owner uuid,p_request uuid,p_attempt uuid,p_kind text,p_plan jsonb,p_mode text,p_usage jsonb default '{}')returns jsonb language plpgsql security definer set search_path='' as $$
declare msg jsonb;prop public.ai_proposals;
begin
 perform public.validate_ai_plan(p_plan,p_kind);
 if p_mode not in('live','demo')or not exists(select 1 from public.ai_messages where user_id=p_owner and request_id=p_request and role='assistant'and mode=p_mode)then raise exception 'Invalid generation mode';end if;
 msg:=public.finish_ai_request(p_owner,p_request,p_attempt,'Draft ready in the '||case when p_kind='routine'then'Routines'else'Goals'end||' generator. Open its saved proposals to review. No planner records have been created.',null,p_usage);
 insert into public.ai_proposals(user_id,message_id,kind,payload,mode)values(p_owner,(msg->>'id')::uuid,p_kind,p_plan,p_mode)returning * into prop;
 return to_jsonb(prop)-'user_id'-'approved_payload';
end;$$;
create function public.change_ai_proposal(p_id uuid,p_version integer,p_action text,p_payload jsonb default null)returns jsonb language plpgsql security definer set search_path='' as $$
declare owner_id uuid:=auth.uid();prop public.ai_proposals;plan jsonb;item jsonb;steps jsonb;step jsonb;g jsonb;milestones jsonb:='[]';midmap jsonb:='{}';tids jsonb:='[]';hids jsonb:='[]';rids jsonb:='[]';rid uuid;gid uuid;sid uuid;pos int;created_versions jsonb;
begin
 if owner_id is null or p_action is null or p_version is null or p_version<1 or p_action not in('edit','reject','approve','undo')then raise exception 'Sign in and choose a valid proposal action and version';end if;
 perform 1 from public.profiles where user_id=owner_id for update;if not found then raise exception 'Complete your profile first';end if;
 select * into prop from public.ai_proposals where user_id=owner_id and id=p_id for update;if not found then raise exception 'Proposal unavailable';end if;
 if p_action='approve'and prop.status='applied'or p_action='undo'and prop.status='undone'then return to_jsonb(prop)-'user_id'-'approved_payload';end if;
 if prop.version is distinct from p_version then raise exception 'Proposal changed in another window. Reload before saving';end if;
 if p_action='undo' then
  if prop.status<>'applied'then raise exception 'Only applied proposals can be undone';end if;
  gid:=(prop.result->>'goal_id')::uuid;
  if gid is not null and (not exists(select 1 from public.goals where user_id=owner_id and id=gid and version=(prop.result->'versions'->>gid::text)::int)or exists(select 1 from public.tasks where user_id=owner_id and goal_id=gid and not(prop.result->'task_ids' @> jsonb_build_array(id))))then raise exception 'Generated goal changed; manage it in Goals instead';end if;
  for item in select value from jsonb_array_elements(prop.result->'task_ids')loop
   if not exists(select 1 from public.tasks where user_id=owner_id and id=(item#>>'{}')::uuid and version=(prop.result->'versions'->>(item#>>'{}'))::int and completed_at is null)or exists(select 1 from public.calendar_events where user_id=owner_id and task_id=(item#>>'{}')::uuid)then raise exception 'Generated task changed or was scheduled; manage it in Tasks instead';end if;
  end loop;
  for item in select value from jsonb_array_elements(prop.result->'habit_ids')loop
   if not exists(select 1 from public.habits where user_id=owner_id and id=(item#>>'{}')::uuid and version=(prop.result->'versions'->>(item#>>'{}'))::int)or exists(select 1 from public.habit_logs where user_id=owner_id and habit_id=(item#>>'{}')::uuid)or exists(select 1 from public.goal_habits where user_id=owner_id and habit_id=(item#>>'{}')::uuid and goal_id is distinct from gid)or exists(select 1 from public.routine_steps where user_id=owner_id and habit_id=(item#>>'{}')::uuid)then raise exception 'Generated habit changed or is in use; manage it in Habits instead';end if;
  end loop;
  for item in select value from jsonb_array_elements(prop.result->'routine_ids')loop
   if not exists(select 1 from public.routines where user_id=owner_id and id=(item#>>'{}')::uuid and version=(prop.result->'versions'->>(item#>>'{}'))::int)or exists(select 1 from public.routine_occurrences where user_id=owner_id and routine_id=(item#>>'{}')::uuid and started_at is not null)or exists(select 1 from public.goal_routines where user_id=owner_id and routine_id=(item#>>'{}')::uuid and goal_id is distinct from gid)then raise exception 'Generated routine changed or is in use; manage it in Routines instead';end if;
  end loop;
  for item in select value from jsonb_array_elements(prop.result->'task_ids')loop perform public.mutate_task('archive',jsonb_build_object('id',item#>>'{}','version',prop.result->'versions'->>(item#>>'{}')),null,true);end loop;
  for item in select value from jsonb_array_elements(prop.result->'habit_ids')loop perform public.mutate_habit('archive',jsonb_build_object('id',item#>>'{}','version',prop.result->'versions'->>(item#>>'{}')));end loop;
  for item in select value from jsonb_array_elements(prop.result->'routine_ids')loop perform public.mutate_routine('archive',jsonb_build_object('id',item#>>'{}','version',prop.result->'versions'->>(item#>>'{}')));end loop;
  if gid is not null then perform public.mutate_goal('archive',jsonb_build_object('id',gid,'version',prop.result->'versions'->>gid::text));end if;
  update public.ai_proposals set status='undone',version=version+1,updated_at=now()where user_id=owner_id and id=p_id returning * into prop;
  return to_jsonb(prop)-'user_id'-'approved_payload';
 end if;
 if prop.status<>'pending'then raise exception 'This proposal is no longer pending';end if;
 if p_action='reject'then update public.ai_proposals set status='dismissed',version=version+1,updated_at=now()where user_id=owner_id and id=p_id returning * into prop;return to_jsonb(prop)-'user_id'-'approved_payload';end if;
 plan:=coalesce(p_payload,prop.payload);perform public.validate_ai_plan(plan,prop.kind);
 if p_action='edit'then update public.ai_proposals set payload=plan,version=version+1,updated_at=now()where user_id=owner_id and id=p_id returning * into prop;return to_jsonb(prop)-'user_id'-'approved_payload';end if;
 if prop.kind='routine'and not exists(select 1 from jsonb_array_elements(plan->'routines')r where(r->>'include')::boolean)then raise exception 'Select a routine or reject this proposal';end if;
 -- IDs originate here, never from the model or browser; every write is in this transaction.
 for item in select value from jsonb_array_elements(plan->'habits')where(value->>'include')::boolean loop
  rid:=gen_random_uuid();perform public.mutate_habit('save',item||jsonb_build_object('id',rid,'version',0,'icon','sparkles','color','violet'));hids:=hids||jsonb_build_array(rid);
 end loop;
 for item in select value from jsonb_array_elements(plan->'routines')where(value->>'include')::boolean loop
  rid:=gen_random_uuid();steps:='[]';pos:=0;
  for step in select value from jsonb_array_elements(case when(item->>'use_short_version')::boolean then item->'busy_steps'else item->'steps'end)loop steps:=steps||jsonb_build_array(step||jsonb_build_object('id',gen_random_uuid(),'position',pos,'habit_id',null));pos:=pos+1;end loop;
  perform public.mutate_routine('save',item||jsonb_build_object('id',rid,'version',0,'icon','sparkles','color','violet','schedule_type','weekly','steps',steps,'estimated_minutes',case when(item->>'use_short_version')::boolean then(select max(n)from(select sum((s->>'estimated_minutes')::int)as n from jsonb_array_elements(steps)s cross join lateral jsonb_array_elements(s->'scheduled_days')d group by d)a)else(item->>'estimated_minutes')::int end,'reminder_minutes','[]'::jsonb));rids:=rids||jsonb_build_array(rid);
 end loop;
 if prop.kind='goal'then
  gid:=gen_random_uuid();pos:=0;
  for item in select value from jsonb_array_elements(plan->'milestones')where(value->>'include')::boolean loop
   sid:=gen_random_uuid();midmap:=midmap||jsonb_build_object(item->>'key',sid);milestones:=milestones||jsonb_build_array(item||jsonb_build_object('id',sid,'position',pos,'completed_at',null));pos:=pos+1;
  end loop;
  g:=(plan->'goal')||jsonb_build_object('id',gid,'version',0,'milestones',milestones,'habit_ids',hids,'routine_ids',rids,'notes','Estimated weekly minutes: '||(plan->>'weekly_minutes')||E'\nAssumptions: '||(plan->>'assumptions'));
  perform public.mutate_goal('save',g,jsonb_build_object('starting_value',0));
  for item in select value from jsonb_array_elements(plan->'tasks')where(value->>'include')::boolean loop
   rid:=gen_random_uuid();perform public.mutate_task('save',item||jsonb_build_object('id',rid,'version',null,'category',plan->'goal'->>'category','steps','[]'::jsonb),null,null);
   update public.tasks set goal_id=gid,milestone_id=(midmap->>(item->>'milestone_key'))::uuid where user_id=owner_id and id=rid;
   tids:=tids||jsonb_build_array(rid);
  end loop;
 end if;
 select coalesce(jsonb_object_agg(id::text,version),'{}')into created_versions from(
  select id,version from public.tasks where user_id=owner_id and tids @> jsonb_build_array(id)union all
  select id,version from public.habits where user_id=owner_id and hids @> jsonb_build_array(id)union all
  select id,version from public.routines where user_id=owner_id and rids @> jsonb_build_array(id)union all
  select id,version from public.goals where user_id=owner_id and id=gid)created;
 update public.ai_proposals set payload=plan,approved_payload=plan,status='applied',version=version+1,updated_at=now(),result=jsonb_build_object('goal_id',gid,'task_ids',tids,'habit_ids',hids,'routine_ids',rids,'versions',created_versions)where user_id=owner_id and id=p_id returning * into prop;
 return to_jsonb(prop)-'user_id'-'approved_payload';
end;$$;
revoke all on function public.ai_plan_schema(),public.ai_schema_matches(jsonb,jsonb),public.validate_ai_plan(jsonb,text),public.ai_proposal_records(),public.finish_ai_generation(uuid,uuid,uuid,text,jsonb,text,jsonb),public.change_ai_proposal(uuid,integer,text,jsonb)from public,anon,authenticated;
grant execute on function public.ai_proposal_records(),public.change_ai_proposal(uuid,integer,text,jsonb)to authenticated;
grant execute on function public.finish_ai_generation(uuid,uuid,uuid,text,jsonb,text,jsonb)to service_role;
commit;
