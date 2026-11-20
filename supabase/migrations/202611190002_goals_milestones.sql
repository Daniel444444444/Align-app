begin;
alter table public.goals
  add column description text not null default '',
  add column category text not null default '',
  add column success_criteria text not null default '',
  add column notes text not null default '',
  add column paused_at timestamptz,
  add column archived_at timestamptz,
  add column starts_on date not null default current_date,
  add column version integer not null default 1;
alter table public.milestones add column position integer not null default 0 check(position>=0);
alter table public.goal_progress_logs add column entry_kind text not null default 'amount' check(entry_kind in('amount','event')),add column unit text;
update public.goals g set category=c.title from public.categories c where c.user_id=g.user_id and c.id=g.category_id;
update public.goals g set starts_on=(g.created_at at time zone coalesce((select timezone from public.user_settings where user_id=g.user_id),'UTC'))::date;
update public.goal_progress_logs l set unit=g.unit from public.goals g where g.user_id=l.user_id and g.id=l.goal_id;
-- Import only already-saved progress; no sample or invented production progress.
insert into public.goal_progress_logs(user_id,goal_id,value,notes,unit)
  select g.user_id,g.id,g.current_value-coalesce((select sum(l.value) from public.goal_progress_logs l where l.user_id=g.user_id and l.goal_id=g.id),0),'Imported saved progress',g.unit
  from public.goals g where g.kind='numerical' and g.current_value>coalesce((select sum(l.value) from public.goal_progress_logs l where l.user_id=g.user_id and l.goal_id=g.id),0);
update public.goals g set current_value=coalesce((select sum(l.value) from public.goal_progress_logs l where l.user_id=g.user_id and l.goal_id=g.id and l.entry_kind='amount'),0) where g.kind='numerical';

create function public.goal_today() returns date language sql stable security invoker set search_path='' as $$
 select(now() at time zone coalesce((select timezone from public.user_settings where user_id=auth.uid()),'UTC'))::date;
$$;
alter table public.goals alter column starts_on set default public.goal_today();

create function public.goal_records() returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg((to_jsonb(g)-'user_id')||jsonb_build_object(
   'milestones',coalesce((select jsonb_agg(to_jsonb(m)-'user_id'-'goal_id' order by m.position,m.id) from public.milestones m where m.user_id=auth.uid() and m.goal_id=g.id),'[]'::jsonb),
   'habit_ids',coalesce((select jsonb_agg(habit_id order by habit_id) from public.goal_habits where user_id=auth.uid() and goal_id=g.id),'[]'::jsonb),
   'routine_ids',coalesce((select jsonb_agg(routine_id order by routine_id) from public.goal_routines where user_id=auth.uid() and goal_id=g.id),'[]'::jsonb),
   'history',coalesce((select jsonb_agg(to_jsonb(l)-'user_id'-'goal_id' order by l.logged_at desc,l.id) from public.goal_progress_logs l where l.user_id=auth.uid() and l.goal_id=g.id),'[]'::jsonb)) order by g.created_at,g.id),'[]'::jsonb)
 from public.goals g where g.user_id=auth.uid();
$$;
create function public.goal_data() returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('goals',public.goal_records(),'tasks',public.task_records());
$$;
create function public.mutate_goal(p_action text,p_goal jsonb,p_data jsonb default '{}') returns jsonb
language plpgsql security invoker set search_path='' as $$
declare owner_id uuid:=auth.uid(); root uuid:=(p_goal->>'id')::uuid; base public.goals; expected integer:=coalesce((p_goal->>'version')::integer,0);
 item jsonb; category_key uuid; task_row public.tasks; task_key uuid; milestone_key uuid; amount numeric; history_key uuid; message text;
begin
 if owner_id is null then raise exception 'Sign in to change goals'; end if;
 if root is null or p_action is null or p_action not in('save','pause','resume','complete','reopen','archive','restore','delete','milestone','log','remove_log','link_task','unlink_task','new_task') then raise exception 'Choose a valid goal action'; end if;
 perform 1 from public.profiles where user_id=owner_id for update;
 if not found then raise exception 'Finish onboarding before editing goals'; end if;
 select * into base from public.goals where user_id=owner_id and id=root for update;
 if found then
   if p_action='log' and exists(select 1 from public.goal_progress_logs where user_id=owner_id and goal_id=root and id=(p_data->>'id')::uuid and entry_kind='amount') then
     if exists(select 1 from public.goal_progress_logs where user_id=owner_id and goal_id=root and id=(p_data->>'id')::uuid and value=(p_data->>'value')::numeric and notes=coalesce(p_data->>'notes','')) then return public.goal_data();
     else raise exception 'This progress entry ID is already in use'; end if;
   end if;
   if base.version<>expected then raise exception 'This goal changed in another window. Refresh and reopen it.'; end if;
 elsif expected<>0 or p_action<>'save' then raise exception 'This goal is unavailable. Refresh your goals.';
 end if;
 if p_action='delete' then
   update public.tasks set goal_id=null,milestone_id=null,version=version+1 where user_id=owner_id and goal_id=root;
   delete from public.goals where user_id=owner_id and id=root;
   return public.goal_data();
 elsif p_action='save' then
   if nullif(btrim(p_goal->>'title'),'') is null or length(p_goal->>'title')>160 then raise exception 'Enter a goal title of up to 160 characters'; end if;
   if p_goal->>'kind' is null or p_goal->>'kind' not in('milestone','numerical','consistency') then raise exception 'Choose a goal type'; end if;
   if p_goal->>'kind' in('numerical','consistency') and (nullif(p_goal->>'target_value','') is null or not((p_goal->>'target_value')::numeric>0 and (p_goal->>'target_value')::numeric<=1000000000000)) then raise exception 'Enter a positive target'; end if;
   if p_goal->>'kind'='consistency' and ((p_goal->>'target_value')::numeric not between 1 and 7 or (p_goal->>'target_value')::numeric<>trunc((p_goal->>'target_value')::numeric)) then raise exception 'Consistency targets use 1 to 7 completed days per week'; end if;
   if base.id is not null and (base.kind<>p_goal->>'kind' or base.unit is distinct from nullif(p_goal->>'unit','')) and exists(select 1 from public.goal_progress_logs where user_id=owner_id and goal_id=root and entry_kind='amount') then raise exception 'Create a separate goal to change its type or unit after logging amounts'; end if;
   if jsonb_typeof(p_goal->'milestones') is distinct from 'array' or jsonb_array_length(p_goal->'milestones')>100 then raise exception 'Use a milestone list of up to 100 items'; end if;
   if exists(select 1 from jsonb_array_elements(p_goal->'milestones') m group by m->>'id' having count(*)>1) then raise exception 'Milestones need unique IDs'; end if;
   if nullif(btrim(p_goal->>'category'),'') is not null then
     insert into public.categories(user_id,title) values(owner_id,btrim(p_goal->>'category')) on conflict(user_id,title) do nothing;
     select id into category_key from public.categories where user_id=owner_id and title=btrim(p_goal->>'category');
   end if;
   insert into public.goals(id,user_id,title,description,motivation,category,category_id,target_date,kind,target_value,unit,success_criteria,notes,starts_on)
   values(root,owner_id,btrim(p_goal->>'title'),coalesce(p_goal->>'description',''),coalesce(p_goal->>'motivation',''),coalesce(btrim(p_goal->>'category'),''),category_key,
     nullif(p_goal->>'target_date','')::date,p_goal->>'kind',case when p_goal->>'kind'<>'milestone' then (p_goal->>'target_value')::numeric end,nullif(p_goal->>'unit',''),
     coalesce(p_goal->>'success_criteria',''),coalesce(p_goal->>'notes',''),(now() at time zone coalesce((select timezone from public.user_settings where user_id=owner_id),'UTC'))::date)
   on conflict(id) do update set title=excluded.title,description=excluded.description,motivation=excluded.motivation,category=excluded.category,category_id=excluded.category_id,
     target_date=excluded.target_date,kind=excluded.kind,target_value=excluded.target_value,unit=excluded.unit,success_criteria=excluded.success_criteria,notes=excluded.notes where goals.user_id=owner_id;
   if not found then raise exception 'This goal could not be saved'; end if;
   for item in select value from jsonb_array_elements(p_goal->'milestones') loop
     if nullif(btrim(item->>'title'),'') is null or (item->>'id') is null then raise exception 'Enter a name and ID for each milestone'; end if;
     insert into public.milestones(id,user_id,goal_id,title,target_date,position) values((item->>'id')::uuid,owner_id,root,btrim(item->>'title'),nullif(item->>'target_date','')::date,(item->>'position')::integer)
     on conflict(id) do update set title=excluded.title,target_date=excluded.target_date,position=excluded.position where milestones.user_id=owner_id and milestones.goal_id=root;
     if not found then raise exception 'This milestone is unavailable'; end if;
   end loop;
   update public.tasks set milestone_id=null,version=version+1 where user_id=owner_id and goal_id=root and milestone_id is not null and milestone_id not in(select (value->>'id')::uuid from jsonb_array_elements(p_goal->'milestones'));
   delete from public.milestones where user_id=owner_id and goal_id=root and id not in(select (value->>'id')::uuid from jsonb_array_elements(p_goal->'milestones'));
   delete from public.goal_habits where user_id=owner_id and goal_id=root;
   insert into public.goal_habits(user_id,goal_id,habit_id) select distinct owner_id,root,value::uuid from jsonb_array_elements_text(coalesce(p_goal->'habit_ids','[]'));
   delete from public.goal_routines where user_id=owner_id and goal_id=root;
   insert into public.goal_routines(user_id,goal_id,routine_id) select distinct owner_id,root,value::uuid from jsonb_array_elements_text(coalesce(p_goal->'routine_ids','[]'));
   if base.id is null and p_goal->>'kind'='numerical' then
     amount:=coalesce((p_data->>'starting_value')::numeric,0);
     if not(amount between 0 and 1000000000000) then raise exception 'Enter a valid starting value'; end if;
     if amount>0 then insert into public.goal_progress_logs(user_id,goal_id,value,notes,unit) values(owner_id,root,amount,'Opening progress',nullif(p_goal->>'unit','')); end if;
   end if;
   message:=case when base.id is null then 'Goal created' else 'Goal updated' end;
 elsif p_action='milestone' then
   if (p_data->>'completed') is null then raise exception 'Choose a milestone completion state'; end if;
   update public.milestones set completed_at=case when (p_data->>'completed')::boolean then now() end where user_id=owner_id and goal_id=root and id=(p_data->>'id')::uuid;
   if not found then raise exception 'This milestone is unavailable'; end if;
   message:=(case when (p_data->>'completed')::boolean then 'Milestone completed: ' else 'Milestone reopened: ' end)||
     (select title from public.milestones where user_id=owner_id and goal_id=root and id=(p_data->>'id')::uuid);
 elsif p_action='log' then
   if base.kind<>'numerical' then raise exception 'Amount entries are for numerical goals'; end if;
   amount:=(p_data->>'value')::numeric; history_key:=(p_data->>'id')::uuid;
   if history_key is null or amount is null or not(amount>0 and amount<=1000000000000) then raise exception 'Enter a positive progress amount'; end if;
   insert into public.goal_progress_logs(id,user_id,goal_id,value,notes,unit) values(history_key,owner_id,root,amount,coalesce(p_data->>'notes',''),base.unit);
 elsif p_action='remove_log' then
   delete from public.goal_progress_logs where user_id=owner_id and goal_id=root and id=(p_data->>'id')::uuid and entry_kind='amount';
   if not found then raise exception 'This amount entry is unavailable'; end if;
   message:='Progress entry removed';
 elsif p_action in('new_task','link_task','unlink_task') then
   if p_action='new_task' then
     task_key:=(p_data->'task'->>'id')::uuid;
     perform public.mutate_task('save',(p_data->'task')||jsonb_build_object('version',null),null,null);
     select * into task_row from public.tasks where user_id=owner_id and id=task_key for update;
   else
     task_key:=(p_data->>'task_id')::uuid;
     select * into task_row from public.tasks where user_id=owner_id and id=task_key for update;
     if not found then raise exception 'This task is unavailable'; end if;
     if task_row.version is distinct from (p_data->>'task_version')::integer then raise exception 'This task changed. Refresh and try again.'; end if;
   end if;
   if task_row.goal_id is not null and task_row.goal_id<>root then raise exception 'Unlink this task from its other goal first'; end if;
   milestone_key:=nullif(p_data->>'milestone_id','')::uuid;
   if p_action='unlink_task' then
     if task_row.goal_id is distinct from root then raise exception 'This task is not linked to this goal'; end if;
     update public.tasks set goal_id=null,milestone_id=null,version=version+1 where user_id=owner_id and id=task_key;
   else update public.tasks set goal_id=root,milestone_id=milestone_key,version=version+1 where user_id=owner_id and id=task_key;
   end if;
   message:=case when p_action='unlink_task' then 'Task unlinked' else 'Task linked' end;
 else
   update public.goals set
     paused_at=case when p_action='pause' then now() when p_action in('resume','complete') then null else paused_at end,
     completed_at=case when p_action='complete' then now() when p_action='reopen' then null else completed_at end,
     archived_at=case when p_action='archive' then now() when p_action='restore' then null else archived_at end
   where user_id=owner_id and id=root;
   message:=case when p_action='complete' then 'Goal achieved (confirmed)' else 'Goal '||p_action end;
 end if;
 if message is not null then insert into public.goal_progress_logs(user_id,goal_id,value,notes,entry_kind) values(owner_id,root,0,message,'event'); end if;
 update public.goals set version=case when base.id is null then 1 else base.version+1 end,
   current_value=coalesce((select sum(value) from public.goal_progress_logs where user_id=owner_id and goal_id=root and entry_kind='amount'),0) where user_id=owner_id and id=root;
 return public.goal_data();
end;
$$;

create function public.goal_task_activity() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.goal_id is not null and new.user_id=auth.uid() and old.completed_at is distinct from new.completed_at then
   insert into public.goal_progress_logs(user_id,goal_id,value,notes,entry_kind) values(new.user_id,new.goal_id,0,
     case when new.completed_at is null then 'Task reopened: ' else 'Task completed: ' end||new.title,'event');
 end if;
 return new;
end;
$$;
create trigger goal_task_completion_activity after update of completed_at on public.tasks for each row execute function public.goal_task_activity();
create function public.mutate_task_with_goals(p_action text,p_task jsonb,p_step_id uuid default null,p_completed boolean default null) returns jsonb
language plpgsql security invoker set search_path='' as $$
begin
 perform 1 from public.profiles where user_id=auth.uid() for update;
 perform public.mutate_task(p_action,p_task,p_step_id,p_completed);
 return public.goal_data();
end;
$$;
revoke all on function public.goal_today(),public.goal_records(),public.goal_data(),public.mutate_goal(text,jsonb,jsonb),public.goal_task_activity() from public,anon;
grant execute on function public.goal_today(),public.goal_records(),public.goal_data(),public.mutate_goal(text,jsonb,jsonb) to authenticated;
revoke all on function public.mutate_task_with_goals(text,jsonb,uuid,boolean) from public,anon;
grant execute on function public.mutate_task_with_goals(text,jsonb,uuid,boolean) to authenticated;
commit;
