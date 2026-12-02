begin;
alter table public.mood_logs add column stress smallint check(stress between 1 and 5),add column energy smallint check(energy between 1 and 5),add column version integer not null default 1,add column timezone text not null default 'UTC';
revoke insert,update,delete on public.mood_logs from public,anon,authenticated;
create table public.journal_entries(
  id uuid primary key default gen_random_uuid(),user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  log_date date not null,title text not null check(length(btrim(title)) between 1 and 160),content text not null check(length(btrim(content)) between 1 and 20000),
  mood_tag smallint check(mood_tag between 1 and 5),version integer not null default 1,created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index journal_owner_date on public.journal_entries(user_id,log_date desc,id desc);
create table public.wellness_settings(user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,show_today boolean not null default false,share_checkins boolean not null default false,version integer not null default 1,revision bigint not null default 0);
alter table public.journal_entries enable row level security;alter table public.wellness_settings enable row level security;
create policy own_journal on public.journal_entries for select to authenticated using(user_id=auth.uid());
create policy own_wellness_settings on public.wellness_settings for select to authenticated using(user_id=auth.uid());
revoke all on public.journal_entries,public.wellness_settings from public,anon,authenticated;
grant select on public.journal_entries,public.wellness_settings to authenticated;
create function public.touch_wellness_revision()returns void language sql security invoker set search_path=''as $$
 insert into public.wellness_settings(user_id,version,revision)values(auth.uid(),0,1)on conflict(user_id)do update set revision=wellness_settings.revision+1;
$$;
revoke all on function public.touch_wellness_revision()from public,anon,authenticated;

create function public.wellness_records() returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Sign in to open wellness';end if;
 return jsonb_build_object('today',public.goal_today(),'checkins',coalesce((select jsonb_agg(to_jsonb(m)-'user_id'-'id' order by log_date desc) from public.mood_logs m where user_id=auth.uid()),'[]'::jsonb),
  'revision',coalesce((select revision from public.wellness_settings where user_id=auth.uid()),0),'settings',coalesce((select to_jsonb(s)-'user_id'-'revision' from public.wellness_settings s where user_id=auth.uid()),'{"show_today":false,"share_checkins":false,"version":0}'::jsonb));
end;$$;
create function public.mutate_checkin(p_action text,p_entry jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare owner_id uuid:=auth.uid();d date;expected int;m public.mood_logs;zone text;
begin
 if owner_id is null then raise exception 'Sign in to save a check-in';end if;
 perform 1 from public.profiles where user_id=owner_id for update;if not found then raise exception 'Complete your profile first';end if;
 if p_action is null or p_action not in('save','delete') or jsonb_typeof(p_entry) is distinct from 'object' or not(p_entry?&array['log_date','mood','stress','energy','notes','version','timezone'])
  or(select count(*) from jsonb_object_keys(p_entry))<>7 or coalesce(p_entry->>'version','')!~'^\d+$' then raise exception 'Choose a valid check-in';end if;
 d:=(p_entry->>'log_date')::date;expected:=(p_entry->>'version')::int;
 if d is null or d<'1900-01-01' then raise exception 'Choose a recorded date on or before today';end if;
 select * into m from public.mood_logs where user_id=owner_id and log_date=d for update;
 if coalesce(m.version,0)<>expected then raise exception 'This check-in changed. Refresh wellness and reopen it.';end if;
 if p_action='delete' then delete from public.mood_logs where user_id=owner_id and log_date=d;
 else
  if d>public.goal_today() and m.log_date is null then raise exception 'Choose a recorded date on or before today';end if;
  if jsonb_typeof(p_entry->'mood')<>'number' or coalesce(p_entry->>'mood','')!~'^[1-5]$' or jsonb_typeof(p_entry->'notes')<>'string' or length(p_entry->>'notes')>2000
   or exists(select 1 from jsonb_each(p_entry)e where e.key in('stress','energy') and (jsonb_typeof(e.value)not in('number','null') or (e.value<>'null'::jsonb and e.value::text!~'^[1-5]$'))) then raise exception 'Mood, stress and energy use 1–5; notes have a 2000-character limit';end if;
  select coalesce(timezone,'UTC') into zone from public.user_settings where user_id=owner_id;
  insert into public.mood_logs(user_id,log_date,mood,stress,energy,notes,timezone,version)values(owner_id,d,(p_entry->>'mood')::smallint,(p_entry->>'stress')::smallint,(p_entry->>'energy')::smallint,p_entry->>'notes',coalesce(m.timezone,zone,'UTC'),expected+1)
    on conflict(user_id,log_date) do update set mood=excluded.mood,stress=excluded.stress,energy=excluded.energy,notes=excluded.notes,version=excluded.version;
 end if;
 perform public.touch_wellness_revision();return public.wellness_records();
end;$$;
create function public.save_wellness_settings(p_settings jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare owner_id uuid:=auth.uid();old_version int;expected int;
begin
 if owner_id is null then raise exception 'Sign in to save wellness preferences';end if;
 perform 1 from public.profiles where user_id=owner_id for update;if not found then raise exception 'Complete your profile first';end if;
 if jsonb_typeof(p_settings)is distinct from'object' or not(p_settings?&array['show_today','share_checkins','version']) or(select count(*) from jsonb_object_keys(p_settings))<>3
  or jsonb_typeof(p_settings->'show_today')<>'boolean' or jsonb_typeof(p_settings->'share_checkins')<>'boolean' or coalesce(p_settings->>'version','')!~'^\d+$' then raise exception 'Choose valid wellness preferences';end if;
 expected:=(p_settings->>'version')::int;select version into old_version from public.wellness_settings where user_id=owner_id;
 if coalesce(old_version,0)<>expected then raise exception 'Wellness preferences changed. Refresh and review your choices.';end if;
 insert into public.wellness_settings(user_id,show_today,share_checkins,version)values(owner_id,(p_settings->>'show_today')::boolean,(p_settings->>'share_checkins')::boolean,expected+1)
  on conflict(user_id)do update set show_today=excluded.show_today,share_checkins=excluded.share_checkins,version=excluded.version;
 perform public.touch_wellness_revision();return public.wellness_records();
end;$$;
create function public.journal_records(p_query text default '',p_before_date date default null,p_before_id uuid default null) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare records jsonb;
begin
 if auth.uid() is null then raise exception 'Sign in to open your journal';end if;
 if p_query is null or length(p_query)>200 or (p_before_date is null)<>(p_before_id is null) then raise exception 'Choose a valid journal search';end if;
 select coalesce(jsonb_agg(to_jsonb(j)-'user_id' order by log_date desc,id desc),'[]'::jsonb) into records from(select * from public.journal_entries
  where user_id=auth.uid() and (p_query='' or position(lower(p_query) in lower(title||' '||content))>0)
   and(p_before_date is null or (log_date,id)<(p_before_date,p_before_id)) order by log_date desc,id desc limit 31)j;
 return jsonb_build_object('entries',case when jsonb_array_length(records)>30 then records-30 else records end,'has_more',jsonb_array_length(records)>30);
end;$$;
create function public.mutate_journal(p_action text,p_entry jsonb) returns void language plpgsql security definer set search_path='' as $$
declare owner_id uuid:=auth.uid();sid uuid;expected int;old_version int;old_date date;d date;
begin
 if owner_id is null then raise exception 'Sign in to save your journal';end if;
 perform 1 from public.profiles where user_id=owner_id for update;if not found then raise exception 'Complete your profile first';end if;
 if p_action is null or p_action not in('save','delete') or jsonb_typeof(p_entry)is distinct from'object' or not(p_entry?&array['id','log_date','title','content','mood_tag','version']) or(select count(*) from jsonb_object_keys(p_entry))<>6 or coalesce(p_entry->>'version','')!~'^\d+$' then raise exception 'Choose a valid journal entry';end if;
 sid:=(p_entry->>'id')::uuid;expected:=(p_entry->>'version')::int;select version,log_date into old_version,old_date from public.journal_entries where user_id=owner_id and id=sid for update;
 if sid is null or coalesce(old_version,0)<>expected or (p_action='delete' and old_version is null) then raise exception 'This journal entry changed or is unavailable. Refresh your journal.';end if;
 if p_action='delete' then delete from public.journal_entries where user_id=owner_id and id=sid;
 else
  d:=(p_entry->>'log_date')::date;
  if d is null or d<'1900-01-01' or d>public.goal_today() and old_date is distinct from d or jsonb_typeof(p_entry->'title')<>'string' or length(btrim(p_entry->>'title'))not between 1 and 160
   or jsonb_typeof(p_entry->'content')<>'string' or length(btrim(p_entry->>'content'))not between 1 and 20000
   or jsonb_typeof(p_entry->'mood_tag')not in('null','number') or (p_entry->>'mood_tag')is not null and (p_entry->>'mood_tag')!~'^[1-5]$' then raise exception 'Add a title, journal text and a recorded date; optional mood tags use 1–5';end if;
  insert into public.journal_entries(id,user_id,log_date,title,content,mood_tag,version)values(sid,owner_id,d,btrim(p_entry->>'title'),p_entry->>'content',(p_entry->>'mood_tag')::smallint,expected+1)
   on conflict(id)do update set log_date=excluded.log_date,title=excluded.title,content=excluded.content,mood_tag=excluded.mood_tag,version=excluded.version,updated_at=now() where journal_entries.user_id=owner_id;
  if not found then raise exception 'This journal entry is unavailable';end if;
 end if;
end;$$;

create function public.wellness_ai_context() returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare settings jsonb;
begin
 if auth.uid() is null then raise exception 'Sign in to use Wellness AI';end if;
 settings:=coalesce((select to_jsonb(s)-'user_id' from public.wellness_settings s where user_id=auth.uid()),'{"share_checkins":false,"version":0}'::jsonb);
 return jsonb_build_object('enabled',(settings->>'share_checkins')::boolean,'version',(settings->>'version')::int,'as_of',public.goal_today(),
  'checkins',case when(settings->>'share_checkins')::boolean then coalesce((select jsonb_agg(jsonb_build_object('log_date',m.log_date,'mood',m.mood,'stress',m.stress,'energy',m.energy)order by m.log_date desc)
   from public.mood_logs m where m.user_id=auth.uid() and m.log_date between public.goal_today()-6 and public.goal_today()),'[]'::jsonb)else'[]'::jsonb end);
end;$$;
create table public.wellness_ai_reports(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id)on delete cascade,message_id uuid not null unique,
 question text not null,reply text not null,evidence jsonb not null,mode text not null check(mode in('demo','live')),created_at timestamptz not null default now(),foreign key(user_id,message_id)references public.ai_messages(user_id,id)on delete cascade);
alter table public.wellness_ai_reports enable row level security;
create policy own_wellness_reports on public.wellness_ai_reports for select to authenticated using(user_id=auth.uid());
revoke all on public.wellness_ai_reports from public,anon,authenticated;grant select on public.wellness_ai_reports to authenticated;
create function public.wellness_ai_reports()returns jsonb language sql stable security invoker set search_path=''as $$select coalesce(jsonb_agg(to_jsonb(r)-'user_id'order by created_at desc),'[]'::jsonb)from(select * from public.wellness_ai_reports where user_id=auth.uid()order by created_at desc limit 20)r;$$;
create function public.finish_wellness_reply(p_owner uuid,p_request uuid,p_attempt uuid,p_question text,p_reply text,p_evidence jsonb,p_mode text,p_settings_version int)returns jsonb language plpgsql security definer set search_path=''as $$
declare settings public.wellness_settings;msg jsonb;report public.wellness_ai_reports;
begin
 perform 1 from public.profiles where user_id=p_owner for update;
 select * into settings from public.wellness_settings where user_id=p_owner;
 if coalesce(settings.version,0)<>p_settings_version or(p_mode='live'and not coalesce(settings.share_checkins,false))then raise exception 'Wellness permission changed';end if;
 if p_reply is null or length(btrim(p_reply))not between 1 and 4000 or jsonb_typeof(p_evidence)is distinct from'array' or jsonb_array_length(p_evidence)>7 then raise exception 'Invalid wellness response';end if;
 -- Generic chat history contains a neutral receipt, never the wellness-derived reply or evidence.
 msg:=public.finish_ai_request(p_owner,p_request,p_attempt,'Wellness support saved. Open Wellness to view the private response.',null,'{}'::jsonb);
 update public.ai_conversations set title='Wellness support'where user_id=p_owner and id=(msg->>'conversation_id')::uuid;
 insert into public.wellness_ai_reports(user_id,message_id,question,reply,evidence,mode)values(p_owner,(msg->>'id')::uuid,p_question,p_reply,p_evidence,p_mode)returning * into report;
 return to_jsonb(report)-'user_id';
end;$$;
revoke all on function public.wellness_records(),public.mutate_checkin(text,jsonb),public.save_wellness_settings(jsonb),public.journal_records(text,date,uuid),public.mutate_journal(text,jsonb),public.wellness_ai_context(),public.wellness_ai_reports(),public.finish_wellness_reply(uuid,uuid,uuid,text,text,jsonb,text,integer)from public,anon,authenticated;
grant execute on function public.wellness_records(),public.mutate_checkin(text,jsonb),public.save_wellness_settings(jsonb),public.journal_records(text,date,uuid),public.mutate_journal(text,jsonb),public.wellness_ai_context(),public.wellness_ai_reports()to authenticated;
grant execute on function public.finish_wellness_reply(uuid,uuid,uuid,text,text,jsonb,text,integer)to service_role;
commit;
