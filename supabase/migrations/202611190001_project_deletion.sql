begin;

-- Defining this function does not delete records. The app calls it only after confirmation.
create function public.delete_project(p_id uuid, p_version integer) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare owner_id uuid := auth.uid(); project public.projects;
begin
  if owner_id is null then raise exception 'Sign in to delete projects'; end if;
  perform 1 from public.profiles where user_id=owner_id for update;
  select * into project from public.projects where user_id=owner_id and id=p_id for update;
  if not found then raise exception 'This project is unavailable. Refresh and try again.'; end if;
  if p_version is distinct from project.version then raise exception 'This project changed in another window. Refresh and review it before deleting.'; end if;
  -- Include active, completed, archived and generated recurring tasks assigned to this project.
  delete from public.tasks where user_id=owner_id and project_id=p_id;
  delete from public.projects where user_id=owner_id and id=p_id;
  return jsonb_build_object(
    'projects',coalesce((select jsonb_agg(to_jsonb(p)-'user_id' order by p.title,p.id) from public.projects p where p.user_id=owner_id),'[]'::jsonb),
    'tasks',public.task_records(), 'events',public.calendar_records(),
    'reminders',coalesce((select jsonb_agg(to_jsonb(r)) from (select id,title,remind_at from public.reminders
      where user_id=owner_id and read_at is null and remind_at<=now() order by remind_at desc limit 20) r),'[]'::jsonb));
end;
$$;
revoke all on function public.delete_project(uuid,integer) from public,anon;
grant execute on function public.delete_project(uuid,integer) to authenticated;
commit;
