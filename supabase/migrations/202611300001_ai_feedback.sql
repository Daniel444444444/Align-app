begin;

create table public.feedback_settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  proactive boolean not null default false,
  daily boolean not null default true,
  weekly boolean not null default true,
  share_analytics boolean not null default false,
  version integer not null default 1
);
alter table public.feedback_settings enable row level security;
create policy own_feedback_settings on public.feedback_settings for select to authenticated using(user_id=auth.uid());
revoke all on public.feedback_settings from public, anon, authenticated;
grant select on public.feedback_settings to authenticated;

create function public.feedback_preferences() returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  return coalesce((select to_jsonb(s)-'user_id' from public.feedback_settings s where user_id=auth.uid()),
    '{"proactive":false,"daily":true,"weekly":true,"share_analytics":false,"version":0}'::jsonb);
end; $$;
create function public.save_feedback_preferences(p_settings jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare owner_id uuid:=auth.uid(); old_version int;
begin
  if owner_id is null then raise exception 'Authentication required'; end if;
  perform 1 from public.profiles where user_id=owner_id for update;
  if not found then raise exception 'Profile required'; end if;
  if p_settings is null or jsonb_typeof(p_settings)<>'object' or
    (select count(*) from jsonb_object_keys(p_settings))<>5 or
    not(p_settings ?& array['proactive','daily','weekly','share_analytics','version']) or
    exists(select 1 from jsonb_each(p_settings) e where e.key<>'version' and jsonb_typeof(e.value)<>'boolean') or
    jsonb_typeof(p_settings->'version')<>'number' or (p_settings->>'version')!~'^\d+$' then raise exception 'Invalid feedback preferences'; end if;
  select version into old_version from public.feedback_settings where user_id=owner_id;
  if coalesce(old_version,0)<>(p_settings->>'version')::int then raise exception 'Feedback settings changed; reload'; end if;
  insert into public.feedback_settings(user_id,proactive,daily,weekly,share_analytics,version)
    values(owner_id,(p_settings->>'proactive')::boolean,(p_settings->>'daily')::boolean,(p_settings->>'weekly')::boolean,(p_settings->>'share_analytics')::boolean,coalesce(old_version,0)+1)
    on conflict(user_id) do update set proactive=excluded.proactive,daily=excluded.daily,weekly=excluded.weekly,share_analytics=excluded.share_analytics,version=excluded.version;
  return (select to_jsonb(s)-'user_id' from public.feedback_settings s where user_id=owner_id);
end; $$;

-- The browser cannot submit analytics as model context. Both clients use this caller-scoped whitelist.
create function public.feedback_context(p_week date) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare owner_id uuid:=auth.uid(); zone text; today date; last_day date; result jsonb; goals jsonb;
begin
  if owner_id is null then raise exception 'Authentication required'; end if;
  select coalesce(timezone,'UTC') into zone from public.user_settings where user_id=owner_id;
  zone:=coalesce(zone,'UTC'); today:=(now() at time zone zone)::date; last_day:=least(p_week+6,today);
  if p_week is null or extract(isodow from p_week)<>1 or p_week>today or p_week<today-91 then raise exception 'Choose a Monday-start week within the last thirteen weeks'; end if;
  if (select count(*) from public.task_completion_facts where user_id=owner_id and completed_on between p_week and last_day)>3000
    or (select count(*) from public.routine_occurrences where user_id=owner_id and occurrence_date between p_week and last_day)>1000
    or (select count(*) from public.habits where user_id=owner_id)>300
    or (select count(*) from public.goals where user_id=owner_id)>200
    or (select count(*) from public.tasks where user_id=owner_id and completed_at is null and archived_at is null and due_date between today and today+7)>1000
    then raise exception 'Too many records for a bounded feedback review'; end if;
  with gm as (
    select g.*,coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'title',left(m.title,160),
      'completed_on',(m.completed_at at time zone zone)::date,'percent',case when m.completed_at is not null then 100
       else coalesce((select case when count(*)=0 then 0 when count(*) filter(where t.completed_at is not null)=count(*) then 100
        else least(99,round(100.0*count(*) filter(where t.completed_at is not null)/count(*))) end
        from public.tasks t where t.user_id=owner_id and t.milestone_id=m.id and t.archived_at is null),0) end) order by m.position,m.id)
       from public.milestones m where m.user_id=owner_id and m.goal_id=g.id),'[]'::jsonb) as ms
    from public.goals g where g.user_id=owner_id
  ) select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'title',left(g.title,160),'kind',g.kind,'achieved',g.completed_at is not null,
    'current',case when g.kind='numerical' then coalesce((select sum(value) from public.goal_progress_logs where user_id=owner_id and goal_id=g.id and entry_kind='amount'),0)
    when g.kind='consistency' then (select count(distinct d) from (
      select l.log_date as d from public.goal_habits gh join public.habit_logs l on l.user_id=gh.user_id and l.habit_id=gh.habit_id
       cross join lateral (select public.habit_rule(l.habit_id,l.log_date) as r) x
       where gh.user_id=owner_id and gh.goal_id=g.id and l.log_date between greatest(g.starts_on,date_trunc('week',today::timestamp)::date) and today
       and x.r is not null and x.r->>'archived_at' is null and l.value>=coalesce((x.r->>'target')::numeric,1)
      union select o.occurrence_date from public.goal_routines gr join public.routine_occurrences o on o.user_id=gr.user_id and o.routine_id=gr.routine_id
       where gr.user_id=owner_id and gr.goal_id=g.id and o.completed_at is not null and o.skipped_at is null
       and o.occurrence_date between greatest(g.starts_on,date_trunc('week',today::timestamp)::date) and today
    ) dates) else coalesce((select sum((m->>'percent')::numeric/100) from jsonb_array_elements(g.ms)m),0)
      +(select count(*) from public.tasks t where t.user_id=owner_id and t.goal_id=g.id and t.archived_at is null and t.completed_at is not null
        and not exists(select 1 from public.milestones m where m.user_id=owner_id and m.goal_id=g.id and m.id=t.milestone_id)) end,
    'target',case when g.kind='milestone' then jsonb_array_length(g.ms)+(select count(*) from public.tasks t where t.user_id=owner_id and t.goal_id=g.id and t.archived_at is null
      and not exists(select 1 from public.milestones m where m.user_id=owner_id and m.goal_id=g.id and m.id=t.milestone_id))
      else coalesce(g.target_value,case when g.kind='consistency' then 4 else 0 end) end,'milestones',g.ms) order by g.id),'[]'::jsonb) into goals from gm g;
  result:=jsonb_build_object('today',today,'timezone',zone,'from',p_week,'to',last_day,'goals',goals,
    'tasks',coalesce((select jsonb_agg(jsonb_build_object('id',task_id,'title',left(title,160),'date',completed_on,'due',due_date,'known',deadline_known) order by completed_on,task_id)
      from public.task_completion_facts where user_id=owner_id and completed_on between p_week and last_day),'[]'::jsonb),
    'routines',coalesce((select jsonb_agg(jsonb_build_object('id',o.routine_id,'title',left(coalesce(o.definition->>'title','Routine'),160),'date',o.occurrence_date,
      'time',o.definition->>'preferred_time','done',(select count(*) from public.routine_step_logs l where l.user_id=owner_id and l.occurrence_id=o.id and exists(select 1 from jsonb_array_elements(coalesce(o.definition->'steps','[]'::jsonb)) step where (step->>'id')::uuid=l.snapshot_step_id)),
      'total',jsonb_array_length(coalesce(o.definition->'steps','[]'::jsonb)),'skipped',o.skipped_at is not null,'complete',o.completed_at is not null) order by o.occurrence_date,o.id)
      from public.routine_occurrences o where o.user_id=owner_id and o.occurrence_date between p_week and last_day),'[]'::jsonb),
    'habits',coalesce((select jsonb_agg(jsonb_build_object('id',h.id,'title',left(h.title,160),'date',d::date,
      'active',x.r is not null and x.r->>'archived_at' is null,'scheduled',x.r is not null and x.r->>'archived_at' is null and (x.r->'scheduled_days')@>to_jsonb(extract(dow from d)::int),
      'complete',x.r is not null and x.r->>'archived_at' is null and coalesce(l.value,0)>=coalesce((x.r->>'target')::numeric,1),
      'frequency',coalesce(x.r->>'frequency','daily'),'quota',coalesce((x.r->>'sessions_per_week')::int,0)) order by h.id,d)
      from public.habits h cross join generate_series(p_week::timestamp,last_day::timestamp,interval '1 day')d
      cross join lateral (select public.habit_rule(h.id,d::date) as r)x
      left join public.habit_logs l on l.user_id=owner_id and l.habit_id=h.id and l.log_date=d::date where h.user_id=owner_id),'[]'::jsonb),
    'deadlines',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',left(title,160),'date',date,'kind',kind) order by date,id) from (
      select id,title,due_date as date,'task' as kind from public.tasks where user_id=owner_id and completed_at is null and archived_at is null and due_date between today and today+7
      union all select id,title,target_date,'goal' from public.goals where user_id=owner_id and completed_at is null and archived_at is null and paused_at is null and target_date between today and today+7
      union all select m.id,m.title,m.target_date,'milestone' from public.milestones m join public.goals g on g.id=m.goal_id and g.user_id=m.user_id where m.user_id=owner_id and m.completed_at is null and g.completed_at is null and g.archived_at is null and g.paused_at is null and m.target_date between today and today+7
    ) due),'[]'::jsonb));
  if length(result::text)>1000000 then raise exception 'Review records exceed safe context size'; end if;
  return result;
end; $$;

create table public.feedback_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  message_id uuid not null unique,
  question text not null,
  mode text not null check(mode in('demo','live')),
  summary jsonb not null,
  insights jsonb not null,
  created_at timestamptz not null default now(),
  foreign key(user_id,message_id) references public.ai_messages(user_id,id) on delete cascade
);
alter table public.feedback_reports enable row level security;
create policy own_feedback_reports on public.feedback_reports for select to authenticated using(user_id=auth.uid());
revoke all on public.feedback_reports from public,anon,authenticated;
grant select on public.feedback_reports to authenticated;
create function public.feedback_report_records() returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(r)-'user_id' order by r.created_at desc),'[]'::jsonb) from
    (select * from public.feedback_reports where user_id=auth.uid() order by created_at desc limit 50)r;
$$;
create function public.finish_feedback(p_owner uuid,p_request uuid,p_attempt uuid,p_question text,p_mode text,p_summary jsonb,p_insights jsonb,p_settings_version int) returns jsonb language plpgsql security definer set search_path='' as $$
declare msg jsonb; report public.feedback_reports; settings jsonb;
begin
  -- Only service_role has execute permission; browser roles cannot finalize.
  perform 1 from public.profiles where user_id=p_owner for update;
  settings:=coalesce((select to_jsonb(s) from public.feedback_settings s where user_id=p_owner),'{"version":0,"share_analytics":false}'::jsonb);
  if (settings->>'version')::int<>p_settings_version or (p_mode='live' and not(settings->>'share_analytics')::boolean) then raise exception 'Feedback permissions changed'; end if;
  if length(p_summary::text)>1000000 or jsonb_typeof(p_insights)<>'array' or jsonb_array_length(p_insights) not between 1 and 6 or
    exists(select 1 from jsonb_array_elements(p_insights)i where length(i->>'text') not between 1 and 700 or not exists(select 1 from jsonb_array_elements(p_summary->'evidence')e where e->>'key'=i->>'evidence_key')) then raise exception 'Invalid feedback'; end if;
  msg:=public.finish_ai_request(p_owner,p_request,p_attempt,'Weekly reflection saved. See Weekly review for its evidence and suggestions.',null,'{}'::jsonb);
  update public.ai_conversations set title=left('Weekly review · '||p_question,60) where user_id=p_owner and id=(msg->>'conversation_id')::uuid;
  insert into public.feedback_reports(user_id,message_id,question,mode,summary,insights) values(p_owner,(msg->>'id')::uuid,p_question,p_mode,p_summary,p_insights) returning * into report;
  return to_jsonb(report)-'user_id';
end; $$;
revoke all on function public.feedback_preferences(),public.save_feedback_preferences(jsonb),public.feedback_context(date),public.feedback_report_records(),public.finish_feedback(uuid,uuid,uuid,text,text,jsonb,jsonb,integer) from public,anon,authenticated;
grant execute on function public.feedback_preferences(),public.save_feedback_preferences(jsonb),public.feedback_context(date),public.feedback_report_records() to authenticated;
grant execute on function public.finish_feedback(uuid,uuid,uuid,text,text,jsonb,jsonb,integer) to service_role;
commit;
