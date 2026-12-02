begin;

create function public.notification_defaults() returns jsonb language sql immutable set search_path='' as $$
 select '{"enabled":false,"browser_enabled":false,"quiet_enabled":true,"quiet_start":1320,"quiet_end":420,"deadline_time":540,"routine_time":540,"habit_time":1140,"morning_time":480,"review_time":1080,"review_day":0,"snooze_minutes":15,"categories":{"tasks":true,"calendar":true,"routines":true,"habits":true,"milestones":true,"focus":true,"morning":false,"review":false},"leads":{"tasks":0,"calendar":15,"routines":0,"habits":0,"milestones":1440,"focus":5,"morning":0,"review":0}}'::jsonb;
$$;
create function public.valid_notification_settings(s jsonb) returns boolean language plpgsql immutable set search_path='' as $$
declare d jsonb:=public.notification_defaults();k text;
begin
 if jsonb_typeof(s)is distinct from'object' or(select array_agg(key order by key)from jsonb_object_keys(s)key)is distinct from(select array_agg(key order by key)from jsonb_object_keys(d)key)then return false;end if;
 foreach k in array array['enabled','browser_enabled','quiet_enabled']loop if jsonb_typeof(s->k)is distinct from'boolean'then return false;end if;end loop;
 foreach k in array array['quiet_start','quiet_end','deadline_time','routine_time','habit_time','morning_time','review_time','review_day','snooze_minutes']loop
  if jsonb_typeof(s->k)is distinct from'number' or(s->>k)!~'^\d+$' or(s->>k)::numeric>1439 then return false;end if;
 end loop;
 if(s->>'review_day')::int>6 or(s->>'snooze_minutes')::int not between 1 and 1439 or((s->>'quiet_enabled')::boolean and s->>'quiet_start'=s->>'quiet_end')then return false;end if;
 foreach k in array array['categories','leads']loop
  if jsonb_typeof(s->k)is distinct from'object' or(select array_agg(key order by key)from jsonb_object_keys(s->k)key)is distinct from array['calendar','focus','habits','milestones','morning','review','routines','tasks']then return false;end if;
 end loop;
 if exists(select 1 from jsonb_each(s->'categories')e where jsonb_typeof(e.value)<>'boolean')or exists(select 1 from jsonb_each(s->'leads')e where jsonb_typeof(e.value)<>'number' or e.value::text!~'^\d+$' or e.value::text::numeric>10080)then return false;end if;
 return s->'leads'->>'morning'='0' and s->'leads'->>'review'='0';
end;$$;
create table public.notification_settings(
 user_id uuid primary key references auth.users(id)on delete cascade,settings jsonb not null default public.notification_defaults() check(public.valid_notification_settings(settings)),
 version int not null default 1,revision bigint not null default 0,dirty boolean not null default true,last_synced_at timestamptz,next_refresh_at timestamptz
);
create table public.notification_items(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id)on delete cascade,source_key text not null,
 category text not null check(category in('tasks','calendar','routines','habits','milestones','focus','morning','review')),
 title text not null,target jsonb not null,source_stamp text not null,scheduled_at timestamptz not null,deliver_at timestamptz not null,expires_at timestamptz not null,
 delivered_at timestamptz,read_at timestamptz,dismissed_at timestamptz,cancelled_at timestamptz,snoozed_until timestamptz,
 delivery_cycle int not null default 1,version int not null default 1,created_at timestamptz not null default now(),unique(user_id,source_key),unique(user_id,id)
);
create index notification_owner_cursor on public.notification_items(user_id,created_at desc,id desc);
create index notification_owner_due on public.notification_items(user_id,deliver_at)where cancelled_at is null and dismissed_at is null;
create table public.notification_deliveries(
 user_id uuid not null,notification_id uuid not null,delivery_cycle int not null,channel text not null check(channel in('browser','ios','android')),
 attempted_at timestamptz not null default now(),primary key(user_id,notification_id,delivery_cycle,channel),
 foreign key(user_id,notification_id)references public.notification_items(user_id,id)on delete cascade
);
alter table public.notification_settings enable row level security;alter table public.notification_items enable row level security;alter table public.notification_deliveries enable row level security;
create policy own_notification_settings on public.notification_settings for select to authenticated using(user_id=auth.uid());
create policy own_notification_items on public.notification_items for select to authenticated using(user_id=auth.uid());
create policy own_notification_deliveries on public.notification_deliveries for select to authenticated using(user_id=auth.uid());
revoke all on public.notification_settings,public.notification_items,public.notification_deliveries from public,anon,authenticated;

-- Portable clients use the same server clock, local-date rules and account timezone.
create function public.notification_quiet_end(p_at timestamptz,p_zone text,s jsonb)returns timestamptz language plpgsql stable set search_path='' as $$
declare local_at timestamp:=p_at at time zone p_zone;m int:=extract(hour from local_at)::int*60+extract(minute from local_at)::int;a int:=(s->>'quiet_start')::int;b int:=(s->>'quiet_end')::int;d date:=local_at::date;
begin
 if not(s->>'quiet_enabled')::boolean then return p_at;end if;
 if(a<b and m>=a and m<b)or(a>b and(m>=a or m<b))then
  if a>b and m>=a then d:=d+1;end if;
  return(d::timestamp+b*interval'1 minute')at time zone p_zone;
 end if;return p_at;
end;$$;

create function public.notification_candidates(p_now timestamptz,s jsonb)returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare zone text:=coalesce((select timezone from public.user_settings where user_id=auth.uid()),'UTC');today date;result jsonb;
begin
 if auth.uid()is null then raise exception 'Sign in to use reminders';end if;
 if not(s->>'enabled')::boolean then return '{}'::jsonb;end if;
 today:=(p_now at time zone zone)::date;
 if(select count(*)from public.tasks where user_id=auth.uid()and completed_at is null and archived_at is null)>2000
  or(select count(*)from public.calendar_events where user_id=auth.uid())>2000
  or(select count(*)from public.routines where user_id=auth.uid()and archived_at is null)>500
  or(select count(*)from public.habits where user_id=auth.uid()and archived_at is null)>300
  or(select count(*)from public.milestones where user_id=auth.uid()and completed_at is null)>1000 then raise exception 'Too many planner records for bounded reminders. Reduce active records before enabling reminders.';end if;
 with dates as(select d::date as day from pg_catalog.generate_series((today-1)::timestamp,(today+15)::timestamp,interval'1 day')d),
 events as(select i.event_id,i.root_id,case when e.all_day and e.series_id is null and e.recurrence_rule is null then e.start_date else i.original_date end as original_date,i.starts_at,i.ends_at,e.title,e.category,e.task_id,e.reminder_minutes from public.calendar_instances((today-1)::timestamp at time zone zone,(today+16)::timestamp at time zone zone)i
  join public.calendar_events e on e.user_id=auth.uid()and e.id=i.event_id where(e.task_id is null or exists(select 1 from public.tasks t where t.user_id=auth.uid()and t.id=e.task_id and t.completed_at is null and t.archived_at is null))),
 rd as(select r.id,d.day,coalesce(nullif(o.definition,'{}'::jsonb),public.routine_definition(r.id))as def,o.completed_at,o.skipped_at
  from public.routines r cross join dates d left join public.routine_occurrences o on o.user_id=r.user_id and o.routine_id=r.id and o.occurrence_date=d.day
  where r.user_id=auth.uid()and r.archived_at is null and r.starts_on<=d.day),
 hd as(select h.id,d.day,public.habit_rule(h.id,d.day)as def from public.habits h cross join dates d where h.user_id=auth.uid()and h.archived_at is null and h.starts_on<=d.day),
 base as(
  select 'tasks'::text as category,'task:'||t.id as prefix,t.title,
   jsonb_build_object('kind','task','id',t.id,'date',t.due_date)as target,
   (t.due_date::timestamp+(s->>'deadline_time')::int*interval'1 minute')at time zone zone as anchor,(t.due_date+1)::timestamp at time zone zone as expires,
   array[(s->'leads'->>'tasks')::int]as offsets from public.tasks t where t.user_id=auth.uid()and t.completed_at is null and t.archived_at is null and t.due_date between today-1 and today+15
  union all select case when e.category='Focus'then'focus'else'calendar'end,'event:'||e.root_id||':'||e.original_date,e.title,
   jsonb_build_object('kind','event','id',e.root_id,'date',(e.starts_at at time zone zone)::date,'occurrence',e.original_date,'task_id',e.task_id),e.starts_at,e.ends_at,
   case when cardinality(e.reminder_minutes)>0 then e.reminder_minutes else array[(s->'leads'->>case when e.category='Focus'then'focus'else'calendar'end)::int]end from events e
  union all select 'routines','routine:'||r.id||':'||r.day,r.def->>'title',jsonb_build_object('kind','routine','id',r.id,'date',r.day),
   (r.day+coalesce(nullif(r.def->>'preferred_time','')::time,make_time((s->>'routine_time')::int/60,(s->>'routine_time')::int%60,0)))at time zone zone,(r.day+1)::timestamp at time zone zone,
   case when jsonb_array_length(coalesce(r.def->'reminder_minutes','[]'::jsonb))>0 then array(select value::int from jsonb_array_elements_text(r.def->'reminder_minutes'))else array[(s->'leads'->>'routines')::int]end
   from rd r where r.completed_at is null and r.skipped_at is null and r.def->'scheduled_days'@>jsonb_build_array(extract(dow from r.day)::int)
    and exists(select 1 from jsonb_array_elements(r.def->'steps')st where st->'scheduled_days'@>jsonb_build_array(extract(dow from r.day)::int))
  union all select 'habits','habit:'||h.id||':'||h.day,h.def->>'title',jsonb_build_object('kind','habit','id',h.id,'date',h.day),
   (h.day::timestamp+(s->>'habit_time')::int*interval'1 minute')at time zone zone,(h.day+1)::timestamp at time zone zone,array[(s->'leads'->>'habits')::int]
   from hd h where h.def is not null and h.def->>'archived_at'is null and h.def->'scheduled_days'@>jsonb_build_array(extract(dow from h.day)::int)
    and coalesce((select value from public.habit_logs l where l.user_id=auth.uid()and l.habit_id=h.id and l.log_date=h.day),0)<(h.def->>'target')::numeric
    and(h.def->>'frequency'<>'weekly'or(
     select count(*)from public.habit_logs l cross join lateral(select public.habit_rule(h.id,l.log_date)as def)r
      where l.user_id=auth.uid()and l.habit_id=h.id and l.log_date between date_trunc('week',h.day)::date and h.day and r.def->>'frequency'='weekly'and r.def->>'archived_at'is null and l.value>=(r.def->>'target')::numeric
    )<(
     select least(coalesce((array_agg((r.def->>'sessions_per_week')::int order by d.day)filter(where r.def->>'frequency'='weekly'and r.def->>'archived_at'is null))[1],0),
      count(*)filter(where r.def->>'frequency'='weekly'and r.def->>'archived_at'is null and r.def->'scheduled_days'@>jsonb_build_array(extract(dow from d.day)::int)))
     from(select day::date from pg_catalog.generate_series(date_trunc('week',h.day),date_trunc('week',h.day)+interval'6 days',interval'1 day')day)d cross join lateral(select public.habit_rule(h.id,d.day)as def)r
    ))
  union all select 'milestones','milestone:'||m.id,m.title,jsonb_build_object('kind','milestone','id',m.id,'goal_id',m.goal_id,'date',m.target_date),
   (m.target_date::timestamp+(s->>'deadline_time')::int*interval'1 minute')at time zone zone,(m.target_date+1)::timestamp at time zone zone,array[(s->'leads'->>'milestones')::int]
   from public.milestones m join public.goals g on g.user_id=m.user_id and g.id=m.goal_id where m.user_id=auth.uid()and m.completed_at is null and g.completed_at is null and g.paused_at is null and g.archived_at is null and m.target_date between today-1 and today+15
  union all select 'morning','morning:'||d.day,'Morning plan · '||(select count(*)from public.tasks t where t.user_id=auth.uid()and t.due_date=d.day and t.completed_at is null and t.archived_at is null)||' tasks due · '||(select count(*)from events e where e.starts_at<(d.day+1)::timestamp at time zone zone and e.ends_at>d.day::timestamp at time zone zone)||' events',
   jsonb_build_object('kind','today','date',d.day),(d.day::timestamp+(s->>'morning_time')::int*interval'1 minute')at time zone zone,(d.day+1)::timestamp at time zone zone,array[0]from dates d
  union all select 'review','review:'||d.day,'Time to reflect on last week',jsonb_build_object('kind','review','date',date_trunc('week',d.day)::date-7),
   (d.day::timestamp+(s->>'review_time')::int*interval'1 minute')at time zone zone,(d.day+1)::timestamp at time zone zone,array[0]from dates d where extract(dow from d.day)::int=(s->>'review_day')::int
    and exists(select 1 from public.feedback_settings f where f.user_id=auth.uid()and f.proactive and f.weekly)
 ),candidates as(select distinct b.category,b.prefix||':'||offset_value as source_key,left(b.title,240)as title,b.target,b.expires as expires_at,
   b.anchor-offset_value*interval'1 minute'as scheduled_at from base b cross join lateral unnest(b.offsets)offset_value where(s->'categories'->>b.category)::boolean)
 select coalesce(jsonb_object_agg(c.source_key,to_jsonb(c)||jsonb_build_object('source_stamp',md5(jsonb_build_array(c.category,c.target,c.scheduled_at,c.expires_at)::text))),'{}'::jsonb)into result from candidates c
 where (c.scheduled_at>=p_now-interval'24 hours'or exists(select 1 from public.notification_items i where i.user_id=auth.uid()and i.source_key=c.source_key and i.snoozed_until is not null))and c.scheduled_at<=p_now+interval'8 days'and c.expires_at>p_now;
 if(select count(*)from jsonb_object_keys(result))>20000 then raise exception 'Too many reminders for a bounded refresh. Reduce reminder offsets or active records.';end if;
 return result;
end;$$;

create function public.sync_notifications(p_now timestamptz)returns void language plpgsql security definer set search_path='' as $$
declare owner_id uuid:=auth.uid();s jsonb;state public.notification_settings;zone text;items jsonb;n int:=0;changed int;item jsonb;at_time timestamptz;
begin
 if owner_id is null then raise exception 'Sign in to open notifications';end if;
 perform 1 from public.profiles where user_id=owner_id for update;if not found then raise exception 'Complete your profile first';end if;
 select *into state from public.notification_settings where user_id=owner_id;
 if found and not state.dirty and p_now>=state.last_synced_at and p_now<state.next_refresh_at then return;end if;
 s:=coalesce(state.settings,public.notification_defaults());
 select coalesce(timezone,'UTC')into zone from public.user_settings where user_id=owner_id;zone:=coalesce(zone,'UTC');items:=public.notification_candidates(p_now,s);
 for item in select value from jsonb_each(items)loop
  at_time:=public.notification_quiet_end((item->>'scheduled_at')::timestamptz,zone,s);
  if public.notification_quiet_end(p_now,zone,s)>p_now then at_time:=greatest(at_time,public.notification_quiet_end(p_now,zone,s));end if;
  if at_time>=(item->>'expires_at')::timestamptz and not exists(select 1 from public.notification_items i where i.user_id=owner_id and i.source_key=item->>'source_key'and i.delivered_at is not null and i.cancelled_at is null and i.source_stamp=item->>'source_stamp')then items:=items-(item->>'source_key');continue;end if;
  insert into public.notification_items as old(user_id,source_key,category,title,target,source_stamp,scheduled_at,deliver_at,expires_at)
   values(owner_id,item->>'source_key',item->>'category',item->>'title',item->'target',item->>'source_stamp',(item->>'scheduled_at')::timestamptz,at_time,(item->>'expires_at')::timestamptz)
   on conflict(user_id,source_key)do update set title=excluded.title,target=excluded.target,category=excluded.category,source_stamp=excluded.source_stamp,scheduled_at=excluded.scheduled_at,expires_at=excluded.expires_at,cancelled_at=null,
    deliver_at=case when old.source_stamp<>excluded.source_stamp or old.cancelled_at is not null then excluded.deliver_at when old.delivered_at is null then greatest(public.notification_quiet_end(old.snoozed_until,zone,s),excluded.deliver_at)else old.deliver_at end,
    delivered_at=case when old.source_stamp<>excluded.source_stamp or old.cancelled_at is not null then null else old.delivered_at end,
    read_at=case when old.source_stamp<>excluded.source_stamp or old.cancelled_at is not null then null else old.read_at end,
    dismissed_at=case when old.source_stamp<>excluded.source_stamp or old.cancelled_at is not null then null else old.dismissed_at end,
    snoozed_until=case when old.source_stamp<>excluded.source_stamp or old.cancelled_at is not null then null else old.snoozed_until end,
    delivery_cycle=old.delivery_cycle+case when old.source_stamp<>excluded.source_stamp or old.cancelled_at is not null then 1 else 0 end,version=old.version+1
   where old.title<>excluded.title or old.target<>excluded.target or old.source_stamp<>excluded.source_stamp or old.cancelled_at is not null
    or(old.delivered_at is null and old.deliver_at is distinct from greatest(public.notification_quiet_end(old.snoozed_until,zone,s),excluded.deliver_at));
  get diagnostics changed=row_count;n:=n+changed;
 end loop;
 update public.notification_items set cancelled_at=p_now,version=version+1 where user_id=owner_id and cancelled_at is null and not(items?source_key);
 get diagnostics changed=row_count;n:=n+changed;
 update public.notification_items set delivered_at=p_now,read_at=null,version=version+1 where user_id=owner_id and cancelled_at is null and dismissed_at is null and delivered_at is null and deliver_at<=p_now and expires_at>p_now;
 get diagnostics changed=row_count;n:=n+changed;
 update public.notification_settings set revision=revision+case when n>0 then 1 else 0 end,dirty=false,last_synced_at=p_now,next_refresh_at=least(p_now+interval'1 minute',(select min(deliver_at)from public.notification_items where user_id=owner_id and cancelled_at is null and dismissed_at is null and delivered_at is null and deliver_at>p_now))where user_id=owner_id;
end;$$;

create function public.notification_records(p_before timestamptz default null,p_before_id uuid default null,p_view text default 'Unread')returns jsonb language plpgsql security definer set search_path='' as $$
declare rows jsonb;more boolean;owner_id uuid:=auth.uid();s jsonb;
begin
 if owner_id is null then raise exception 'Sign in to open notifications';end if;
 if p_view is null or p_view not in('Unread','Read','Scheduled','Dismissed','Inactive','All')then raise exception 'Choose a notification view';end if;
 if(p_before is null)<>(p_before_id is null)then raise exception 'Invalid notification cursor';end if;
 perform public.sync_notifications(now());
 select settings||jsonb_build_object('version',version)into s from public.notification_settings where user_id=owner_id;
 with eligible as(select *,case p_view when 'Unread'then deliver_at when 'Scheduled'then deliver_at when 'Read'then read_at when 'Dismissed'then dismissed_at when 'Inactive'then cancelled_at else created_at end as cursor_at
 from public.notification_items where user_id=owner_id and(
 p_view='All'or(p_view='Inactive'and cancelled_at is not null)or(p_view='Dismissed'and cancelled_at is null and dismissed_at is not null)or(p_view='Scheduled'and cancelled_at is null and dismissed_at is null and delivered_at is null)or(p_view='Unread'and cancelled_at is null and dismissed_at is null and delivered_at is not null and read_at is null)or(p_view='Read'and cancelled_at is null and dismissed_at is null and delivered_at is not null and read_at is not null))),
 page as(select *from eligible where p_before is null or case when p_view in('Unread','Scheduled')then(cursor_at,id)>(p_before,p_before_id)else(cursor_at,id)<(p_before,p_before_id)end order by case when p_view in('Unread','Scheduled')then cursor_at end asc,case when p_view not in('Unread','Scheduled')then cursor_at end desc,case when p_view in('Unread','Scheduled')then id end asc,case when p_view not in('Unread','Scheduled')then id end desc limit 101)
 select coalesce(jsonb_agg(to_jsonb(p)-'user_id'order by position)filter(where position<=100),'[]'::jsonb),count(*)>100 into rows,more from(select *,row_number()over(order by case when p_view in('Unread','Scheduled')then cursor_at end asc,case when p_view not in('Unread','Scheduled')then cursor_at end desc,case when p_view in('Unread','Scheduled')then id end asc,case when p_view not in('Unread','Scheduled')then id end desc)as position from page)p;
 -- Strip the pagination helper; only the checked RPC exposes these records.
 select coalesce(jsonb_agg(e-'position'),'[]'::jsonb)into rows from jsonb_array_elements(rows)e;
 return jsonb_build_object('rows',rows,'has_more',more,'settings',coalesce(s,public.notification_defaults()||'{"version":0}'::jsonb),'revision',coalesce((select revision from public.notification_settings where user_id=owner_id),0),'server_now',now(),
 'unread_count',(select count(*)from public.notification_items where user_id=owner_id and delivered_at is not null and read_at is null and dismissed_at is null and cancelled_at is null));
end;$$;
create function public.save_notification_settings(p_settings jsonb)returns jsonb language plpgsql security definer set search_path='' as $$
declare owner_id uuid:=auth.uid();old_version int;
begin
 if owner_id is null then raise exception 'Sign in to save reminders';end if;
 perform 1 from public.profiles where user_id=owner_id for update;if not found then raise exception 'Complete your profile first';end if;
 if not(p_settings?'version')or coalesce(p_settings->>'version','')!~'^\d+$'or not public.valid_notification_settings(p_settings-'version')then raise exception 'Check reminder preferences, times and lead times';end if;
 select version into old_version from public.notification_settings where user_id=owner_id;
 if coalesce(old_version,0)<>(p_settings->>'version')::int then raise exception 'Reminder preferences changed. Reload settings and review your choices.';end if;
 insert into public.notification_settings(user_id,settings,version,revision)values(owner_id,p_settings-'version',coalesce(old_version,0)+1,1)
 on conflict(user_id)do update set settings=excluded.settings,version=excluded.version,revision=notification_settings.revision+1,dirty=true;
 return public.notification_records();
end;$$;
create function public.change_notification(p_id uuid,p_version int,p_action text)returns jsonb language plpgsql security definer set search_path='' as $$
declare n public.notification_items;s jsonb;zone text;until_at timestamptz;
begin
 perform public.sync_notifications(now());select *into n from public.notification_items where user_id=auth.uid()and id=p_id for update;
 if not found or n.version is distinct from p_version then raise exception 'This reminder changed or is unavailable. Refresh notifications.';end if;
 if p_action is null or p_action not in('read','unread','dismiss','snooze')or n.cancelled_at is not null then raise exception 'Choose an active reminder action';end if;
 if p_action in('read','unread','snooze')and(n.delivered_at is null or n.dismissed_at is not null)then raise exception 'This reminder has not been delivered or is dismissed';end if;
 if p_action='snooze'then
  select settings into s from public.notification_settings where user_id=auth.uid();select coalesce(timezone,'UTC')into zone from public.user_settings where user_id=auth.uid();
  until_at:=public.notification_quiet_end(now()+(s->>'snooze_minutes')::int*interval'1 minute',coalesce(zone,'UTC'),s);
  if until_at>=n.expires_at then raise exception 'This reminder expires before that snooze. Open the activity or dismiss it instead.';end if;
 end if;
 update public.notification_items set read_at=case when p_action='read'then now()when p_action in('unread','snooze')then null else read_at end,
  dismissed_at=case when p_action='dismiss'then now()else dismissed_at end,
  snoozed_until=case when p_action='snooze'then until_at else snoozed_until end,deliver_at=case when p_action='snooze'then until_at else deliver_at end,
  delivered_at=case when p_action='snooze'then null else delivered_at end,delivery_cycle=delivery_cycle+case when p_action='snooze'then 1 else 0 end,version=version+1 where user_id=auth.uid()and id=p_id;
 update public.notification_settings set revision=revision+1 where user_id=auth.uid();return public.notification_records();
end;$$;
create function public.claim_browser_notifications()returns jsonb language plpgsql security definer set search_path='' as $$
declare s jsonb;zone text;allowance int;n public.notification_items;result jsonb:='[]'::jsonb;
begin
 perform public.sync_notifications(now());select settings into s from public.notification_settings where user_id=auth.uid();select coalesce(timezone,'UTC')into zone from public.user_settings where user_id=auth.uid();
 if s is null or not(s->>'enabled')::boolean or not(s->>'browser_enabled')::boolean or public.notification_quiet_end(now(),coalesce(zone,'UTC'),s)>now()then return result;end if;
 select least(3-count(*)filter(where attempted_at>now()-interval'1 hour'),12-count(*))::int into allowance from public.notification_deliveries where user_id=auth.uid()and channel='browser'and attempted_at>now()-interval'24 hours';
 for n in select *from public.notification_items i where i.user_id=auth.uid()and i.delivered_at is not null and i.delivered_at>now()-interval'15 minutes'and i.read_at is null and i.dismissed_at is null and i.cancelled_at is null
  and not exists(select 1 from public.notification_deliveries d where d.user_id=i.user_id and d.notification_id=i.id and d.delivery_cycle=i.delivery_cycle and d.channel='browser')order by i.delivered_at,i.id limit greatest(0,allowance)
 loop
  insert into public.notification_deliveries(user_id,notification_id,delivery_cycle,channel)values(auth.uid(),n.id,n.delivery_cycle,'browser')on conflict do nothing;
  if found then result:=result||jsonb_build_array(jsonb_build_object('id',n.id,'delivery_cycle',n.delivery_cycle,'target',n.target));end if;
 end loop;return result;
end;$$;

-- Lightweight invalidation never makes a planner write depend on a large reminder refresh.
create function public.notification_source_changed()returns trigger language plpgsql security definer set search_path='' as $$
declare row_data jsonb:=case when TG_OP='DELETE'then to_jsonb(old)else to_jsonb(new)end;owner_id uuid:=(row_data->>'user_id')::uuid;id_value text:=row_data->>'id';k text;terminal boolean;
begin
 if owner_id is distinct from auth.uid()or not exists(select 1 from public.notification_settings where user_id=owner_id)then return null;end if;
 k:=case TG_TABLE_NAME when'tasks'then'task'when'calendar_events'then'event'when'routines'then'routine'when'habits'then'habit'when'goals'then'goal'when'milestones'then'milestone'else''end;
 terminal:=k<>''and(TG_OP='DELETE'or row_data->>'archived_at'is not null or row_data->>'completed_at'is not null or row_data->>'paused_at'is not null or row_data->>'cancelled'='true');
 if terminal then update public.notification_items set cancelled_at=now(),version=version+1 where user_id=owner_id and cancelled_at is null and((target->>'kind'=k and target->>'id'=id_value)or(k='task'and target->>'task_id'=id_value)or(k='goal'and target->>'goal_id'=id_value));end if;
 update public.notification_settings set dirty=true,revision=revision+1 where user_id=owner_id;return null;
end;$$;
do $$declare t text;begin foreach t in array array['tasks','calendar_events','routines','routine_steps','routine_occurrences','routine_step_logs','habits','habit_logs','habit_revisions','goals','milestones','user_settings','feedback_settings']loop execute format('create trigger notification_source_changed after insert or update or delete on public.%I for each row execute function public.notification_source_changed()',t);end loop;end;$$;

revoke all on function public.notification_defaults(),public.valid_notification_settings(jsonb),public.notification_quiet_end(timestamptz,text,jsonb),public.notification_candidates(timestamptz,jsonb),public.sync_notifications(timestamptz),public.notification_source_changed(),public.notification_records(timestamptz,uuid,text),public.save_notification_settings(jsonb),public.change_notification(uuid,int,text),public.claim_browser_notifications()from public,anon,authenticated;
grant execute on function public.notification_records(timestamptz,uuid,text),public.save_notification_settings(jsonb),public.change_notification(uuid,int,text),public.claim_browser_notifications()to authenticated;
commit;
