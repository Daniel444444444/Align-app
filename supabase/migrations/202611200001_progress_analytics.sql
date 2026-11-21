begin;

-- One current completion fact per original task/recurring occurrence.
-- Reopening retracts it; later metadata edits cannot rewrite its captured deadline.
create table public.task_completion_facts (
  task_id uuid not null,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  completed_at timestamptz not null,
  completed_on date not null,
  due_date date,
  timezone text not null,
  title text not null,
  category text not null default '',
  deadline_known boolean not null default true,
  primary key(user_id,task_id),
  foreign key(user_id,task_id) references public.tasks(user_id,id) on delete cascade
);
create index task_completion_facts_owner_date on public.task_completion_facts(user_id,completed_on);
alter table public.task_completion_facts enable row level security;
create policy task_completion_facts_owner on public.task_completion_facts for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
grant select,insert,update,delete on public.task_completion_facts to authenticated;

insert into public.task_completion_facts(task_id,user_id,completed_at,completed_on,due_date,timezone,title,category,deadline_known)
 select t.id,t.user_id,t.completed_at,(t.completed_at at time zone coalesce(s.timezone,'UTC'))::date,t.due_date,coalesce(s.timezone,'UTC'),t.title,t.category,false
 from public.tasks t left join public.user_settings s on s.user_id=t.user_id where t.completed_at is not null;

create function public.capture_task_completion() returns trigger language plpgsql security invoker set search_path='' as $$
declare zone text;
begin
 if tg_op='UPDATE' then
   if new.completed_at is not distinct from old.completed_at then return new; end if;
 end if;
 if new.completed_at is null then
   delete from public.task_completion_facts where user_id=new.user_id and task_id=new.id;
 else
   select coalesce((select timezone from public.user_settings where user_id=new.user_id),'UTC') into zone;
   insert into public.task_completion_facts(task_id,user_id,completed_at,completed_on,due_date,timezone,title,category,deadline_known)
    values(new.id,new.user_id,new.completed_at,(new.completed_at at time zone zone)::date,new.due_date,zone,new.title,new.category,true)
    on conflict(user_id,task_id) do update set completed_at=excluded.completed_at,completed_on=excluded.completed_on,due_date=excluded.due_date,
      timezone=excluded.timezone,title=excluded.title,category=excluded.category,deadline_known=true;
 end if;
 return new;
end;
$$;
create trigger capture_task_completion after insert or update of completed_at on public.tasks for each row execute function public.capture_task_completion();
create function public.analytics_task_records() returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(f)-'user_id' order by completed_on,task_id),'[]'::jsonb) from public.task_completion_facts f where user_id=auth.uid();
$$;
create or replace function public.mutate_task_with_goals(p_action text,p_task jsonb,p_step_id uuid default null,p_completed boolean default null) returns jsonb
language plpgsql security invoker set search_path='' as $$
begin
 perform 1 from public.profiles where user_id=auth.uid() for update;
 perform public.mutate_task(p_action,p_task,p_step_id,p_completed);
 return public.goal_data()||jsonb_build_object('task_facts',public.analytics_task_records());
end;
$$;
revoke all on function public.capture_task_completion(),public.analytics_task_records() from public,anon;
grant execute on function public.analytics_task_records() to authenticated;
commit;
