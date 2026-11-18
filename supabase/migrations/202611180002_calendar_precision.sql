begin;

-- Keep the first occurrence's explicit instant, including an earlier DST-fold offset.
create or replace function public.calendar_instances(p_from timestamptz, p_to timestamptz)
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
      case when d.date_value = d.anchor and not d.all_day then d.starts_at
        else (d.date_value + d.start_time) at time zone d.effective_zone end as start_instant,
      case when d.date_value = d.anchor and not d.all_day then d.ends_at
        else (d.date_value + d.day_span + d.end_time) at time zone d.effective_zone end as end_instant,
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

revoke all on function public.calendar_instances(timestamptz, timestamptz) from public, anon;
grant execute on function public.calendar_instances(timestamptz, timestamptz) to authenticated;
commit;
