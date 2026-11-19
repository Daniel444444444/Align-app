begin;

alter table public.routines
  add column category text not null default '',
  add column icon text not null default 'sun',
  add column color text not null default 'violet',
  add column schedule_type text not null default 'daily' check (schedule_type in ('daily', 'weekly')),
  add column reminder_minutes integer[] not null default '{}' check (0 <= all(reminder_minutes) and array_position(reminder_minutes, null) is null),
  add column archived_at timestamptz,
  add column starts_on date not null default current_date,
  add column version integer not null default 1;
alter table public.routine_steps add column estimated_minutes integer check (estimated_minutes between 1 and 1440);
alter table public.routine_occurrences
  add column definition jsonb not null default '{}' check (jsonb_typeof(definition) = 'object'),
  add column timezone text not null default 'UTC',
  add column skipped_at timestamptz,
  add column started_at timestamptz,
  add column version integer not null default 1;
alter table public.routine_step_logs add column snapshot_step_id uuid;
update public.routine_step_logs set snapshot_step_id = coalesce(step_id, nullif(step_snapshot->>'id', '')::uuid, id);
create unique index routine_log_snapshot_identity on public.routine_step_logs(user_id, occurrence_id, snapshot_step_id);
update public.routine_occurrences o set started_at=coalesce(o.completed_at, (select min(l.completed_at) from public.routine_step_logs l where l.user_id=o.user_id and l.occurrence_id=o.id));
update public.routines r set category = coalesce(c.title, '') from public.categories c where c.user_id=r.user_id and c.id=r.category_id;
update public.routines r set starts_on = least(
  coalesce((select min(o.occurrence_date) from public.routine_occurrences o where o.user_id=r.user_id and o.routine_id=r.id), current_date),
  (now() at time zone coalesce((select s.timezone from public.user_settings s where s.user_id=r.user_id), 'UTC'))::date);

create function public.routine_definition(p_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select (to_jsonb(r) - 'user_id') || jsonb_build_object('steps', coalesce((
    select jsonb_agg(to_jsonb(s) - 'user_id' - 'routine_id' order by s.position, s.id)
    from public.routine_steps s where s.user_id=auth.uid() and s.routine_id=r.id), '[]'::jsonb))
  from public.routines r where r.user_id=auth.uid() and r.id=p_id;
$$;

-- Preserve existing dated records before any definition editing becomes available.
update public.routine_occurrences o set timezone=coalesce(s.timezone, 'UTC')
from public.user_settings s where s.user_id=o.user_id;
update public.routine_occurrences o set definition=(to_jsonb(r) - 'user_id') || jsonb_build_object('steps', coalesce((
  select jsonb_agg((to_jsonb(step) - 'user_id' - 'routine_id') || coalesce((
    select l.step_snapshot from public.routine_step_logs l
    where l.user_id=o.user_id and l.occurrence_id=o.id and l.step_id=step.id and l.step_snapshot <> '{}'::jsonb limit 1), '{}'::jsonb)
    order by step.position, step.id)
  from public.routine_steps step where step.user_id=o.user_id and step.routine_id=o.routine_id
    and extract(dow from o.occurrence_date)::integer=any(step.scheduled_days)), '[]'::jsonb))
from public.routines r where r.user_id=o.user_id and r.id=o.routine_id;

create function public.routine_records() returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid := auth.uid(); zone text; today date; r record; body jsonb;
begin
  if owner_id is null then raise exception 'Sign in to load routines'; end if;
  perform 1 from public.profiles where user_id=owner_id for update;
  select coalesce(timezone, 'UTC') into zone from public.user_settings where user_id=owner_id;
  zone := coalesce(zone, 'UTC'); today := (now() at time zone zone)::date;
  -- Older onboarding clients insert an occurrence without the new snapshot fields.
  update public.routines definition_row set starts_on=least(definition_row.starts_on,o.occurrence_date)
    from public.routine_occurrences o where o.user_id=owner_id and definition_row.user_id=owner_id and definition_row.id=o.routine_id and o.definition='{}'::jsonb;
  for r in select * from public.routine_occurrences where user_id=owner_id and definition='{}'::jsonb loop
    body := public.routine_definition(r.routine_id);
    body := body || jsonb_build_object('steps', coalesce((select jsonb_agg(step order by (step->>'position')::integer)
      from jsonb_array_elements(body->'steps') step
      where (step->'scheduled_days') @> to_jsonb(extract(dow from r.occurrence_date)::integer)), '[]'::jsonb));
    update public.routine_occurrences set definition=body, timezone=zone where user_id=owner_id and id=r.id;
  end loop;
  for r in select * from public.routines where user_id=owner_id and archived_at is null
    and starts_on <= today and extract(dow from today)::integer=any(scheduled_days)
  loop
    body := public.routine_definition(r.id);
    body := body || jsonb_build_object('steps', coalesce((select jsonb_agg(step order by (step->>'position')::integer)
      from jsonb_array_elements(body->'steps') step
      where (step->'scheduled_days') @> to_jsonb(extract(dow from today)::integer)), '[]'::jsonb));
    insert into public.routine_occurrences(user_id, routine_id, occurrence_date, definition, timezone)
      values(owner_id, r.id, today, body, zone) on conflict(user_id, routine_id, occurrence_date) do nothing;
  end loop;
  return jsonb_build_object(
    'definitions', coalesce((select jsonb_agg(public.routine_definition(id) order by title, id) from public.routines where user_id=owner_id), '[]'::jsonb),
    'occurrences', coalesce((select jsonb_agg((to_jsonb(o) - 'user_id') || jsonb_build_object(
      'title', o.definition->>'title', 'steps', coalesce((select jsonb_agg(step || jsonb_build_object('completed_at', (
        select l.completed_at from public.routine_step_logs l where l.user_id=owner_id and l.occurrence_id=o.id
          and l.snapshot_step_id=(step->>'id')::uuid)) order by (step->>'position')::integer)
        from jsonb_array_elements(o.definition->'steps') step), '[]'::jsonb)) order by o.occurrence_date desc, o.id)
      from public.routine_occurrences o where o.user_id=owner_id), '[]'::jsonb));
end;
$$;

create function public.mutate_routine(p_action text, p_routine jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid := auth.uid(); root uuid := (p_routine->>'id')::uuid;
  base public.routines; expected integer := coalesce((p_routine->>'version')::integer, 0);
  zone text; today date; days smallint[]; step jsonb; step_days smallint[]; key uuid; category_key uuid;
begin
  if owner_id is null then raise exception 'Sign in to change routines'; end if;
  if p_action not in ('save','archive','restore','delete') or root is null then raise exception 'Choose a valid routine action'; end if;
  perform 1 from public.profiles where user_id=owner_id for update;
  if not found then raise exception 'Finish onboarding before editing routines'; end if;
  select coalesce(timezone, 'UTC') into zone from public.user_settings where user_id=owner_id;
  today := (now() at time zone coalesce(zone, 'UTC'))::date;
  select * into base from public.routines where user_id=owner_id and id=root for update;
  if found then
    if base.version <> expected then raise exception 'This routine changed in another window. Refresh and reopen it.'; end if;
  elsif expected <> 0 or p_action <> 'save' then raise exception 'This routine is unavailable. Refresh your library.';
  end if;
  if p_action='delete' then
    delete from public.routines where user_id=owner_id and id=root;
    return public.routine_records();
  elsif p_action in ('archive','restore') then
    update public.routines set archived_at=case when p_action='archive' then now() end, version=version+1 where user_id=owner_id and id=root;
    return public.routine_records();
  end if;
  if nullif(btrim(p_routine->>'title'), '') is null or length(p_routine->>'title')>160 then raise exception 'Enter a routine name of up to 160 characters'; end if;
  days := array(select distinct value::smallint from jsonb_array_elements_text(p_routine->'scheduled_days'));
  if cardinality(days)=0 or not days <@ '{0,1,2,3,4,5,6}'::smallint[] then raise exception 'Select at least one scheduled day'; end if;
  if p_routine->>'schedule_type' not in ('daily','weekly') then raise exception 'Choose daily or weekly scheduling'; end if;
  if p_routine->>'schedule_type'='daily' then days := '{0,1,2,3,4,5,6}'; end if;
  if jsonb_typeof(p_routine->'steps') <> 'array' or jsonb_array_length(p_routine->'steps') not between 1 and 100 then raise exception 'Add between 1 and 100 checklist steps'; end if;
  if exists(select 1 from jsonb_array_elements(p_routine->'steps') s group by s->>'id' having count(*)>1) then raise exception 'Each step needs a unique ID'; end if;
  if coalesce(p_routine->>'category','') <> '' then
    insert into public.categories(user_id,title) values(owner_id,btrim(p_routine->>'category')) on conflict(user_id,title) do nothing;
    select id into category_key from public.categories where user_id=owner_id and title=btrim(p_routine->>'category');
  end if;
  insert into public.routines(id,user_id,title,description,category,category_id,icon,color,schedule_type,scheduled_days,
    preferred_time,estimated_minutes,reminder_minutes,starts_on,version)
  values(root,owner_id,btrim(p_routine->>'title'),coalesce(p_routine->>'description',''),coalesce(btrim(p_routine->>'category'),''),category_key,
    coalesce(p_routine->>'icon','sun'),coalesce(p_routine->>'color','violet'),p_routine->>'schedule_type',days,
    nullif(p_routine->>'preferred_time','')::time,nullif(p_routine->>'estimated_minutes','')::integer,
    array(select value::integer from jsonb_array_elements_text(coalesce(p_routine->'reminder_minutes','[]'))),today,1)
  on conflict(id) do update set title=excluded.title,description=excluded.description,category=excluded.category,category_id=excluded.category_id,
    icon=excluded.icon,color=excluded.color,schedule_type=excluded.schedule_type,scheduled_days=excluded.scheduled_days,
    preferred_time=excluded.preferred_time,estimated_minutes=excluded.estimated_minutes,reminder_minutes=excluded.reminder_minutes,version=routines.version+1
  where routines.user_id=owner_id;
  if not found then raise exception 'This routine could not be saved'; end if;
  for step in select value from jsonb_array_elements(p_routine->'steps') loop
    key := (step->>'id')::uuid;
    if key is null or nullif(btrim(step->>'title'),'') is null or length(step->>'title')>160 then raise exception 'Enter a name for every step'; end if;
    step_days := array(select distinct value::smallint from jsonb_array_elements_text(step->'scheduled_days'));
    if cardinality(step_days)=0 or not step_days <@ '{0,1,2,3,4,5,6}'::smallint[] then raise exception 'Select at least one day for every step'; end if;
    insert into public.routine_steps(id,user_id,routine_id,title,instructions,position,scheduled_days,estimated_minutes,habit_id)
      values(key,owner_id,root,btrim(step->>'title'),coalesce(step->>'instructions',''),(step->>'position')::integer,step_days,
        nullif(step->>'estimated_minutes','')::integer,nullif(step->>'habit_id','')::uuid)
    on conflict(id) do update set title=excluded.title,instructions=excluded.instructions,position=excluded.position,
      scheduled_days=excluded.scheduled_days,estimated_minutes=excluded.estimated_minutes,habit_id=excluded.habit_id
    where routine_steps.user_id=owner_id and routine_steps.routine_id=root;
    if not found then raise exception 'A checklist step is unavailable'; end if;
  end loop;
  delete from public.routine_steps where user_id=owner_id and routine_id=root and id not in (
    select (value->>'id')::uuid from jsonb_array_elements(p_routine->'steps'));
  if exists(select 1 from unnest(days) d where not exists(select 1 from public.routine_steps s where s.user_id=owner_id and s.routine_id=root and d=any(s.scheduled_days))) then
    raise exception 'Each scheduled day needs at least one checklist step';
  end if;
  -- An untouched checklist can follow edits today. Started and past snapshots remain immutable.
  delete from public.routine_occurrences o where o.user_id=owner_id and o.routine_id=root and o.occurrence_date=today
    and o.started_at is null and o.completed_at is null and o.skipped_at is null and not exists(select 1 from public.routine_step_logs l where l.user_id=owner_id and l.occurrence_id=o.id);
  return public.routine_records();
end;
$$;

create function public.mutate_routine_occurrence(p_id uuid, p_action text, p_version integer,
  p_step_id uuid default null, p_completed boolean default null) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare owner_id uuid := auth.uid(); o public.routine_occurrences; step jsonb; zone text; total integer; done integer;
begin
  if owner_id is null then raise exception 'Sign in to update a checklist'; end if;
  perform 1 from public.profiles where user_id=owner_id for update;
  select * into o from public.routine_occurrences where user_id=owner_id and id=p_id for update;
  if not found then raise exception 'This checklist is unavailable. Refresh and try again.'; end if;
  if p_version is distinct from o.version then raise exception 'This checklist changed in another window. Refresh and reopen it.'; end if;
  select coalesce(timezone,'UTC') into zone from public.user_settings where user_id=owner_id;
  if o.occurrence_date > (now() at time zone coalesce(zone,'UTC'))::date then raise exception 'Future checklists are previews. Complete them on their scheduled date.'; end if;
  if p_action not in ('step','complete','skip','reopen') then raise exception 'Choose a valid checklist action'; end if;
  if p_action='step' then
    select value into step from jsonb_array_elements(o.definition->'steps') where (value->>'id')::uuid=p_step_id;
    if not found or p_completed is null then raise exception 'Choose a step from this dated checklist'; end if;
    if p_completed then
      insert into public.routine_step_logs(user_id,routine_id,occurrence_id,snapshot_step_id,step_snapshot)
        values(owner_id,o.routine_id,o.id,p_step_id,step) on conflict(user_id,occurrence_id,snapshot_step_id) do nothing;
    else delete from public.routine_step_logs where user_id=owner_id and occurrence_id=o.id and snapshot_step_id=p_step_id;
    end if;
  elsif p_action='complete' then
    insert into public.routine_step_logs(user_id,routine_id,occurrence_id,snapshot_step_id,step_snapshot)
      select owner_id,o.routine_id,o.id,(value->>'id')::uuid,value from jsonb_array_elements(o.definition->'steps')
      on conflict(user_id,occurrence_id,snapshot_step_id) do nothing;
  end if;
  total := jsonb_array_length(o.definition->'steps');
  select count(*) into done from public.routine_step_logs where user_id=owner_id and occurrence_id=o.id;
  update public.routine_occurrences set version=version+1, started_at=coalesce(started_at,now()),
    skipped_at=case when p_action='skip' then now() end,
    completed_at=case when p_action<>'skip' and total>0 and done=total then coalesce(o.completed_at,now()) end
    where user_id=owner_id and id=o.id;
  return public.routine_records();
end;
$$;

revoke all on function public.routine_definition(uuid) from public, anon;
revoke all on function public.routine_records() from public, anon;
revoke all on function public.mutate_routine(text,jsonb) from public, anon;
revoke all on function public.mutate_routine_occurrence(uuid,text,integer,uuid,boolean) from public, anon;
grant execute on function public.routine_definition(uuid) to authenticated;
grant execute on function public.routine_records() to authenticated;
grant execute on function public.mutate_routine(text,jsonb) to authenticated;
grant execute on function public.mutate_routine_occurrence(uuid,text,integer,uuid,boolean) to authenticated;
commit;
