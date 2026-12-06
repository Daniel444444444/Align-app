begin;

create table public.privacy_export_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_started timestamptz not null default now(),
  requests integer not null default 0 check (requests between 0 and 3)
);
alter table public.privacy_export_limits enable row level security;
revoke all on public.privacy_export_limits from anon, authenticated;

-- An explicit allowlist prevents future administrative tables entering downloads.
-- This is a private application-data export, never an Auth credential export.
create function public.export_personal_data() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  table_name text;
  table_names constant text[] := array[
    'profiles','user_settings','categories','goals','milestones','projects','tasks','task_steps',
    'calendar_events','routine_templates','routines','habits','routine_steps','routine_occurrences',
    'routine_step_logs','habit_logs','goal_habits','goal_routines','goal_progress_logs',
    'focus_sessions','mood_logs','notes','reminders','ai_conversations','ai_messages','ai_proposals',
    'habit_revisions','dashboard_settings','dashboard_days','task_completion_facts','ai_requests',
    'ai_usage','scheduling_settings','feedback_settings','feedback_reports','screen_time_days',
    'screen_time_plans','journal_entries','wellness_settings','wellness_ai_reports',
    'notification_settings','notification_items','notification_deliveries','privacy_export_limits'
  ];
  result jsonb := '{}'::jsonb;
  rows_json jsonb;
  row_count bigint;
  byte_count bigint;
  total_rows bigint := 0;
  total_bytes bigint := 0;
  limits public.privacy_export_limits%rowtype;
begin
  if owner_id is null then raise exception 'Sign in before exporting your data.'; end if;
  perform 1 from public.profiles where user_id = owner_id for update;
  if not found then raise exception 'Account is unavailable.'; end if;
  insert into public.privacy_export_limits(user_id) values(owner_id) on conflict do nothing;
  select * into limits from public.privacy_export_limits where user_id = owner_id for update;
  if limits.window_started <= now() - interval '1 hour' then
    update public.privacy_export_limits set requests = 0, window_started = now() where user_id = owner_id;
    limits.requests := 0;
  end if;
  if limits.requests >= 3 then raise exception 'Export limit reached. Try again in one hour.'; end if;
  update public.privacy_export_limits set requests = requests + 1 where user_id = owner_id;
  foreach table_name in array table_names loop
    execute format('select count(*), coalesce(sum(octet_length(to_jsonb(t)::text)),0) from public.%I t where user_id = $1', table_name)
      into row_count, byte_count using owner_id;
    total_rows := total_rows + row_count; total_bytes := total_bytes + byte_count;
    if total_rows > 100000 or total_bytes > 20000000 then
      raise exception 'Your export exceeds the self-service limit. Contact the app operator for a complete secure export. No partial download was created.';
    end if;
    execute format('select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text), ''[]''::jsonb) from public.%I t where user_id = $1', table_name)
      into rows_json using owner_id;
    result := result || jsonb_build_object(table_name, rows_json);
  end loop;
  return jsonb_build_object('format','align-personal-data','version',1,'exported_at',now(),
    'user_id',owner_id,'tables',result);
end;
$$;
revoke all on function public.export_personal_data() from public, anon;
grant execute on function public.export_personal_data() to authenticated;

commit;
