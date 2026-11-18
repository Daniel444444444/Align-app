begin;

alter table public.calendar_events
  add column location text not null default '',
  add column all_day boolean not null default false,
  add column start_date date,
  add column end_date date,
  add column recurrence_until date,
  add column reminder_minutes integer[] not null default '{}',
  add column series_id uuid,
  add column occurrence_date date,
  add column cancelled boolean not null default false,
  add column version integer not null default 1,
  add column source text not null default 'internal',
  add column external_id text,
  add constraint calendar_all_day_dates check (not all_day or (start_date is not null and end_date is not null and end_date > start_date)),
  add constraint calendar_reminders_nonnegative check (0 <= all(reminder_minutes) and array_position(reminder_minutes, null) is null),
  add constraint calendar_series_shape check ((series_id is null and occurrence_date is null)
    or (series_id is not null and occurrence_date is not null and recurrence_rule is null and series_id <> id)),
  add constraint calendar_series_owner foreign key (user_id, series_id) references public.calendar_events(user_id, id) on delete cascade,
  add constraint calendar_exception_unique unique (user_id, series_id, occurrence_date);
create unique index calendar_provider_identity on public.calendar_events(user_id, source, external_id) where external_id is not null;

create function public.calendar_records() returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(e) order by e.starts_at), '[]'::jsonb)
  from public.calendar_events e where e.user_id = auth.uid();
$$;

-- Expand only a requested time window. Recurrences retain local wall-clock times.
create function public.calendar_instances(p_from timestamptz, p_to timestamptz)
returns table(event_id uuid, root_id uuid, original_date date, starts_at timestamptz, ends_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  with settings as (
    select coalesce((select timezone from public.user_settings where user_id = auth.uid()), 'UTC') as calendar_zone
  ), bases as (
    select e.*, case when e.all_day then e.start_date else (e.starts_at at time zone e.timezone)::date end as anchor,
      case when e.all_day then '00:00'::time else (e.starts_at at time zone e.timezone)::time end as start_time,
      case when e.all_day then '00:00'::time else (e.ends_at at time zone e.timezone)::time end as end_time,
      case when e.all_day then e.end_date - e.start_date
        else (e.ends_at at time zone e.timezone)::date - (e.starts_at at time zone e.timezone)::date end as day_span,
      case when e.all_day then settings.calendar_zone else e.timezone end as effective_zone
    from public.calendar_events e cross join settings
    where e.user_id = auth.uid() and e.series_id is null and not e.cancelled
  ), dates as (
    select b.*, d::date as date_value
    from bases b cross join lateral pg_catalog.generate_series(
      greatest(b.anchor, (p_from at time zone b.effective_zone)::date - b.day_span - 2)::timestamp,
      (p_to at time zone b.effective_zone)::date::timestamp + interval '2 days', interval '1 day') d
    where b.recurrence_rule in ('daily', 'weekly', 'monthly')
      and (b.recurrence_until is null or d::date <= b.recurrence_until)
      and (b.recurrence_rule = 'daily'
        or (b.recurrence_rule = 'weekly' and (d::date - b.anchor) % 7 = 0)
        or (b.recurrence_rule = 'monthly' and extract(day from d)::integer =
          least(extract(day from b.anchor)::integer, extract(day from (date_trunc('month', d) + interval '1 month - 1 day'))::integer)))
      and not exists (select 1 from public.calendar_events x where x.user_id = auth.uid()
        and x.series_id = b.id and x.occurrence_date = d::date)
  ), recurring as (
    select d.id, d.id as root, d.date_value,
      (d.date_value + d.start_time) at time zone d.effective_zone as start_instant,
      (d.date_value + d.day_span + d.end_time) at time zone d.effective_zone as end_instant,
      (d.ends_at at time zone d.timezone) - (d.starts_at at time zone d.timezone) as wall_duration
    from dates d
  ), instances as (
    select r.id, r.root, r.date_value, r.start_instant,
      case when r.end_instant > r.start_instant then r.end_instant else r.start_instant + r.wall_duration end as end_instant
    from recurring r
    union all
    select e.id, coalesce(e.series_id, e.id), coalesce(e.occurrence_date, (e.starts_at at time zone e.timezone)::date),
      case when e.all_day then e.start_date::timestamp at time zone settings.calendar_zone else e.starts_at end,
      case when e.all_day then e.end_date::timestamp at time zone settings.calendar_zone else e.ends_at end
    from public.calendar_events e cross join settings
    where e.user_id = auth.uid() and not e.cancelled and (e.series_id is not null or e.recurrence_rule is null)
  )
  select * from instances i where i.start_instant < p_to and i.end_instant > p_from;
$$;

create function public.mutate_calendar(
  p_action text, p_event jsonb, p_scope text default 'series',
  p_original_date date default null, p_allow_conflicts boolean default false
) returns jsonb language plpgsql security invoker set search_path = ''
as $$
<<calendar_change>>
declare
  owner_id uuid := auth.uid();
  root uuid := (p_event->>'id')::uuid;
  base public.calendar_events;
  target uuid;
  starts timestamptz;
  ends timestamptz;
  zone text := p_event->>'timezone';
  is_all_day boolean := coalesce((p_event->>'all_day')::boolean, false);
  first_date date := nullif(p_event->>'start_date', '')::date;
  last_date date := nullif(p_event->>'end_date', '')::date;
  repeating text := nullif(p_event->>'recurrence_rule', '');
  until_date date := nullif(p_event->>'recurrence_until', '')::date;
  expected integer := coalesce((p_event->>'version')::integer, 0);
  occurrence_edit boolean;
  check_date date;
  category_key uuid;
  anchor date;
  check_start timestamptz;
  check_end timestamptz;
  calendar_zone text;
begin
  if owner_id is null then raise exception 'Sign in to change your calendar'; end if;
  if root is null then raise exception 'Event ID is required'; end if;
  if p_scope not in ('series', 'occurrence') then raise exception 'Choose an event edit scope'; end if;
  if p_action not in ('save', 'delete') then raise exception 'Unsupported calendar action'; end if;

  -- Serialize writes per owner so overlap checks also hold for concurrent saves.
  perform 1 from public.profiles where user_id = owner_id for update;
  if not found then raise exception 'Finish onboarding before editing your calendar'; end if;
  select * into base from public.calendar_events e where e.user_id = owner_id and e.id = root and e.series_id is null for update;
  if found then
    if base.version <> expected then raise exception 'This event changed in another window. Refresh and reopen it.'; end if;
  elsif expected <> 0 or p_action = 'delete' then
    raise exception 'This event is unavailable. Refresh your calendar.';
  end if;
  occurrence_edit := p_scope = 'occurrence' and base.recurrence_rule is not null;
  if occurrence_edit and p_original_date is null then raise exception 'Choose an occurrence to edit'; end if;
  if occurrence_edit then
    anchor := (base.starts_at at time zone base.timezone)::date;
    if p_original_date < anchor or (base.recurrence_until is not null and p_original_date > base.recurrence_until)
      or (base.recurrence_rule = 'weekly' and (p_original_date - anchor) % 7 <> 0)
      or (base.recurrence_rule = 'monthly' and extract(day from p_original_date)::integer <>
        least(extract(day from anchor)::integer, extract(day from (date_trunc('month', p_original_date) + interval '1 month - 1 day'))::integer)) then
      raise exception 'This date is not an occurrence in the series. Refresh and choose a scheduled occurrence.';
    end if;
  end if;
  if p_action = 'delete' and not occurrence_edit then
    delete from public.calendar_events where user_id = owner_id and id = root;
    return public.calendar_records();
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = zone) then raise exception 'Choose a valid timezone'; end if;
  if is_all_day then
    if first_date is null or last_date is null or last_date <= first_date then raise exception 'Choose valid all-day event dates'; end if;
    starts := first_date::timestamp at time zone zone;
    ends := last_date::timestamp at time zone zone;
  else
    starts := (p_event->>'starts_at')::timestamptz;
    ends := (p_event->>'ends_at')::timestamptz;
  end if;
  if starts is null or ends is null or ends <= starts then raise exception 'The end must be after the start'; end if;
  if nullif(btrim(p_event->>'title'), '') is null then raise exception 'Enter an event title'; end if;
  if repeating is not null and repeating not in ('daily', 'weekly', 'monthly') then raise exception 'Choose a supported repeat interval'; end if;
  if not occurrence_edit and until_date < (starts at time zone zone)::date then raise exception 'Repeat end date must be on or after the first date'; end if;
  if nullif(btrim(p_event->>'category'), '') is not null then
    insert into public.categories(user_id, title) values(owner_id, btrim(p_event->>'category'))
    on conflict (user_id, title) do nothing;
    select id into category_key from public.categories where user_id = owner_id and title = btrim(p_event->>'category');
  end if;
  target := root;
  if occurrence_edit then
    select id into target from public.calendar_events where user_id = owner_id and series_id = root and occurrence_date = p_original_date;
    target := coalesce(target, gen_random_uuid());
    update public.calendar_events set version = version + 1 where user_id = owner_id and id = root;
  elsif base.id is not null then
    -- A whole-series edit explicitly resets occurrence exceptions.
    delete from public.calendar_events where user_id = owner_id and series_id = root;
  end if;
  insert into public.calendar_events(id, user_id, title, starts_at, ends_at, timezone, category, category_id,
    location, notes, all_day, start_date, end_date, recurrence_rule, recurrence_until, reminder_minutes,
    task_id, series_id, occurrence_date, cancelled, version)
  values(target, owner_id, btrim(p_event->>'title'), starts, ends, zone, coalesce(btrim(p_event->>'category'), ''), category_key,
    coalesce(p_event->>'location', ''), coalesce(p_event->>'notes', ''), is_all_day,
    case when is_all_day then first_date end, case when is_all_day then last_date end,
    case when not occurrence_edit then repeating end, case when not occurrence_edit then until_date end,
    array(select value::integer from jsonb_array_elements_text(coalesce(p_event->'reminder_minutes', '[]'))),
    nullif(p_event->>'task_id', '')::uuid, case when occurrence_edit then root end,
    case when occurrence_edit then p_original_date end, p_action = 'delete', 1)
  on conflict(id) do update set title = excluded.title, starts_at = excluded.starts_at, ends_at = excluded.ends_at,
    timezone = excluded.timezone, category = excluded.category, category_id = excluded.category_id,
    location = excluded.location, notes = excluded.notes, all_day = excluded.all_day,
    start_date = excluded.start_date, end_date = excluded.end_date, recurrence_rule = excluded.recurrence_rule,
    recurrence_until = excluded.recurrence_until, reminder_minutes = excluded.reminder_minutes,
    task_id = excluded.task_id, cancelled = excluded.cancelled, version = calendar_events.version + 1
  where calendar_events.user_id = owner_id;
  if not found then raise exception 'This event could not be saved. Refresh and try again.'; end if;
  check_date := coalesce(p_original_date, (starts at time zone zone)::date);
  select coalesce(timezone, 'UTC') into calendar_zone from public.user_settings where user_id = owner_id;
  calendar_zone := coalesce(calendar_zone, 'UTC');
  check_start := case when is_all_day then first_date::timestamp at time zone calendar_zone else starts end;
  check_end := case when is_all_day then last_date::timestamp at time zone calendar_zone else ends end;
  if p_action = 'save' and not p_allow_conflicts and exists (
    select 1 from public.calendar_instances(check_start, check_end) c
    where (c.event_id <> target or c.original_date <> check_date)
  ) then
    raise exception 'This time overlaps another event. Review the conflict and allow overlaps to save anyway.' using errcode = '23P01';
  end if;
  return public.calendar_records();
end;
$$;

revoke all on function public.calendar_records() from public, anon;
revoke all on function public.calendar_instances(timestamptz, timestamptz) from public, anon;
revoke all on function public.mutate_calendar(text, jsonb, text, date, boolean) from public, anon;
grant execute on function public.calendar_records() to authenticated;
grant execute on function public.calendar_instances(timestamptz, timestamptz) to authenticated;
grant execute on function public.mutate_calendar(text, jsonb, text, date, boolean) to authenticated;
commit;
