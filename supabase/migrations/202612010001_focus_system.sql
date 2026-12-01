begin;
alter table public.focus_sessions
  add column kind text not null default 'focus' check(kind in('focus','short_break','long_break')),
  add column status text not null default 'cancelled' check(status in('running','paused','completed','cancelled')),
  add column elapsed_ms bigint not null default 0 check(elapsed_ms>=0),
  add column resumed_at timestamptz,
  add column paused_at timestamptz,
  add column expected_end_at timestamptz,
  add column ended_at timestamptz,
  add column timezone text not null default 'UTC',
  add column version integer not null default 1,
  add column task_title text,
  add column goal_title text,
  add column segments jsonb not null default '[]' check(jsonb_typeof(segments)='array');
-- Preserve old completions. Unfinished pre-timer rows have no reliable running clock.
update public.focus_sessions s set status=case when completed_at is not null then 'completed' else 'cancelled' end,
  elapsed_ms=elapsed_seconds::bigint*1000,ended_at=completed_at,
  timezone=coalesce((select timezone from public.user_settings where user_id=s.user_id),'UTC'),
  task_title=(select title from public.tasks where user_id=s.user_id and id=s.task_id),
  goal_title=(select title from public.goals where user_id=s.user_id and id=s.goal_id);
create unique index one_active_focus on public.focus_sessions(user_id) where status in('running','paused');
revoke insert,update,delete on public.focus_sessions from authenticated,anon,public;

create table public.screen_time_days (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  log_date date not null,minutes integer not null check(minutes between 0 and 1440),
  distracting_minutes integer not null check(distracting_minutes between 0 and minutes),
  version integer not null default 1,primary key(user_id,log_date)
);
create table public.screen_time_plans (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  title text not null default '' check(length(title)<=160),target_minutes integer check(target_minutes between 0 and 1440),version integer not null default 1
);
alter table public.screen_time_days enable row level security;
alter table public.screen_time_plans enable row level security;
create policy own_screen_days on public.screen_time_days for select to authenticated using(user_id=auth.uid());
create policy own_screen_plan on public.screen_time_plans for select to authenticated using(user_id=auth.uid());
revoke all on public.screen_time_days,public.screen_time_plans from public,anon,authenticated;
grant select on public.screen_time_days,public.screen_time_plans to authenticated;

create function public.focus_records() returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'Sign in to use focus'; end if;
  return jsonb_build_object('sessions',coalesce((select jsonb_agg(to_jsonb(s)-'user_id' order by started_at desc,id) from public.focus_sessions s where user_id=auth.uid()),'[]'::jsonb),
    'screen_days',coalesce((select jsonb_agg(to_jsonb(d)-'user_id' order by log_date desc) from public.screen_time_days d where user_id=auth.uid()),'[]'::jsonb),
    'screen_plan',coalesce((select to_jsonb(p)-'user_id' from public.screen_time_plans p where user_id=auth.uid()),'{"title":"","target_minutes":null,"version":0}'::jsonb),
    'server_now',clock_timestamp());
end; $$;

create function public.mutate_focus(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare owner_id uuid:=auth.uid(); sid uuid; action text; expected int; s public.focus_sessions; stamp timestamptz;
  extra_ms bigint; stop_at timestamptz; task uuid; goal uuid; plan_seconds int; session_kind text; zone text;
begin
  if owner_id is null then raise exception 'Sign in to change focus'; end if;
  perform 1 from public.profiles where user_id=owner_id for update;
  if not found then raise exception 'Complete your profile first'; end if;
  if jsonb_typeof(p_command) is distinct from 'object' or length(p_command::text)>2000 or
    not(p_command ?& array['action','id','version']) or exists(select 1 from jsonb_object_keys(p_command)k where k not in('action','id','version','kind','planned_seconds','task_id','goal_id'))
    or coalesce(p_command->>'version','')!~'^\d+$' then raise exception 'Choose a valid focus action'; end if;
  action:=p_command->>'action';sid:=(p_command->>'id')::uuid;expected:=(p_command->>'version')::int;
  if sid is null or action is null or action not in('start','pause','resume','complete','cancel') then raise exception 'Choose a valid focus action'; end if;
  select * into s from public.focus_sessions where user_id=owner_id and id=sid for update;
  stamp:=clock_timestamp();
  if action='start' then
    plan_seconds:=(p_command->>'planned_seconds')::int;session_kind:=p_command->>'kind';task:=(p_command->>'task_id')::uuid;goal:=(p_command->>'goal_id')::uuid;
    if expected<>0 or plan_seconds is null or plan_seconds not between 60 and 14400 or session_kind is null or session_kind not in('focus','short_break','long_break') then raise exception 'Choose a duration from 1 to 240 minutes'; end if;
    if s.id is not null then
      if s.planned_seconds<>plan_seconds or s.kind<>session_kind or s.task_id is distinct from task or s.goal_id is distinct from goal then raise exception 'This start request belongs to another session'; end if;
      return public.focus_records();
    end if;
    if exists(select 1 from public.focus_sessions where user_id=owner_id and status in('running','paused')) then raise exception 'A session is already active. Resume or end it first.'; end if;
    if task is not null and not exists(select 1 from public.tasks where user_id=owner_id and id=task and archived_at is null)
      or goal is not null and not exists(select 1 from public.goals where user_id=owner_id and id=goal and archived_at is null) then raise exception 'A linked task or goal is unavailable'; end if;
    select coalesce(timezone,'UTC') into zone from public.user_settings where user_id=owner_id;
    insert into public.focus_sessions(id,user_id,task_id,goal_id,task_title,goal_title,planned_seconds,kind,status,started_at,resumed_at,expected_end_at,timezone)
      values(sid,owner_id,task,goal,(select left(title,160) from public.tasks where user_id=owner_id and id=task),(select left(title,160) from public.goals where user_id=owner_id and id=goal),plan_seconds,session_kind,'running',stamp,stamp,stamp+plan_seconds*interval '1 second',coalesce(zone,'UTC'));
  else
    if s.id is null then raise exception 'This session is unavailable. Refresh focus.'; end if;
    if s.status=(case action when 'pause' then 'paused' when 'resume' then 'running' when 'complete' then 'completed' else 'cancelled' end)
       and (s.version=expected+1 or s.status in('completed','cancelled')) then return public.focus_records(); end if;
    if s.version<>expected or s.status not in('running','paused') then raise exception 'This session changed. Refresh focus and try again.'; end if;
    if action='resume' then
      if s.status<>'paused' or s.elapsed_ms>=s.planned_seconds::bigint*1000 then raise exception 'The timer has finished. Confirm completion or discard it.'; end if;
      update public.focus_sessions set status='running',resumed_at=stamp,paused_at=null,expected_end_at=stamp+(planned_seconds::bigint*1000-elapsed_ms)*interval '1 millisecond',version=version+1 where user_id=owner_id and id=sid;
    else
      extra_ms:=case when s.status='running' then greatest(0,least(s.planned_seconds::bigint*1000-s.elapsed_ms,floor(extract(epoch from(stamp-s.resumed_at))*1000)::bigint)) else 0 end;
      if extra_ms>0 then
        stop_at:=s.resumed_at+extra_ms*interval '1 millisecond';
        s.segments:=s.segments||jsonb_build_array(jsonb_build_object('start',s.resumed_at,'end',stop_at));
      end if;
      if action='pause' and jsonb_array_length(s.segments)>1000 then raise exception 'End this session before adding more pauses.'; end if;
      update public.focus_sessions set elapsed_ms=s.elapsed_ms+extra_ms,elapsed_seconds=floor((s.elapsed_ms+extra_ms)/1000.0)::int,segments=s.segments,
        status=case action when 'pause' then 'paused' when 'complete' then 'completed' else 'cancelled' end,
        paused_at=case when action='pause' then stamp else s.paused_at end,resumed_at=null,expected_end_at=null,
        ended_at=case when action<>'pause' then coalesce(stop_at,(s.segments->-1->>'end')::timestamptz,stamp) else null end,
        completed_at=case when action='complete' then coalesce(stop_at,(s.segments->-1->>'end')::timestamptz,stamp) else null end,
        version=version+1 where user_id=owner_id and id=sid;
    end if;
  end if;
  return public.focus_records();
end; $$;

create function public.save_screen_day(p_day jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare owner_id uuid:=auth.uid(); day date; total int; distracting int; expected int; old_version int;
begin
  if owner_id is null then raise exception 'Sign in to save manual screen time'; end if;
  perform 1 from public.profiles where user_id=owner_id for update;if not found then raise exception 'Complete your profile first'; end if;
  if jsonb_typeof(p_day) is distinct from 'object' or not(p_day ?& array['log_date','minutes','distracting_minutes','version']) or (select count(*) from jsonb_object_keys(p_day))<>4
    or exists(select 1 from jsonb_each(p_day)e where e.key<>'log_date' and (jsonb_typeof(e.value)<>'number' or e.value::text!~'^\d+$')) then raise exception 'Enter valid manual minutes'; end if;
  day:=(p_day->>'log_date')::date;total:=(p_day->>'minutes')::int;distracting:=(p_day->>'distracting_minutes')::int;expected:=(p_day->>'version')::int;
  if day is null or day>public.goal_today() or day<public.goal_today()-365 or total not between 0 and 1440 or distracting not between 0 and total then raise exception 'Choose a recorded date within a year and valid minutes'; end if;
  select version into old_version from public.screen_time_days where user_id=owner_id and log_date=day;
  if coalesce(old_version,0)<>expected then raise exception 'This manual entry changed. Refresh focus.'; end if;
  insert into public.screen_time_days(user_id,log_date,minutes,distracting_minutes,version)values(owner_id,day,total,distracting,expected+1)
    on conflict(user_id,log_date) do update set minutes=excluded.minutes,distracting_minutes=excluded.distracting_minutes,version=excluded.version;
  return public.focus_records();
end; $$;
create function public.save_screen_plan(p_plan jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare owner_id uuid:=auth.uid(); expected int; old_version int; target int; title text;
begin
  if owner_id is null then raise exception 'Sign in to save a distraction plan'; end if;
  perform 1 from public.profiles where user_id=owner_id for update;if not found then raise exception 'Complete your profile first'; end if;
  if jsonb_typeof(p_plan) is distinct from 'object' or not(p_plan ?& array['title','target_minutes','version']) or (select count(*) from jsonb_object_keys(p_plan))<>3
    or jsonb_typeof(p_plan->'title')<>'string' or length(p_plan->>'title')>160 or coalesce(p_plan->>'version','')!~'^\d+$'
    or jsonb_typeof(p_plan->'target_minutes') not in('null','number') or (p_plan->>'target_minutes') is not null and (p_plan->>'target_minutes')!~'^\d+$' then raise exception 'Enter a valid distraction plan'; end if;
  expected:=(p_plan->>'version')::int;target:=(p_plan->>'target_minutes')::int;title:=btrim(p_plan->>'title');
  if target is not null and(target not between 0 and 1440 or title='') then raise exception 'Name your plan and choose minutes from 0 to 1440'; end if;
  select version into old_version from public.screen_time_plans where user_id=owner_id;
  if coalesce(old_version,0)<>expected then raise exception 'This plan changed. Refresh focus.'; end if;
  insert into public.screen_time_plans(user_id,title,target_minutes,version)values(owner_id,title,target,expected+1)
    on conflict(user_id) do update set title=excluded.title,target_minutes=excluded.target_minutes,version=excluded.version;
  return public.focus_records();
end; $$;
revoke all on function public.focus_records(),public.mutate_focus(jsonb),public.save_screen_day(jsonb),public.save_screen_plan(jsonb) from public,anon,authenticated;
grant execute on function public.focus_records(),public.mutate_focus(jsonb),public.save_screen_day(jsonb),public.save_screen_plan(jsonb) to authenticated;
commit;
