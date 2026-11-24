begin;
alter table public.ai_proposals drop constraint ai_proposals_kind_check;
alter table public.ai_proposals add constraint ai_proposals_kind_check check(kind in('task','routine','goal','event','schedule'));
create table public.scheduling_settings(user_id uuid primary key default auth.uid()references auth.users(id)on delete cascade,settings jsonb not null,version integer not null default 1);
alter table public.scheduling_settings enable row level security;
create policy own_scheduling_settings on public.scheduling_settings for all to authenticated using(user_id=auth.uid())with check(user_id=auth.uid());
revoke all on public.scheduling_settings from public,anon,authenticated;
grant select on public.scheduling_settings to authenticated;
revoke all on public.scheduling_settings from anon;
create function public.work_settings_schema()returns jsonb language sql immutable set search_path=''as $$select '{"type":"object","properties":{"work_start":{"type":"integer","minimum":0,"maximum":1439},"work_end":{"type":"integer","minimum":1,"maximum":1440},"sleep_start":{"type":"integer","minimum":0,"maximum":1439},"sleep_end":{"type":"integer","minimum":0,"maximum":1439},"break_start":{"type":"integer","minimum":0,"maximum":1439},"break_end":{"type":"integer","minimum":1,"maximum":1440},"gap_minutes":{"type":"integer","minimum":0,"maximum":60},"max_daily_minutes":{"type":"integer","minimum":15,"maximum":1440},"work_days":{"type":"array","items":{"type":"integer","minimum":0,"maximum":6},"maxItems":7,"minItems":1}},"required":["work_start","work_end","sleep_start","sleep_end","break_start","break_end","gap_minutes","max_daily_minutes","work_days"],"additionalProperties":false}'::jsonb;$$;
create function public.schedule_ops_schema()returns jsonb language sql immutable set search_path=''as $$select '{"type":"array","items":{"type":"object","properties":{"key":{"type":"string","maxLength":40,"minLength":1},"include":{"type":"boolean"},"kind":{"type":"string","enum":["block","move","priority","steps","task","event"]},"task_id":{"anyOf":[{"type":"string","maxLength":80,"minLength":1},{"type":"null"}]},"task_version":{"anyOf":[{"type":"integer","minimum":1,"maximum":2147483647},{"type":"null"}]},"event_id":{"anyOf":[{"type":"string","maxLength":80,"minLength":1},{"type":"null"}]},"event_version":{"anyOf":[{"type":"integer","minimum":1,"maximum":2147483647},{"type":"null"}]},"title":{"type":"string","maxLength":160,"minLength":1},"description":{"type":"string","maxLength":2000,"minLength":0},"category":{"type":"string","maxLength":80,"minLength":0},"priority":{"type":"string","enum":["Low","Medium","High"]},"due_date":{"anyOf":[{"type":"string","maxLength":10,"minLength":10},{"type":"null"}]},"estimated_minutes":{"type":"integer","minimum":5,"maximum":480},"starts_at":{"anyOf":[{"type":"string","maxLength":40,"minLength":20},{"type":"null"}]},"ends_at":{"anyOf":[{"type":"string","maxLength":40,"minLength":20},{"type":"null"}]},"steps":{"type":"array","items":{"type":"object","properties":{"title":{"type":"string","maxLength":160,"minLength":1},"include":{"type":"boolean"}},"required":["title","include"],"additionalProperties":false},"maxItems":12,"minItems":0},"reason":{"type":"string","maxLength":1000,"minLength":1}},"required":["key","include","kind","task_id","task_version","event_id","event_version","title","description","category","priority","due_date","estimated_minutes","starts_at","ends_at","steps","reason"],"additionalProperties":false},"maxItems":60,"minItems":0}'::jsonb;$$;
create function public.validate_work_settings(s jsonb)returns void language plpgsql immutable security definer set search_path=''as $$begin
 if not public.ai_schema_matches(s,public.work_settings_schema())or(s->>'work_start')::int>=(s->>'work_end')::int or(s->>'sleep_start')::int=(s->>'sleep_end')::int or(s->>'break_start')::int>=(s->>'break_end')::int or jsonb_array_length(s->'work_days')<>(select count(distinct value)from jsonb_array_elements(s->'work_days'))then raise exception 'Check working hours, sleep, breaks and daily limits';end if;
end;$$;
create function public.work_settings()returns jsonb language sql stable security invoker set search_path=''as $$
 select coalesce((select settings from public.scheduling_settings where user_id=auth.uid()),'{"work_start":540,"work_end":1020,"sleep_start":1380,"sleep_end":420,"break_start":720,"break_end":780,"gap_minutes":10,"max_daily_minutes":360,"work_days":[1,2,3,4,5]}'::jsonb);
$$;
create function public.save_work_settings(s jsonb)returns jsonb language plpgsql security definer set search_path=''as $$begin
 if auth.uid()is null then raise exception 'Sign in to save scheduling preferences';end if;perform public.validate_work_settings(s);
 insert into public.scheduling_settings values(auth.uid(),s,1)on conflict(user_id)do update set settings=excluded.settings,version=scheduling_settings.version+1;return s;
end;$$;
create function public.scheduling_context(p_start date,p_days integer,p_settings jsonb)returns jsonb language plpgsql security invoker set search_path=''as $$
declare owner_id uuid:=auth.uid();zone text;today date;last_day date;d date;daybody jsonb:='[]';busy jsonb:='[]';moves jsonb:='[]';tasks jsonb;s jsonb:=p_settings;lo timestamptz;hi timestamptz;a timestamptz;b timestamptz;r record;minutes int;days smallint[];warnings jsonb:='[]';reserved int;work_ok boolean;routine_count int;
begin
 if owner_id is null then raise exception 'Sign in to plan your schedule';end if;
 select coalesce(timezone,'UTC')into zone from public.user_settings where user_id=owner_id;zone:=coalesce(zone,'UTC');today:=(now()at time zone zone)::date;
 if p_days is null or p_days not between 1 and 7 or p_start is null or p_start<today or p_start>today+366 then raise exception 'Plan 1 to 7 future local dates within one year';end if;
 perform public.validate_work_settings(s);last_day:=p_start+p_days;lo:=p_start::timestamp at time zone zone;hi:=last_day::timestamp at time zone zone;
 select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'title',left(t.title,160),'due_date',t.due_date,'priority',t.priority,'estimated_minutes',t.estimated_minutes,'version',t.version,'goal_title',left(g.title,160),'goal_target_date',g.target_date,'steps','[]'::jsonb)order by t.due_date nulls last,t.id),'[]')into tasks
 from(select * from public.tasks where user_id=owner_id and completed_at is null and archived_at is null order by due_date nulls last,id limit 100)t left join public.goals g on g.user_id=owner_id and g.id=t.goal_id and g.archived_at is null and g.paused_at is null and g.completed_at is null;
 select coalesce(jsonb_agg(jsonb_build_object('id',i.event_id,'title',left(e.title,160),'start',i.starts_at,'end',i.ends_at,'kind','event','task_id',e.task_id,'version',e.version,'movable',e.task_id is not null and not e.all_day and e.recurrence_rule is null and e.series_id is null)order by i.starts_at),'[]')into busy
 from public.calendar_instances(lo,hi)i join public.calendar_events e on e.user_id=owner_id and e.id=i.event_id;
 if jsonb_array_length(busy)>500 then raise exception 'This window has too many calendar occurrences; choose fewer dates';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'title',left(e.title,160),'start',e.starts_at,'end',e.ends_at,'kind','event','task_id',e.task_id,'version',e.version,'movable',true)order by e.starts_at),'[]')into moves from(select e.* from public.calendar_events e join public.tasks t on t.user_id=owner_id and t.id=e.task_id where e.user_id=owner_id and t.completed_at is null and t.archived_at is null and not e.cancelled and not e.all_day and e.recurrence_rule is null and e.series_id is null and e.ends_at>=lo-interval '14 days'and e.starts_at<hi and e.ends_at-e.starts_at between interval '5 minutes'and interval '480 minutes'order by e.starts_at limit 100)e;
 for d in select generate_series(p_start,last_day-1,interval '1 day')::date loop
  a:=(d::timestamp+make_interval(mins=>(s->>'work_start')::int))at time zone zone;b:=(d::timestamp+make_interval(mins=>(s->>'work_end')::int))at time zone zone;reserved:=0;routine_count:=0;work_ok:=to_char(a at time zone zone,'HH24:MI')=to_char(d::timestamp+make_interval(mins=>(s->>'work_start')::int),'HH24:MI')and to_char(b at time zone zone,'HH24:MI')=to_char(d::timestamp+make_interval(mins=>(s->>'work_end')::int),'HH24:MI');
  if to_char(a at time zone zone,'HH24:MI')<>to_char(d::timestamp+make_interval(mins=>(s->>'work_start')::int),'HH24:MI')or to_char(b at time zone zone,'HH24:MI')<>to_char(d::timestamp+make_interval(mins=>(s->>'work_end')::int),'HH24:MI')then warnings:=warnings||jsonb_build_array(d::text||': working boundary crosses a skipped local time; this date is unavailable');end if;
  busy:=busy||jsonb_build_array(jsonb_build_object('id','break-'||d,'title','Preferred break','kind','break','start',(d::timestamp+make_interval(mins=>(s->>'break_start')::int))at time zone zone,'end',(d::timestamp+make_interval(mins=>(s->>'break_end')::int))at time zone zone,'task_id',null,'version',null,'movable',false));
  if(s->>'sleep_start')::int>(s->>'sleep_end')::int then
   busy:=busy||jsonb_build_array(jsonb_build_object('id','sleep-am-'||d,'title','Sleep','kind','sleep','start',d::timestamp at time zone zone,'end',(d::timestamp+make_interval(mins=>(s->>'sleep_end')::int))at time zone zone,'task_id',null,'version',null,'movable',false),jsonb_build_object('id','sleep-pm-'||d,'title','Sleep','kind','sleep','start',(d::timestamp+make_interval(mins=>(s->>'sleep_start')::int))at time zone zone,'end',(d+1)::timestamp at time zone zone,'task_id',null,'version',null,'movable',false));
  else busy:=busy||jsonb_build_array(jsonb_build_object('id','sleep-'||d,'title','Sleep','kind','sleep','start',(d::timestamp+make_interval(mins=>(s->>'sleep_start')::int))at time zone zone,'end',(d::timestamp+make_interval(mins=>(s->>'sleep_end')::int))at time zone zone,'task_id',null,'version',null,'movable',false));end if;
  for r in select * from public.routines where user_id=owner_id and archived_at is null and starts_on<=d and extract(dow from d)::int=any(scheduled_days)limit 101 loop
   routine_count:=routine_count+1;if routine_count>100 then raise exception 'Too many scheduled routines; choose a smaller window or archive unused routines';end if;
   select coalesce(r.estimated_minutes,sum(st.estimated_minutes),30)::int into minutes from public.routine_steps st where st.user_id=owner_id and st.routine_id=r.id and extract(dow from d)::int=any(st.scheduled_days);reserved:=reserved+minutes;
   if r.preferred_time is not null then busy:=busy||jsonb_build_array(jsonb_build_object('id',r.id||'@'||d,'title',left(r.title,160),'kind','routine','start',(d+r.preferred_time)at time zone zone,'end',((d+r.preferred_time)at time zone zone)+make_interval(mins=>minutes),'task_id',null,'version',r.version,'movable',false));
   else warnings:=warnings||jsonb_build_array(r.title||' on '||d||': no preferred time; its estimate reduces the daily budget but is not a timed commitment');end if;
  end loop;
  daybody:=daybody||jsonb_build_array(jsonb_build_object('date',d,'day_start',d::timestamp at time zone zone,'day_end',(d+1)::timestamp at time zone zone,'start',a,'end',b,'working',((s->'work_days') @> to_jsonb(extract(dow from d)::int))and work_ok,'reserved_minutes',reserved));
 end loop;
 return jsonb_build_object('timezone',zone,'today',today,'now',now(),'start_date',p_start,'end_date',last_day,'settings',s,'tasks',tasks,'busy',busy,'days',daybody,'movable',moves,'warnings',warnings);
end;$$;
create function public.schedule_proposal_records()returns jsonb language sql stable security invoker set search_path=''as $$select coalesce(jsonb_agg(to_jsonb(p)-'user_id'-'approved_payload'order by updated_at desc),'[]')from(select * from public.ai_proposals where user_id=auth.uid()and kind='schedule'order by updated_at desc limit 100)p;$$;
-- Preserve the Stage 4B API while preventing its generation-only undo from handling schedules.
alter function public.change_ai_proposal(uuid,integer,text,jsonb)rename to change_generation_proposal_v1;
revoke all on function public.change_generation_proposal_v1(uuid,integer,text,jsonb)from public,anon,authenticated;
create function public.change_ai_proposal(p_id uuid,p_version int,p_action text,p_payload jsonb default null)returns jsonb language plpgsql security definer set search_path=''as $$begin
 if not exists(select 1 from public.ai_proposals where user_id=auth.uid()and id=p_id and kind in('routine','goal'))then raise exception 'Generation proposal unavailable';end if;
 return public.change_generation_proposal_v1(p_id,p_version,p_action,p_payload);
end;$$;
revoke all on function public.change_ai_proposal(uuid,integer,text,jsonb)from public,anon;
grant execute on function public.change_ai_proposal(uuid,integer,text,jsonb)to authenticated;
create function public.validate_schedule_plan(p jsonb)returns void language plpgsql immutable set search_path=''as $$
declare o jsonb;allowed text[];
begin
 if p is null or length(p::text)>500000 or p->>'version' is distinct from '2'or p->>'action' is null or p->>'action'not in('day','week','find','breakdown','reschedule','prioritize','simplify','capture')or not public.ai_schema_matches(p->'operations',public.schedule_ops_schema())then raise exception 'Invalid scheduling preview';end if;
 if jsonb_typeof(p)is distinct from 'object'or exists(select 1 from jsonb_object_keys(p)k where k not in('version','action','start_date','end_date','settings','context','operations','warnings'))or not(p ?& array['version','action','start_date','end_date','settings','context','operations','warnings'])or jsonb_typeof(p->'context')is distinct from 'object'or jsonb_typeof(p->'warnings')is distinct from 'array'then raise exception 'Invalid scheduling preview fields';end if;
 perform public.validate_work_settings(p->'settings');
 if exists(select 1 from jsonb_array_elements(p->'operations')x group by x->>'key'having count(*)>1)then raise exception 'Changes need unique keys';end if;
 allowed:=case p->>'action' when 'capture'then array['task','event']when 'breakdown'then array['steps']when 'prioritize'then array['priority']when 'reschedule'then array['block','move']when 'simplify'then array['block','move']else array['block']end;
 for o in select value from jsonb_array_elements(p->'operations')loop
  if not(o->>'kind'=any(allowed))then raise exception 'Change is not allowed for this planning action';end if;
  if o->>'due_date'is not null and(o->>'due_date'!~'^\d{4}-\d{2}-\d{2}$'or(o->>'due_date')::date<'1900-01-01'or(o->>'due_date')::date>'2199-12-31')then raise exception 'Invalid task deadline';end if;
  if(o->>'starts_at'is null)<>(o->>'ends_at'is null)or o->>'starts_at'is not null and(o->>'starts_at'!~'^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:\d{2})$'or o->>'ends_at'!~'^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:\d{2})$')then raise exception 'Use timezone-aware start and end times';end if;
  if o->>'kind'in('block','move','priority','steps')and(o->>'task_id'is null or o->>'task_version'is null)then raise exception 'Existing changes need the original task and version';end if;
  if o->>'kind'in('task','event')and(o->>'task_id'is not null or o->>'event_id'is not null)then raise exception 'New captures cannot overwrite existing records';end if;
  if o->>'kind'='move'and(o->>'event_id'is null or o->>'event_version'is null)or o->>'kind'<>'move'and o->>'event_id'is not null then raise exception 'Only explicit move changes may reference existing events';end if;
 end loop;
end;$$;
create function public.finish_schedule_generation(p_owner uuid,p_request uuid,p_attempt uuid,p_plan jsonb,p_mode text,p_usage jsonb default '{}')returns jsonb language plpgsql security definer set search_path=''as $$declare msg jsonb;p public.ai_proposals;begin
 perform public.validate_schedule_plan(p_plan);if p_mode is null or p_mode not in('live','demo')then raise exception 'Invalid scheduling mode';end if;
 msg:=public.finish_ai_request(p_owner,p_request,p_attempt,'Scheduling preview ready. No planner records have changed.',null,p_usage);
 insert into public.ai_proposals(user_id,message_id,kind,payload,mode)values(p_owner,(msg->>'id')::uuid,'schedule',p_plan,p_mode)returning *into p;return to_jsonb(p)-'user_id'-'approved_payload';end;$$;
create function public.change_schedule_proposal(p_id uuid,p_version int,p_action text,p_payload jsonb default null)returns jsonb language plpgsql security definer set search_path=''as $$
declare owner_id uuid:=auth.uid();p public.ai_proposals;plan jsonb;ctx jsonb;o jsonb;other jsonb;b jsonb;day jsonb;t public.tasks;e public.calendar_events;start_time timestamptz;end_time timestamptz;gap interval;moved uuid[];root uuid;eventkey uuid;body jsonb;step jsonb;stepbody jsonb;pos int;taskids jsonb:='[]';eventids jsonb:='[]';daily numeric;used numeric;
begin
 if owner_id is null or p_version is null or p_action is null or p_action not in('edit','reject','approve')then raise exception 'Choose an authenticated proposal action';end if;
 perform 1 from public.profiles where user_id=owner_id for update;
 if not found then raise exception 'Complete your profile before approving schedules';end if;
 select *into p from public.ai_proposals where user_id=owner_id and id=p_id and kind='schedule'for update;if not found then raise exception 'Scheduling proposal unavailable';end if;
 if p_action='approve'and p.status='applied'then return to_jsonb(p)-'user_id'-'approved_payload';end if;
 if p.version is distinct from p_version then raise exception 'Proposal changed. Reload before saving';end if;if p.status<>'pending'then raise exception 'This proposal is no longer pending';end if;
 if p_action='reject'then update public.ai_proposals set status='dismissed',version=version+1,updated_at=now()where user_id=owner_id and id=p_id returning *into p;return to_jsonb(p)-'user_id'-'approved_payload';end if;
 plan:=coalesce(p_payload,p.payload);perform public.validate_schedule_plan(plan);
 if p_action='edit'then update public.ai_proposals set payload=plan,version=version+1,updated_at=now()where user_id=owner_id and id=p_id returning *into p;return to_jsonb(p)-'user_id'-'approved_payload';end if;
 if not exists(select 1 from jsonb_array_elements(plan->'operations')x where(x->>'include')::boolean)then raise exception 'Select at least one change';end if;
 ctx:=public.scheduling_context((plan->>'start_date')::date,(plan->>'end_date')::date-(plan->>'start_date')::date,plan->'settings');
 if ctx->>'timezone'is distinct from plan->'context'->>'timezone'then raise exception 'Account timezone changed. Generate a fresh preview';end if;
 gap:=make_interval(mins=>(plan->'settings'->>'gap_minutes')::int);
 select coalesce(array_agg((x->>'event_id')::uuid),'{}')into moved from jsonb_array_elements(plan->'operations')x where(x->>'include')::boolean and x->>'kind'='move';
 if cardinality(moved)<>(select count(distinct id)from unnest(moved)id)then raise exception 'An event can only move once';end if;
 -- Validate every selected change and the final graph before any write.
 for o in select value from jsonb_array_elements(plan->'operations')where(value->>'include')::boolean loop
  if o->>'task_id'is not null then select *into t from public.tasks where user_id=owner_id and id=(o->>'task_id')::uuid and completed_at is null and archived_at is null for update;if not found or t.version<>(o->>'task_version')::int then raise exception 'A task changed or is unavailable. Generate a fresh preview';end if;end if;
  if o->>'kind'='move'then select *into e from public.calendar_events where user_id=owner_id and id=(o->>'event_id')::uuid for update;if not found or e.version<>(o->>'event_version')::int or e.task_id is distinct from (o->>'task_id')::uuid or e.task_id is null or e.all_day or e.cancelled or e.series_id is not null or e.recurrence_rule is not null then raise exception 'Fixed or changed commitments cannot be moved by this preview';end if;end if;
  if o->>'kind'='steps'and not exists(select 1 from jsonb_array_elements(o->'steps')x where(x->>'include')::boolean)then raise exception 'Select a subtask';end if;
  if o->>'kind'in('priority','steps')and o->>'starts_at'is not null then raise exception 'Priority and breakdown changes cannot schedule events';end if;
  if o->>'starts_at'is null then if o->>'kind'in('block','move','event')then raise exception 'Choose a time for each block or event';end if;continue;end if;
  start_time:=(o->>'starts_at')::timestamptz;end_time:=(o->>'ends_at')::timestamptz;
  if end_time<=start_time or end_time-start_time>interval '8 hours'or start_time<now()then raise exception 'Choose a future block of up to eight hours with end after start';end if;
  select value into day from jsonb_array_elements(ctx->'days')where value->>'date'=(start_time at time zone(ctx->>'timezone'))::date::text;
  if day is null or not(day->>'working')::boolean or start_time<(day->>'start')::timestamptz or end_time>(day->>'end')::timestamptz then raise exception 'A block is outside the selected working hours';end if;
  if o->>'task_id'is not null and t.due_date>=(ctx->>'today')::date and end_time>((t.due_date+1)::timestamp at time zone(ctx->>'timezone'))then raise exception 'A block is after the original task deadline';end if;
  if o->>'kind'='task'and(o->>'due_date')::date>=(ctx->>'today')::date and end_time>(((o->>'due_date')::date+1)::timestamp at time zone(ctx->>'timezone'))then raise exception 'A captured block is after its task deadline';end if;
  for b in select value from jsonb_array_elements(ctx->'busy')loop
   if b->>'kind'='event'and(b->>'id')::uuid=any(moved)then continue;end if;
   if start_time<(b->>'end')::timestamptz+(case when b->>'kind'in('event','routine')then gap else interval '0'end) and end_time>(b->>'start')::timestamptz-(case when b->>'kind'in('event','routine')then gap else interval '0'end)then raise exception 'The schedule conflicts with a commitment, routine, sleep or break. Review or regenerate';end if;
  end loop;
  for other in select value from jsonb_array_elements(plan->'operations')where(value->>'include')::boolean and value->>'starts_at'is not null and value->>'key'<>o->>'key'loop
   if start_time<(other->>'ends_at')::timestamptz+gap and end_time>(other->>'starts_at')::timestamptz-gap then raise exception 'Selected changes overlap or leave no configured break';end if;
  end loop;
 end loop;
 for day in select value from jsonb_array_elements(ctx->'days')loop
  select coalesce(sum(extract(epoch from least((x->>'end')::timestamptz,(day->>'day_end')::timestamptz)-greatest((x->>'start')::timestamptz,(day->>'day_start')::timestamptz))/60),0)into used from jsonb_array_elements(ctx->'busy')x where x->>'kind'='event'and x->>'task_id'is not null and not((x->>'id')::uuid=any(moved))and(x->>'start')::timestamptz<(day->>'day_end')::timestamptz and(x->>'end')::timestamptz>(day->>'day_start')::timestamptz;
  select coalesce(sum(extract(epoch from(value->>'ends_at')::timestamptz-(value->>'starts_at')::timestamptz)/60),0)into daily from jsonb_array_elements(plan->'operations')where(value->>'include')::boolean and value->>'kind'<>'event'and value->>'starts_at'is not null and((value->>'starts_at')::timestamptz at time zone(ctx->>'timezone'))::date::text=day->>'date';
  if daily>0 and daily+used+(day->>'reserved_minutes')::int>(plan->'settings'->>'max_daily_minutes')::int+.001 then raise exception 'Daily task and routine time budget exceeded';end if;
 end loop;
 for o in select value from jsonb_array_elements(plan->'operations')where(value->>'include')::boolean loop
  root:=null;
  if o->>'task_id'is not null then select *into t from public.tasks where user_id=owner_id and id=(o->>'task_id')::uuid;root:=t.id;end if;
  if o->>'kind'='priority'then perform public.mutate_task('save',(select jsonb_build_object('id',t.id,'version',t.version,'title',t.title,'description',t.description,'priority',o->>'priority','category',t.category,'due_date',t.due_date,'estimated_minutes',t.estimated_minutes,'project_id',t.project_id,'recurrence_rule',t.recurrence_rule,'steps',coalesce((select jsonb_agg(to_jsonb(s)-'user_id'-'task_id'order by position)from public.task_steps s where user_id=owner_id and task_id=t.id),'[]'))),null,null);
  elsif o->>'kind'='steps'then
   select coalesce(jsonb_agg(to_jsonb(s)-'user_id'-'task_id'order by position),'[]'),coalesce(max(position),-1)+1 into stepbody,pos from public.task_steps s where user_id=owner_id and task_id=t.id;
   for step in select value from jsonb_array_elements(o->'steps')where(value->>'include')::boolean loop if not exists(select 1 from jsonb_array_elements(stepbody)x where lower(btrim(x->>'title'))=lower(btrim(step->>'title')))then stepbody:=stepbody||jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'title',step->>'title','position',pos,'completed_at',null));pos:=pos+1;end if;end loop;
   perform public.mutate_task('save',jsonb_build_object('id',t.id,'version',t.version,'title',t.title,'description',t.description,'priority',t.priority,'category',t.category,'due_date',t.due_date,'estimated_minutes',t.estimated_minutes,'project_id',t.project_id,'recurrence_rule',t.recurrence_rule,'steps',stepbody),null,null);
  elsif o->>'kind'='task'then root:=gen_random_uuid();perform public.mutate_task('save',o||jsonb_build_object('id',root,'version',null,'steps','[]'::jsonb),null,null);
  end if;
  if root is not null then taskids:=taskids||jsonb_build_array(root);end if;
  if o->>'starts_at'is not null then
   eventkey:=gen_random_uuid();body:='{}';if o->>'kind'='move'then select to_jsonb(ce)-'user_id'into body from public.calendar_events ce where user_id=owner_id and id=(o->>'event_id')::uuid;eventkey:=(o->>'event_id')::uuid;end if;
   body:=body||jsonb_build_object('id',eventkey,'version',case when o->>'kind'='move'then(o->>'event_version')::int else 0 end,'title',o->>'title','starts_at',o->>'starts_at','ends_at',o->>'ends_at','timezone',ctx->>'timezone','task_id',root,'all_day',false,'category',case when o->>'kind'='move'then body->>'category'else o->>'category'end,'notes',case when o->>'kind'='move'then body->>'notes'else o->>'description'end);
   -- Final graph was checked under the profile lock; allow temporary old/new move overlaps inside this transaction only.
   perform public.mutate_calendar('save',body,'series',null,true);eventids:=eventids||jsonb_build_array(eventkey);
  end if;
 end loop;
 update public.ai_proposals set payload=plan,approved_payload=plan,status='applied',version=version+1,updated_at=now(),result=jsonb_build_object('task_ids',taskids,'event_ids',eventids)where user_id=owner_id and id=p_id returning *into p;return to_jsonb(p)-'user_id'-'approved_payload';
end;$$;
revoke all on function public.work_settings_schema(),public.schedule_ops_schema(),public.validate_work_settings(jsonb),public.work_settings(),public.save_work_settings(jsonb),public.scheduling_context(date,integer,jsonb),public.schedule_proposal_records(),public.validate_schedule_plan(jsonb),public.finish_schedule_generation(uuid,uuid,uuid,jsonb,text,jsonb),public.change_schedule_proposal(uuid,integer,text,jsonb)from public,anon,authenticated;
grant execute on function public.validate_work_settings(jsonb),public.work_settings(),public.save_work_settings(jsonb),public.scheduling_context(date,integer,jsonb),public.schedule_proposal_records(),public.change_schedule_proposal(uuid,integer,text,jsonb)to authenticated;
grant execute on function public.finish_schedule_generation(uuid,uuid,uuid,jsonb,text,jsonb)to service_role;
commit;
