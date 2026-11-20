begin;

-- These tables store presentation choices and references, never activity copies.
create table public.dashboard_settings (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  hidden text[] not null default '{}',
  collapsed text[] not null default '{}',
  version integer not null default 1 check(version > 0),
  check(hidden <@ array['priorities','schedule','tasks','overdue','routines','habits','deadlines','goals','future']::text[]),
  check(collapsed <@ array['priorities','schedule','tasks','overdue','routines','habits','deadlines','goals','future']::text[])
);
create table public.dashboard_days (
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  date date not null,
  task_ids uuid[] not null default '{}',
  version integer not null default 1 check(version > 0),
  primary key(user_id,date),
  check(cardinality(task_ids) <= 3)
);
alter table public.dashboard_settings enable row level security;
alter table public.dashboard_days enable row level security;
create policy dashboard_settings_owner on public.dashboard_settings for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy dashboard_days_owner on public.dashboard_days for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
grant select,insert,update,delete on public.dashboard_settings,public.dashboard_days to authenticated;

create function public.validate_dashboard_priorities() returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if cardinality(new.task_ids)<>(select count(distinct id) from unnest(new.task_ids) id)
    or exists(select 1 from unnest(new.task_ids) as chosen(task_id) where not exists(select 1 from public.tasks t where t.id=chosen.task_id and t.user_id=new.user_id and t.archived_at is null)) then
    raise exception 'Choose distinct available tasks from your own account';
  end if;
  return new;
end;
$$;
create trigger validate_dashboard_priorities before insert or update of task_ids on public.dashboard_days for each row execute function public.validate_dashboard_priorities();

create function public.dashboard_records() returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('settings',coalesce((select to_jsonb(s)-'user_id' from public.dashboard_settings s where user_id=auth.uid()),'{"hidden":[],"collapsed":[],"version":0}'::jsonb),
    'days',coalesce((select jsonb_agg(to_jsonb(d)-'user_id' order by date) from public.dashboard_days d where user_id=auth.uid()),'[]'::jsonb));
$$;
create function public.save_dashboard(p_change jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v integer; ids uuid[]; chosen_date date;
begin
  if auth.uid() is null then raise exception 'Sign in to save your dashboard'; end if;
  perform 1 from public.profiles where user_id=auth.uid() for update;
  if not found then raise exception 'Complete your profile before saving your dashboard'; end if;
  if p_change->>'kind'='settings' then
    select version into v from public.dashboard_settings where user_id=auth.uid() for update;
    if coalesce(v,0) <> (p_change->>'version')::integer or p_change->>'version' is null then raise exception 'Dashboard settings changed. Refresh and try again.'; end if;
    insert into public.dashboard_settings(user_id,hidden,collapsed) values(auth.uid(),
      array(select jsonb_array_elements_text(p_change->'hidden')),array(select jsonb_array_elements_text(p_change->'collapsed')))
    on conflict(user_id) do update set hidden=excluded.hidden,collapsed=excluded.collapsed,version=dashboard_settings.version+1;
  elsif p_change->>'kind'='priorities' then
    chosen_date:=(p_change->>'date')::date;
    if chosen_date is null then raise exception 'Choose a date'; end if;
    ids:=array(select jsonb_array_elements_text(p_change->'task_ids')::uuid);
    if cardinality(ids)>3 or cardinality(ids)<>(select count(distinct id) from unnest(ids) id) then raise exception 'Choose up to three different tasks'; end if;
    if exists(select 1 from unnest(ids) as chosen(task_id) where not exists(select 1 from public.tasks t where t.id=chosen.task_id and t.user_id=auth.uid() and t.archived_at is null)) then raise exception 'Choose available tasks from your own account'; end if;
    select version into v from public.dashboard_days where user_id=auth.uid() and date=chosen_date for update;
    if coalesce(v,0) <> (p_change->>'version')::integer or p_change->>'version' is null then raise exception 'Priorities changed. Refresh and try again.'; end if;
    insert into public.dashboard_days(user_id,date,task_ids) values(auth.uid(),chosen_date,ids)
      on conflict(user_id,date) do update set task_ids=excluded.task_ids,version=dashboard_days.version+1;
  else raise exception 'Choose a valid dashboard change'; end if;
  return public.dashboard_records();
end;
$$;
revoke all on function public.dashboard_records(),public.save_dashboard(jsonb) from public,anon;
revoke all on function public.validate_dashboard_priorities() from public,anon;
grant execute on function public.dashboard_records(),public.save_dashboard(jsonb) to authenticated;
commit;
