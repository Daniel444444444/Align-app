begin;

create table public.profiles (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  display_name text not null default '',
  lifestyle text not null default '',
  priority text not null default '',
  challenge text not null default '',
  preferred_schedule text not null default '',
  onboarded_at timestamptz
);

create table public.user_settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  timezone text not null default 'UTC',
  theme text not null default 'system' check (theme in ('system', 'light', 'dark')),
  notifications_enabled boolean not null default false
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (btrim(title) <> ''),
  color text not null default '#6366F1',
  unique (user_id, id),
  unique (user_id, title)
);

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (btrim(title) <> ''),
  motivation text not null default '',
  category_id uuid,
  target_date date,
  kind text not null default 'milestone' check (kind in ('milestone', 'numerical', 'consistency')),
  target_value numeric check (target_value > 0),
  current_value numeric not null default 0 check (current_value >= 0),
  unit text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, id),
  foreign key (user_id, category_id) references public.categories(user_id, id) on delete set null (category_id)
);

create table public.milestones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  goal_id uuid not null,
  title text not null check (btrim(title) <> ''),
  target_date date,
  completed_at timestamptz,
  unique (user_id, id),
  unique (user_id, goal_id, id),
  foreign key (user_id, goal_id) references public.goals(user_id, id) on delete cascade
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (btrim(title) <> ''),
  notes text not null default '',
  due_date date,
  unique (user_id, id)
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (btrim(title) <> ''),
  category text not null default '',
  category_id uuid,
  priority text not null default 'Medium' check (priority in ('High', 'Medium', 'Low')),
  due_date date,
  completed_at timestamptz,
  estimated_minutes integer check (estimated_minutes > 0),
  recurrence_rule text,
  project_id uuid,
  goal_id uuid,
  milestone_id uuid,
  created_at timestamptz not null default now(),
  unique (user_id, id),
  check (milestone_id is null or goal_id is not null),
  foreign key (user_id, category_id) references public.categories(user_id, id) on delete set null (category_id),
  foreign key (user_id, project_id) references public.projects(user_id, id) on delete set null (project_id),
  foreign key (user_id, goal_id) references public.goals(user_id, id) deferrable initially deferred,
  foreign key (user_id, goal_id, milestone_id) references public.milestones(user_id, goal_id, id) on delete set null (milestone_id)
);
create index tasks_owner_due_date on public.tasks (user_id, due_date);

create table public.task_steps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  task_id uuid not null,
  title text not null check (btrim(title) <> ''),
  position integer not null default 0 check (position >= 0),
  completed_at timestamptz,
  unique (user_id, id),
  foreign key (user_id, task_id) references public.tasks(user_id, id) on delete cascade
);

create table public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (btrim(title) <> ''),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  timezone text not null default 'UTC',
  category text not null default '',
  category_id uuid,
  notes text not null default '',
  recurrence_rule text,
  task_id uuid,
  unique (user_id, id),
  foreign key (user_id, category_id) references public.categories(user_id, id) on delete set null (category_id),
  foreign key (user_id, task_id) references public.tasks(user_id, id) on delete set null (task_id)
);
create index calendar_events_owner_start on public.calendar_events (user_id, starts_at);

create table public.routine_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (btrim(title) <> ''),
  definition jsonb not null default '{}' check (jsonb_typeof(definition) = 'object'),
  unique (user_id, id)
);

create table public.routines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (btrim(title) <> ''),
  category_id uuid,
  description text not null default '',
  scheduled_days smallint[] not null default '{0,1,2,3,4,5,6}' check (scheduled_days <@ '{0,1,2,3,4,5,6}'::smallint[]),
  preferred_time time,
  estimated_minutes integer check (estimated_minutes > 0),
  template_id uuid,
  unique (user_id, id),
  foreign key (user_id, category_id) references public.categories(user_id, id) on delete set null (category_id),
  foreign key (user_id, template_id) references public.routine_templates(user_id, id) on delete set null (template_id)
);

create table public.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (btrim(title) <> ''),
  kind text not null default 'boolean' check (kind in ('boolean', 'number', 'duration')),
  target numeric not null default 1 check (target > 0),
  unit text,
  frequency text not null default 'daily' check (frequency in ('daily', 'weekly', 'custom')),
  sessions_per_week integer check (sessions_per_week between 1 and 7),
  scheduled_days smallint[] not null default '{0,1,2,3,4,5,6}' check (scheduled_days <@ '{0,1,2,3,4,5,6}'::smallint[]),
  unique (user_id, id)
);

create table public.routine_steps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  routine_id uuid not null,
  title text not null check (btrim(title) <> ''),
  position integer not null default 0 check (position >= 0),
  instructions text not null default '',
  scheduled_days smallint[] not null default '{0,1,2,3,4,5,6}' check (scheduled_days <@ '{0,1,2,3,4,5,6}'::smallint[]),
  habit_id uuid,
  unique (user_id, id),
  unique (user_id, routine_id, id),
  foreign key (user_id, routine_id) references public.routines(user_id, id) on delete cascade,
  foreign key (user_id, habit_id) references public.habits(user_id, id) on delete set null (habit_id)
);

create table public.routine_occurrences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  routine_id uuid not null,
  occurrence_date date not null,
  completed_at timestamptz,
  unique (user_id, id),
  unique (user_id, routine_id, id),
  unique (user_id, routine_id, occurrence_date),
  foreign key (user_id, routine_id) references public.routines(user_id, id) on delete cascade
);
create index routine_occurrences_owner_date on public.routine_occurrences (user_id, occurrence_date);

create table public.routine_step_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  routine_id uuid not null,
  occurrence_id uuid not null,
  step_id uuid,
  step_snapshot jsonb not null default '{}' check (jsonb_typeof(step_snapshot) = 'object'),
  completed_at timestamptz not null default now(),
  unique (user_id, occurrence_id, step_id),
  foreign key (user_id, routine_id, occurrence_id) references public.routine_occurrences(user_id, routine_id, id) on delete cascade,
  foreign key (user_id, routine_id, step_id) references public.routine_steps(user_id, routine_id, id) on delete set null (step_id)
);

create table public.habit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  habit_id uuid not null,
  log_date date not null,
  value numeric not null check (value >= 0),
  unique (user_id, habit_id, log_date),
  foreign key (user_id, habit_id) references public.habits(user_id, id) on delete cascade
);
create index habit_logs_owner_date on public.habit_logs (user_id, log_date);

create table public.goal_habits (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  goal_id uuid not null,
  habit_id uuid not null,
  primary key (user_id, goal_id, habit_id),
  foreign key (user_id, goal_id) references public.goals(user_id, id) on delete cascade,
  foreign key (user_id, habit_id) references public.habits(user_id, id) on delete cascade
);

create table public.goal_routines (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  goal_id uuid not null,
  routine_id uuid not null,
  primary key (user_id, goal_id, routine_id),
  foreign key (user_id, goal_id) references public.goals(user_id, id) on delete cascade,
  foreign key (user_id, routine_id) references public.routines(user_id, id) on delete cascade
);

create table public.goal_progress_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  goal_id uuid not null,
  value numeric not null check (value >= 0),
  notes text not null default '',
  logged_at timestamptz not null default now(),
  foreign key (user_id, goal_id) references public.goals(user_id, id) on delete cascade
);

create table public.focus_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  task_id uuid,
  goal_id uuid,
  planned_seconds integer not null check (planned_seconds > 0),
  elapsed_seconds integer not null default 0 check (elapsed_seconds >= 0),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  foreign key (user_id, task_id) references public.tasks(user_id, id) on delete set null (task_id),
  foreign key (user_id, goal_id) references public.goals(user_id, id) on delete set null (goal_id)
);
create index focus_sessions_owner_completed on public.focus_sessions (user_id, completed_at);

create table public.mood_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  log_date date not null,
  mood smallint not null check (mood between 1 and 5),
  notes text not null default '',
  unique (user_id, log_date)
);

create table public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null default '',
  body text not null default '',
  created_at timestamptz not null default now()
);

create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (btrim(title) <> ''),
  remind_at timestamptz not null,
  read_at timestamptz,
  task_id uuid,
  event_id uuid,
  routine_id uuid,
  habit_id uuid,
  check (num_nonnulls(task_id, event_id, routine_id, habit_id) <= 1),
  foreign key (user_id, task_id) references public.tasks(user_id, id) on delete cascade,
  foreign key (user_id, event_id) references public.calendar_events(user_id, id) on delete cascade,
  foreign key (user_id, routine_id) references public.routines(user_id, id) on delete cascade,
  foreign key (user_id, habit_id) references public.habits(user_id, id) on delete cascade
);

create table public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null default '',
  created_at timestamptz not null default now(),
  unique (user_id, id)
);

create table public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  conversation_id uuid not null,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  created_at timestamptz not null default now(),
  unique (user_id, id),
  foreign key (user_id, conversation_id) references public.ai_conversations(user_id, id) on delete cascade
);

create table public.ai_proposals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  message_id uuid not null,
  kind text not null check (kind in ('task', 'routine', 'goal', 'event')),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  status text not null default 'pending' check (status in ('pending', 'approved', 'dismissed', 'applied')),
  created_at timestamptz not null default now(),
  foreign key (user_id, message_id) references public.ai_messages(user_id, id) on delete cascade
);

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'profiles', 'user_settings', 'categories', 'goals', 'milestones', 'projects', 'tasks',
    'task_steps', 'calendar_events', 'routine_templates', 'routines', 'routine_steps',
    'routine_occurrences', 'routine_step_logs', 'habits', 'habit_logs', 'goal_habits',
    'goal_routines', 'goal_progress_logs', 'focus_sessions', 'mood_logs', 'notes',
    'reminders', 'ai_conversations', 'ai_messages', 'ai_proposals'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on public.%I from public, anon, authenticated', table_name);
    execute format('grant select, insert, update, delete on public.%I to authenticated', table_name);
    execute format(
      'create policy owner_access on public.%I for all to authenticated
       using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))',
      table_name
    );
  end loop;
end $$;

create function public.finish_onboarding(
  p_name text, p_lifestyle text, p_priority text, p_challenge text, p_schedule text,
  p_timezone text, p_theme text, p_first_goal text, p_first_routine text
) returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  routine_id uuid;
  local_today date;
begin
  if owner_id is null then
    raise exception 'Sign in before finishing onboarding';
  end if;

  -- The primary key serializes concurrent requests. A completed onboarding is a no-op.
  insert into public.profiles (user_id, display_name, lifestyle, priority, challenge, preferred_schedule, onboarded_at)
  values (owner_id, btrim(p_name), p_lifestyle, p_priority, p_challenge, p_schedule, now())
  on conflict (user_id) do update set
    display_name = excluded.display_name, lifestyle = excluded.lifestyle, priority = excluded.priority,
    challenge = excluded.challenge, preferred_schedule = excluded.preferred_schedule, onboarded_at = excluded.onboarded_at
  where profiles.onboarded_at is null;

  if not found then
    return;
  end if;

  local_today := (now() at time zone p_timezone)::date;
  insert into public.user_settings (user_id, timezone, theme)
  values (owner_id, p_timezone, p_theme)
  on conflict (user_id) do update set timezone = excluded.timezone, theme = excluded.theme;

  if nullif(btrim(p_first_goal), '') is not null then
    insert into public.goals (user_id, title) values (owner_id, btrim(p_first_goal));
  end if;

  if nullif(btrim(p_first_routine), '') is not null then
    insert into public.routines (user_id, title) values (owner_id, btrim(p_first_routine))
    returning id into routine_id;
    insert into public.routine_occurrences (user_id, routine_id, occurrence_date)
    values (owner_id, routine_id, local_today);
  end if;
end;
$$;

revoke all on function public.finish_onboarding(text, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.finish_onboarding(text, text, text, text, text, text, text, text, text) to authenticated;

create function public.save_preferences(
  p_name text, p_lifestyle text, p_priority text, p_challenge text, p_schedule text, p_theme text
) returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.profiles set
    display_name = btrim(p_name), lifestyle = p_lifestyle, priority = p_priority,
    challenge = p_challenge, preferred_schedule = p_schedule
  where user_id = auth.uid() and onboarded_at is not null;
  if not found then
    raise exception 'Finish onboarding before editing preferences';
  end if;

  insert into public.user_settings (user_id, theme) values (auth.uid(), p_theme)
  on conflict (user_id) do update set theme = excluded.theme;
end;
$$;

revoke all on function public.save_preferences(text, text, text, text, text, text) from public, anon;
grant execute on function public.save_preferences(text, text, text, text, text, text) to authenticated;

commit;
