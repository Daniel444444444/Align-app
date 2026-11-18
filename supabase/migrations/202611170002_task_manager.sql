begin;

alter table public.tasks
  add column description text not null default '',
  add column archived_at timestamptz,
  add column recurrence_id uuid,
  add column recurrence_day integer check (recurrence_day between 1 and 31),
  add column version integer not null default 1;
alter table public.projects add column version integer not null default 1;
create unique index tasks_recurrence_date on public.tasks(user_id, recurrence_id, due_date);

-- Calendar events continue to reference the task ID of a specific occurrence.
create function public.task_records() returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(t) || jsonb_build_object('steps',
    (select coalesce(jsonb_agg(to_jsonb(s) order by s.position), '[]'::jsonb)
     from public.task_steps s where s.user_id = auth.uid() and s.task_id = t.id))
    order by t.created_at), '[]'::jsonb)
  from public.tasks t where t.user_id = auth.uid();
$$;

create function public.mutate_task(p_action text, p_task jsonb, p_step_id uuid default null, p_completed boolean default null)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
<<task_change>>
declare
  owner_id uuid := auth.uid();
  task_id uuid := (p_task->>'id')::uuid;
  current_task public.tasks;
  new_task public.tasks;
  step_data jsonb;
  category_id uuid;
  next_date date;
  next_id uuid;
  series_id uuid;
  anchor_day integer;
  expected_version integer := (p_task->>'version')::integer;
begin
  if owner_id is null then raise exception 'Sign in to update tasks'; end if;
  if task_id is null then raise exception 'Task ID is required'; end if;
  if p_action in ('complete', 'archive', 'step') and p_completed is null then
    raise exception 'Choose the completion state for this action';
  end if;
  select * into current_task from public.tasks where user_id = owner_id and id = task_id for update;

  if p_action = 'save' then
    if found and (expected_version is null or current_task.version <> expected_version) then
      raise exception 'This task changed in another window. Refresh and reopen it before saving.';
    end if;
    if current_task.id is null and expected_version is not null then
      raise exception 'This task was deleted. Refresh your task list.';
    end if;
    if nullif(btrim(p_task->>'title'), '') is null then raise exception 'Enter a task title'; end if;
    if coalesce(p_task->>'recurrence_rule', '') not in ('', 'daily', 'weekly', 'monthly') then
      raise exception 'Choose daily, weekly or monthly recurrence';
    end if;
    if nullif(p_task->>'recurrence_rule', '') is not null and nullif(p_task->>'due_date', '') is null then
      raise exception 'Recurring tasks need a due date';
    end if;
    if nullif(btrim(p_task->>'category'), '') is not null then
      insert into public.categories(user_id, title) values (owner_id, btrim(p_task->>'category'))
      on conflict (user_id, title) do nothing;
      select id into category_id from public.categories where user_id = owner_id and title = btrim(p_task->>'category');
    end if;
    if current_task.id is null then
      insert into public.tasks(id, user_id, title) values(task_id, owner_id, btrim(p_task->>'title'))
      returning * into current_task;
    end if;
    update public.tasks set
      title = btrim(p_task->>'title'), description = coalesce(p_task->>'description', ''),
      due_date = nullif(p_task->>'due_date', '')::date,
      priority = coalesce(p_task->>'priority', 'Medium'),
      category = coalesce(btrim(p_task->>'category'), ''), category_id = task_change.category_id,
      estimated_minutes = nullif(p_task->>'estimated_minutes', '')::integer,
      project_id = nullif(p_task->>'project_id', '')::uuid,
      recurrence_rule = nullif(p_task->>'recurrence_rule', ''),
      recurrence_id = case when nullif(p_task->>'recurrence_rule', '') is null then null
        else coalesce(current_task.recurrence_id, task_id) end,
      recurrence_day = case when nullif(p_task->>'recurrence_rule', '') is null then null
        when current_task.due_date is not distinct from nullif(p_task->>'due_date', '')::date
          then coalesce(current_task.recurrence_day, extract(day from nullif(p_task->>'due_date', '')::date)::integer)
        else extract(day from nullif(p_task->>'due_date', '')::date)::integer end,
      version = current_task.version + 1
    where user_id = owner_id and id = task_id;

    if jsonb_typeof(p_task->'steps') is distinct from 'array' then raise exception 'Subtasks must be a list'; end if;
    delete from public.task_steps s where s.user_id = owner_id and s.task_id = task_change.task_id
      and not exists (select 1 from jsonb_array_elements(p_task->'steps') item where (item->>'id')::uuid = s.id);
    for step_data in select value from jsonb_array_elements(p_task->'steps') loop
      insert into public.task_steps(id, user_id, task_id, title, position, completed_at)
      values ((step_data->>'id')::uuid, owner_id, task_id, btrim(step_data->>'title'),
        (step_data->>'position')::integer, (step_data->>'completed_at')::timestamptz)
      on conflict (id) do update set title = excluded.title, position = excluded.position, completed_at = excluded.completed_at
      where task_steps.user_id = owner_id and task_steps.task_id = task_change.task_id;
      if not found then raise exception 'A subtask could not be saved. Refresh and try again.'; end if;
    end loop;
  else
    if current_task.id is null then raise exception 'This task is unavailable. Refresh your task list.'; end if;
    if p_action = 'complete' and (current_task.completed_at is not null) = p_completed then
      return public.task_records();
    end if;
    if expected_version is null or current_task.version <> expected_version then
      raise exception 'This task changed in another window. Refresh and reopen it before saving.';
    end if;
    if p_action = 'delete' then
      delete from public.tasks where user_id = owner_id and id = task_id;
    elsif p_action = 'archive' then
      update public.tasks set archived_at = case when p_completed then now() else null end, version = version + 1
      where user_id = owner_id and id = task_id;
    elsif p_action = 'step' then
      update public.task_steps s set completed_at = case when p_completed then now() else null end
      where s.user_id = owner_id and s.task_id = task_change.task_id and s.id = p_step_id;
      if not found then raise exception 'This subtask is unavailable. Refresh your task list.'; end if;
      update public.tasks set version = version + 1 where user_id = owner_id and id = task_id;
    elsif p_action = 'complete' then
      if current_task.archived_at is not null then raise exception 'Restore this task before completing it'; end if;
      update public.tasks set completed_at = case when p_completed then now() else null end, version = version + 1
      where user_id = owner_id and id = task_id;
      if p_completed and current_task.recurrence_rule in ('daily', 'weekly', 'monthly') and current_task.due_date is not null then
        series_id := coalesce(current_task.recurrence_id, current_task.id);
        anchor_day := coalesce(current_task.recurrence_day, extract(day from current_task.due_date)::integer);
        if current_task.recurrence_rule = 'monthly' then
          next_date := (date_trunc('month', current_task.due_date) + interval '1 month')::date;
          next_date := next_date + least(anchor_day, extract(day from (next_date + interval '1 month - 1 day'))::integer) - 1;
        else
          next_date := current_task.due_date + case when current_task.recurrence_rule = 'weekly' then 7 else 1 end;
        end if;
        next_id := gen_random_uuid();
        insert into public.tasks(id, user_id, title, description, category, category_id, priority, due_date,
          estimated_minutes, project_id, goal_id, milestone_id, recurrence_rule, recurrence_id, recurrence_day)
        values (next_id, owner_id, current_task.title, current_task.description, current_task.category, current_task.category_id,
          current_task.priority, next_date, current_task.estimated_minutes, current_task.project_id,
          current_task.goal_id, current_task.milestone_id, current_task.recurrence_rule, series_id, anchor_day)
        on conflict (user_id, recurrence_id, due_date) do nothing returning * into new_task;
        if found then
          insert into public.task_steps(user_id, task_id, title, position)
          select owner_id, new_task.id, title, position from public.task_steps s
          where s.user_id = owner_id and s.task_id = task_change.task_id;
        end if;
      end if;
    else
      raise exception 'Unsupported task action';
    end if;
  end if;
  return public.task_records();
end;
$$;

create function public.save_project(p_project jsonb) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  record public.projects;
  project_id uuid := (p_project->>'id')::uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to save projects'; end if;
  select * into record from public.projects where user_id = auth.uid() and id = project_id for update;
  if found then
    if record.version is distinct from (p_project->>'version')::integer then
      raise exception 'This project changed in another window. Refresh and reopen it.';
    end if;
    update public.projects set title = btrim(p_project->>'title'), notes = coalesce(p_project->>'notes', ''),
      due_date = nullif(p_project->>'due_date', '')::date, version = version + 1
    where user_id = auth.uid() and id = project_id returning * into record;
  else
    if (p_project->>'version')::integer is distinct from 0 then raise exception 'This project is unavailable. Refresh and try again.'; end if;
    insert into public.projects(id, user_id, title, notes, due_date)
    values(project_id, auth.uid(), btrim(p_project->>'title'), coalesce(p_project->>'notes', ''), nullif(p_project->>'due_date', '')::date)
    returning * into record;
  end if;
  return to_jsonb(record);
end;
$$;

revoke all on function public.task_records() from public, anon;
revoke all on function public.mutate_task(text, jsonb, uuid, boolean) from public, anon;
revoke all on function public.save_project(jsonb) from public, anon;
grant execute on function public.task_records() to authenticated;
grant execute on function public.mutate_task(text, jsonb, uuid, boolean) to authenticated;
grant execute on function public.save_project(jsonb) to authenticated;

commit;
