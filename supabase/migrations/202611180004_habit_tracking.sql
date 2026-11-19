begin;
alter table public.habits
  add column category text not null default '',
  add column icon text not null default 'sparkles',
  add column color text not null default 'violet',
  add column archived_at timestamptz,
  add column starts_on date not null default current_date,
  add column version integer not null default 1;
alter table public.habit_logs add column version integer not null default 1;
update public.habits h set starts_on=coalesce((select min(l.log_date) from public.habit_logs l where l.user_id=h.user_id and l.habit_id=h.id),
  (now() at time zone coalesce((select timezone from public.user_settings where user_id=h.user_id),'UTC'))::date);
create table public.habit_revisions (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  habit_id uuid not null,
  effective_from date not null,
  definition jsonb not null check(jsonb_typeof(definition)='object'),
  primary key(user_id,habit_id,effective_from),
  foreign key(user_id,habit_id) references public.habits(user_id,id) on delete cascade
);
alter table public.habit_revisions enable row level security;
create policy own_habit_revisions on public.habit_revisions for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
grant select,insert,update,delete on public.habit_revisions to authenticated;
insert into public.habit_revisions(user_id,habit_id,effective_from,definition) select user_id,id,starts_on,to_jsonb(h)-'user_id' from public.habits h;

create function public.habit_rule(p_id uuid,p_date date) returns jsonb
language sql stable security invoker set search_path='' as $$
 select r.definition from public.habit_revisions r join public.habits h on h.user_id=r.user_id and h.id=r.habit_id
 where r.user_id=auth.uid() and r.habit_id=p_id and r.effective_from<=p_date and p_date>=h.starts_on order by r.effective_from desc limit 1;
$$;
create function public.habit_records() returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
 'habits',coalesce((select jsonb_agg((to_jsonb(h)-'user_id')||jsonb_build_object('value',0) order by h.title,h.id) from public.habits h where h.user_id=auth.uid()),'[]'::jsonb),
 'logs',coalesce((select jsonb_agg(to_jsonb(l)-'user_id' order by l.log_date desc) from public.habit_logs l where l.user_id=auth.uid()),'[]'::jsonb),
 'revisions',coalesce((select jsonb_agg(to_jsonb(r)-'user_id' order by r.effective_from) from public.habit_revisions r where r.user_id=auth.uid()),'[]'::jsonb));
$$;

create function public.sync_habit_occurrences(p_id uuid,p_date date) returns void
language plpgsql security invoker set search_path='' as $$
declare owner_id uuid:=auth.uid(); rule jsonb; amount numeric; o public.routine_occurrences; step jsonb; changed integer; total_changed integer; done integer; total integer;
begin
 if owner_id is null then raise exception 'Sign in to synchronize habits'; end if;
 perform 1 from public.profiles where user_id=owner_id for update;
 rule:=public.habit_rule(p_id,p_date);
 if rule is null or rule->>'archived_at' is not null then return; end if;
 select value into amount from public.habit_logs where user_id=owner_id and habit_id=p_id and log_date=p_date;
 if not found then return; end if;
 for o in select * from public.routine_occurrences where user_id=owner_id and occurrence_date=p_date and exists(
   select 1 from jsonb_array_elements(definition->'steps') s where s->>'habit_id'=p_id::text) for update
 loop
   total_changed:=0;
   for step in select value from jsonb_array_elements(o.definition->'steps') where value->>'habit_id'=p_id::text loop
     if amount>=(rule->>'target')::numeric then
       insert into public.routine_step_logs(user_id,routine_id,occurrence_id,snapshot_step_id,step_snapshot)
       values(owner_id,o.routine_id,o.id,(step->>'id')::uuid,step) on conflict(user_id,occurrence_id,snapshot_step_id) do nothing;
     else delete from public.routine_step_logs where user_id=owner_id and occurrence_id=o.id and snapshot_step_id=(step->>'id')::uuid;
     end if;
     get diagnostics changed=row_count; total_changed:=total_changed+changed;
   end loop;
   if total_changed>0 then
     total:=jsonb_array_length(o.definition->'steps');
     select count(*) into done from public.routine_step_logs where user_id=owner_id and occurrence_id=o.id;
     update public.routine_occurrences set version=version+1,started_at=coalesce(started_at,case when done>0 then now() end),
       completed_at=case when skipped_at is null and total>0 and done=total then coalesce(completed_at,now()) end
     where user_id=owner_id and id=o.id;
   end if;
 end loop;
end;
$$;

-- Keep existing routine signatures while extending their shared completion behavior.
alter function public.routine_records() rename to routine_records_2d;
create function public.routine_records() returns jsonb language plpgsql security invoker set search_path='' as $$
declare link record;
begin
 perform public.routine_records_2d();
 for link in select distinct (s->>'habit_id')::uuid as habit_id,o.occurrence_date from public.routine_occurrences o
   cross join lateral jsonb_array_elements(o.definition->'steps') s
   where o.user_id=auth.uid() and nullif(s->>'habit_id','') is not null
 loop perform public.sync_habit_occurrences(link.habit_id,link.occurrence_date); end loop;
 return public.routine_records_2d();
end;
$$;

create function public.apply_habit_value(p_id uuid,p_date date,p_value numeric,p_version integer default null) returns void
language plpgsql security invoker set search_path='' as $$
declare owner_id uuid:=auth.uid(); rule jsonb; current_version integer; zone text;
begin
 if owner_id is null then raise exception 'Sign in to check in'; end if;
 perform 1 from public.profiles where user_id=owner_id for update;
 if not exists(select 1 from public.habits where user_id=owner_id and id=p_id) then raise exception 'This habit is unavailable'; end if;
 select coalesce(timezone,'UTC') into zone from public.user_settings where user_id=owner_id;
 if p_date is null or p_date>(now() at time zone coalesce(zone,'UTC'))::date then raise exception 'Choose a date on or before today'; end if;
 rule:=public.habit_rule(p_id,p_date);
 if rule is null or rule->>'archived_at' is not null then raise exception 'This habit is not active on this date'; end if;
 if p_value is null or not(p_value between 0 and 1000000) or rule->>'kind'='boolean' and p_value not in(0,1) then raise exception 'Enter a valid habit value'; end if;
 select version into current_version from public.habit_logs where user_id=owner_id and habit_id=p_id and log_date=p_date for update;
 if p_version is not null and p_version<>coalesce(current_version,0) then raise exception 'This check-in changed in another window. Refresh and try again.'; end if;
 insert into public.habit_logs(user_id,habit_id,log_date,value) values(owner_id,p_id,p_date,p_value)
 on conflict(user_id,habit_id,log_date) do update set value=excluded.value,version=habit_logs.version+1;
 perform public.sync_habit_occurrences(p_id,p_date);
end;
$$;
create function public.check_habit(p_id uuid,p_date date,p_value numeric,p_version integer default 0) returns jsonb
language plpgsql security invoker set search_path='' as $$
begin
 if p_version is null then raise exception 'A check-in version is required'; end if;
 perform public.apply_habit_value(p_id,p_date,p_value,p_version);
 return public.habit_records()||jsonb_build_object('routine_data',public.routine_records());
end;
$$;

alter function public.mutate_routine_occurrence(uuid,text,integer,uuid,boolean) rename to mutate_routine_occurrence_2d;
create function public.mutate_routine_occurrence(p_id uuid,p_action text,p_version integer,p_step_id uuid default null,p_completed boolean default null) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare o public.routine_occurrences; link record; rule jsonb; amount numeric;
begin
 perform 1 from public.profiles where user_id=auth.uid() for update;
 select * into o from public.routine_occurrences where user_id=auth.uid() and id=p_id;
 perform public.mutate_routine_occurrence_2d(p_id,p_action,p_version,p_step_id,p_completed);
 if p_action in('step','complete') then
   for link in select distinct (s->>'habit_id')::uuid as habit_id from jsonb_array_elements(o.definition->'steps') s
     where nullif(s->>'habit_id','') is not null and (p_action='complete' or s->>'id'=p_step_id::text)
   loop
     rule:=public.habit_rule(link.habit_id,o.occurrence_date);
     if rule is not null and rule->>'archived_at' is null then
       select value into amount from public.habit_logs where user_id=auth.uid() and habit_id=link.habit_id and log_date=o.occurrence_date;
       perform public.apply_habit_value(link.habit_id,o.occurrence_date,
         case when p_action='complete' or p_completed then greatest(coalesce(amount,0),(rule->>'target')::numeric) else 0 end,null);
     end if;
   end loop;
 end if;
 return public.routine_records()||jsonb_build_object('habit_data',public.habit_records());
end;
$$;

create function public.mutate_habit(p_action text,p_habit jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare owner_id uuid:=auth.uid(); root uuid:=(p_habit->>'id')::uuid; base public.habits; current_rule jsonb; body jsonb;
 expected integer:=coalesce((p_habit->>'version')::integer,0); zone text; today date; effective date; days smallint[]; kind text:=p_habit->>'kind';
 frequency text:=p_habit->>'frequency'; target numeric; sessions integer;
begin
 if owner_id is null then raise exception 'Sign in to change habits'; end if;
 if p_action is null or p_action not in('save','archive','restore','delete') or root is null then raise exception 'Choose a valid habit action'; end if;
 perform 1 from public.profiles where user_id=owner_id for update;
 if not found then raise exception 'Finish onboarding before editing habits'; end if;
 select coalesce(timezone,'UTC') into zone from public.user_settings where user_id=owner_id; today:=(now() at time zone coalesce(zone,'UTC'))::date;
 select * into base from public.habits where user_id=owner_id and id=root for update;
 if found then
   if base.version<>expected then raise exception 'This habit changed in another window. Refresh and reopen it.'; end if;
 elsif expected<>0 or p_action<>'save' then raise exception 'This habit is unavailable'; end if;
 current_rule:=public.habit_rule(root,today);
 if p_action='delete' then
   delete from public.habits where user_id=owner_id and id=root;
 elsif p_action in('archive','restore') then
   update public.habits set archived_at=case when p_action='archive' then now() end,version=version+1 where user_id=owner_id and id=root;
   select to_jsonb(h)-'user_id' into body from public.habits h where user_id=owner_id and id=root;
   update public.habit_revisions set definition=definition||jsonb_build_object('archived_at',body->'archived_at') where user_id=owner_id and habit_id=root and effective_from>today;
   body:=coalesce(current_rule,body)||jsonb_build_object('archived_at',body->'archived_at');
   insert into public.habit_revisions values(owner_id,root,today,body) on conflict(user_id,habit_id,effective_from) do update set definition=excluded.definition;
 else
   if nullif(btrim(p_habit->>'title'),'') is null or length(p_habit->>'title')>160 then raise exception 'Enter a habit name of up to 160 characters'; end if;
   if kind is null or kind not in('boolean','number','duration') or frequency is null or frequency not in('daily','weekly','custom') then raise exception 'Choose a habit type and frequency'; end if;
   target:=case when kind='boolean' then 1 else (p_habit->>'target')::numeric end;
   if target is null or not(target>0 and target<=1000000) then raise exception 'Enter a positive target'; end if;
   days:=array(select distinct value::smallint from jsonb_array_elements_text(p_habit->'scheduled_days'));
   if frequency='daily' then days:='{0,1,2,3,4,5,6}'; end if;
   if cardinality(days)=0 or not days<@'{0,1,2,3,4,5,6}'::smallint[] then raise exception 'Select at least one scheduled day'; end if;
   sessions:=case when frequency='weekly' then (p_habit->>'sessions_per_week')::integer end;
   if frequency='weekly' and (sessions is null or sessions<1 or sessions>cardinality(days)) then raise exception 'Weekly target must fit the selected days'; end if;
   effective:=case when base.id is null then today when current_rule->>'frequency'='weekly' or frequency='weekly'
     then today-((extract(isodow from today)::integer)-1)+7 else today+1 end;
   insert into public.habits(id,user_id,title,category,icon,color,kind,target,unit,frequency,sessions_per_week,scheduled_days,starts_on)
   values(root,owner_id,btrim(p_habit->>'title'),coalesce(btrim(p_habit->>'category'),''),coalesce(p_habit->>'icon','sparkles'),coalesce(p_habit->>'color','violet'),
     kind,target,case when kind='duration' then 'minutes' else nullif(p_habit->>'unit','') end,frequency,sessions,days,today)
   on conflict(id) do update set title=excluded.title,category=excluded.category,icon=excluded.icon,color=excluded.color,kind=excluded.kind,target=excluded.target,
     unit=excluded.unit,frequency=excluded.frequency,sessions_per_week=excluded.sessions_per_week,scheduled_days=excluded.scheduled_days,version=habits.version+1 where habits.user_id=owner_id;
   if not found then raise exception 'This habit could not be saved'; end if;
   select to_jsonb(h)-'user_id' into body from public.habits h where user_id=owner_id and id=root;
   delete from public.habit_revisions where user_id=owner_id and habit_id=root and effective_from>today;
   insert into public.habit_revisions values(owner_id,root,effective,body) on conflict(user_id,habit_id,effective_from) do update set definition=excluded.definition;
 end if;
 return public.habit_records()||jsonb_build_object('routine_data',public.routine_records());
end;
$$;
revoke all on function public.habit_rule(uuid,date),public.habit_records(),public.sync_habit_occurrences(uuid,date),public.apply_habit_value(uuid,date,numeric,integer),
 public.check_habit(uuid,date,numeric,integer),public.mutate_habit(text,jsonb),public.routine_records(),public.mutate_routine_occurrence(uuid,text,integer,uuid,boolean) from public,anon;
grant execute on function public.habit_rule(uuid,date),public.habit_records(),public.sync_habit_occurrences(uuid,date),public.apply_habit_value(uuid,date,numeric,integer),
 public.check_habit(uuid,date,numeric,integer),public.mutate_habit(text,jsonb),public.routine_records(),public.mutate_routine_occurrence(uuid,text,integer,uuid,boolean) to authenticated;
commit;
