begin;
alter table public.ai_conversations add column updated_at timestamptz not null default now(),
 add column context_options jsonb not null default '{"preferences":false,"tasks":false,"calendar":false,"routines":false,"habits":false,"goals":false,"history":true}';
alter table public.ai_messages add column request_id uuid,add column position integer,
 add column status text not null default 'complete' check(status in('pending','complete','error')),
 add column mode text not null default 'unknown' check(mode in('live','demo','unknown')),
 add column error_code text,add column context_options jsonb not null default '{}';
with numbered as(select id,row_number()over(partition by user_id,conversation_id order by created_at,id)::integer as n from public.ai_messages)
 update public.ai_messages m set position=n.n from numbered n where n.id=m.id;
alter table public.ai_messages alter column position set not null;
create unique index ai_message_position on public.ai_messages(user_id,conversation_id,position);
create unique index ai_message_request on public.ai_messages(user_id,request_id,role) where request_id is not null;
create table public.ai_requests(
 user_id uuid not null references auth.users(id) on delete cascade,request_id uuid not null,conversation_id uuid not null,
 attempt_id uuid not null default gen_random_uuid(),status text not null check(status in('pending','complete','error')),
 started_at timestamptz not null default now(),attempts integer not null default 1,usage jsonb not null default '{}',
 primary key(user_id,request_id),foreign key(user_id,conversation_id) references public.ai_conversations(user_id,id) on delete cascade);
create table public.ai_usage(user_id uuid primary key references auth.users(id) on delete cascade,day date not null,day_count integer not null,
 window_start timestamptz not null,window_count integer not null);
alter table public.ai_requests enable row level security;
alter table public.ai_usage enable row level security;
revoke all on public.ai_requests,public.ai_usage from public,anon,authenticated;
-- Browser clients may read their chats, but may not forge assistant messages or proposals.
revoke insert,update,delete on public.ai_conversations,public.ai_messages,public.ai_proposals from authenticated;

create function public.validate_ai_options(p_options jsonb) returns void language plpgsql immutable set search_path='' as $$
begin
 if jsonb_typeof(p_options) is distinct from 'object' or (select count(*) from jsonb_object_keys(p_options))<>7
 or exists(select 1 from jsonb_each(p_options) e where e.key not in('preferences','tasks','calendar','routines','habits','goals','history') or jsonb_typeof(e.value)<>'boolean') then raise exception 'Choose valid sharing settings'; end if;
end;$$;
create function public.ai_conversation_records() returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(c)-'user_id' order by updated_at desc,id),'[]'::jsonb)from public.ai_conversations c where user_id=auth.uid();$$;
create function public.ai_message_records(p_conversation uuid,p_before integer default null) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb;
begin
 if not exists(select 1 from public.ai_conversations where id=p_conversation and user_id=auth.uid())then raise exception 'Conversation unavailable';end if;
 select jsonb_build_object('messages',coalesce((select jsonb_agg(to_jsonb(m)-'user_id' order by position)from(select * from public.ai_messages where user_id=auth.uid()and conversation_id=p_conversation and(p_before is null or position<p_before)order by position desc limit 50)m),'[]'::jsonb),
 'has_more',(select count(*)>50 from public.ai_messages where user_id=auth.uid()and conversation_id=p_conversation and(p_before is null or position<p_before)))into result;return result;
end;$$;
create function public.create_ai_conversation(p_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare owner_id uuid:=auth.uid();row public.ai_conversations;
begin
 if owner_id is null then raise exception 'Sign in to start a conversation';end if;
 perform 1 from public.profiles where user_id=owner_id for update;if not found then raise exception 'Complete your profile first';end if;
 select * into row from public.ai_conversations where user_id=owner_id and id=p_id;
 if found then return to_jsonb(row)-'user_id';end if;
 if(select count(*)from public.ai_conversations where user_id=owner_id)>=100 then raise exception 'Delete an older conversation before starting another';end if;
 insert into public.ai_conversations(id,user_id,title)values(p_id,owner_id,'New conversation')returning * into row;return to_jsonb(row)-'user_id';
end;$$;
create function public.save_ai_privacy(p_id uuid,p_options jsonb)returns jsonb language plpgsql security definer set search_path='' as $$
declare row public.ai_conversations;
begin
 perform public.validate_ai_options(p_options);
 update public.ai_conversations set context_options=p_options,updated_at=now()where id=p_id and user_id=auth.uid() returning * into row;
 if not found then raise exception 'Conversation unavailable';end if;return to_jsonb(row)-'user_id';
end;$$;
create function public.delete_ai_conversation(p_id uuid)returns void language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.ai_requests where conversation_id=p_id and user_id=auth.uid()and status='pending'and started_at>now()-interval '90 seconds')then raise exception 'A reply is still running. Wait before deleting this conversation';end if;
 delete from public.ai_conversations where id=p_id and user_id=auth.uid();if not found then raise exception 'Conversation unavailable';end if;
end;$$;

create function public.ai_context_bundle(p_conversation uuid)returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare opts jsonb;ctx jsonb:='{}';zone text;today date;
begin
 select context_options into opts from public.ai_conversations where id=p_conversation and user_id=auth.uid();if not found then raise exception 'Conversation unavailable';end if;
 perform public.validate_ai_options(opts);
 select coalesce((select timezone from public.user_settings where user_id=auth.uid()),'UTC')into zone;today:=(now()at time zone zone)::date;ctx:=jsonb_build_object('as_of',today);
 if(opts->>'preferences')::boolean then ctx:=ctx||jsonb_build_object('preferences',(select jsonb_build_object('display_name',left(display_name,80),'lifestyle',left(lifestyle,80),'priority',left(priority,80),'preferred_schedule',left(preferred_schedule,80),'timezone',zone)from public.profiles where user_id=auth.uid()));end if;
 if(opts->>'tasks')::boolean then ctx:=ctx||jsonb_build_object('tasks',coalesce((select jsonb_agg(to_jsonb(t))from(select id,left(title,160)as title,due_date,priority,estimated_minutes,completed_at from public.tasks where user_id=auth.uid()and archived_at is null and completed_at is null and(due_date is null or due_date<=today+7)order by case priority when 'High'then 0 when 'Medium'then 1 else 2 end,due_date nulls last,id limit 20)t),'[]'::jsonb));end if;
 if(opts->>'calendar')::boolean then ctx:=ctx||jsonb_build_object('calendar',coalesce((select jsonb_agg(to_jsonb(e))from(select i.root_id as id,left(e.title,160)as title,i.starts_at,i.ends_at,e.all_day,e.task_id from public.calendar_instances(today::timestamp at time zone zone,(today+7)::timestamp at time zone zone)i join public.calendar_events e on e.id=i.event_id and e.user_id=auth.uid()order by i.starts_at limit 30)e),'[]'::jsonb));end if;
 if(opts->>'routines')::boolean then ctx:=ctx||jsonb_build_object('routines',coalesce((select jsonb_agg(to_jsonb(r))from(select id,left(title,160)as title,scheduled_days,preferred_time,estimated_minutes from public.routines where user_id=auth.uid()and archived_at is null order by title,id limit 10)r),'[]'::jsonb));end if;
 if(opts->>'habits')::boolean then ctx:=ctx||jsonb_build_object('habits',coalesce((select jsonb_agg(to_jsonb(h))from(select id,left(title,160)as title,kind,target,unit,frequency,sessions_per_week,scheduled_days from public.habits where user_id=auth.uid()and archived_at is null order by title,id limit 10)h),'[]'::jsonb));end if;
 if(opts->>'goals')::boolean then ctx:=ctx||jsonb_build_object('goals',coalesce((select jsonb_agg(to_jsonb(g))from(select id,left(title,160)as title,kind,target_date,target_value,completed_at from public.goals where user_id=auth.uid()and archived_at is null and paused_at is null order by target_date nulls last,id limit 10)g),'[]'::jsonb));end if;
 return jsonb_build_object('options',opts,'context',ctx,'history',case when(opts->>'history')::boolean then coalesce((select jsonb_agg(to_jsonb(m)-'user_id' order by position)from(select * from public.ai_messages where user_id=auth.uid()and conversation_id=p_conversation and status='complete'order by position desc limit 12)m),'[]'::jsonb)else'[]'::jsonb end);
end;$$;

create function public.begin_ai_request(p_owner uuid,p_conversation uuid,p_request uuid,p_content text,p_options jsonb,p_mode text)returns jsonb language plpgsql security definer set search_path='' as $$
declare convo public.ai_conversations;req public.ai_requests;usage_row public.ai_usage;pos integer;attempt uuid:=gen_random_uuid();answer jsonb;
begin
 if p_owner is null or p_request is null or p_mode not in('live','demo')or p_content is null or length(btrim(p_content))not between 1 and 4000 then raise exception 'AI_INPUT: Invalid message';end if;
 perform public.validate_ai_options(p_options);
 perform 1 from public.profiles where user_id=p_owner for update;if not found then raise exception 'AI_UNAVAILABLE: Complete your profile first';end if;
 select * into convo from public.ai_conversations where id=p_conversation and user_id=p_owner for update;if not found then raise exception 'AI_NOT_FOUND: Conversation unavailable';end if;
 if convo.context_options<>p_options then raise exception 'AI_CONFLICT: Sharing settings changed. Retry your message';end if;
 select * into req from public.ai_requests where user_id=p_owner and request_id=p_request;
 if found then
   if req.conversation_id<>p_conversation or not exists(select 1 from public.ai_messages where user_id=p_owner and request_id=p_request and role='user'and content=p_content)then raise exception 'AI_CONFLICT: This request ID belongs to a different message';end if;
   if req.status='complete'then select to_jsonb(m)-'user_id'into answer from public.ai_messages m where user_id=p_owner and request_id=p_request and role='assistant';return jsonb_build_object('cached',answer);end if;
   if req.status='pending'and req.started_at>now()-interval '90 seconds'then raise exception 'AI_BUSY: A reply is still running. Try again shortly';end if;
   if req.attempts>=5 then raise exception 'AI_LIMIT: Start a new message after five attempts';end if;
 else
   if(select count(*)from public.ai_messages where user_id=p_owner and conversation_id=p_conversation)>=500 then raise exception 'AI_LIMIT: Start a new conversation to continue';end if;
 end if;
 if exists(select 1 from public.ai_requests where user_id=p_owner and status='pending'and started_at>now()-interval '90 seconds')then raise exception 'AI_BUSY: Another reply is still running. Try again shortly';end if;
 select * into usage_row from public.ai_usage where user_id=p_owner for update;
 if found and(usage_row.day=current_date and usage_row.day_count>=50 or usage_row.window_start>now()-interval '60 seconds'and usage_row.window_count>=5)then raise exception 'AI_RATE_LIMIT: Message limit reached. Wait before trying again';end if;
 insert into public.ai_usage values(p_owner,current_date,1,now(),1)on conflict(user_id)do update set
 day=current_date,day_count=case when ai_usage.day=current_date then ai_usage.day_count+1 else 1 end,
 window_start=case when ai_usage.window_start>now()-interval '60 seconds'then ai_usage.window_start else now()end,
 window_count=case when ai_usage.window_start>now()-interval '60 seconds'then ai_usage.window_count+1 else 1 end;
 if req.request_id is null then
   select coalesce(max(position),0)+1 into pos from public.ai_messages where user_id=p_owner and conversation_id=p_conversation;
   insert into public.ai_messages(user_id,conversation_id,request_id,role,content,position,status,mode,context_options)values
    (p_owner,p_conversation,p_request,'user',p_content,pos,'complete',p_mode,p_options),(p_owner,p_conversation,p_request,'assistant','',pos+1,'pending',p_mode,p_options);
   insert into public.ai_requests(user_id,request_id,conversation_id,attempt_id,status)values(p_owner,p_request,p_conversation,attempt,'pending');
 else
   update public.ai_requests set attempt_id=attempt,status='pending',started_at=now(),attempts=attempts+1 where user_id=p_owner and request_id=p_request;
   update public.ai_messages set content='',status='pending',mode=p_mode,error_code=null,context_options=p_options where user_id=p_owner and request_id=p_request and role='assistant';
 end if;
 update public.ai_conversations set updated_at=now(),title=case when title=''or title='New conversation'then left(p_content,60)else title end where user_id=p_owner and id=p_conversation;
 return jsonb_build_object('attempt_id',attempt);
end;$$;
create function public.finish_ai_request(p_owner uuid,p_request uuid,p_attempt uuid,p_content text,p_error text default null,p_usage jsonb default '{}')returns jsonb language plpgsql security definer set search_path='' as $$
declare req public.ai_requests;answer public.ai_messages;
begin
 select * into req from public.ai_requests where user_id=p_owner and request_id=p_request for update;
 if not found or req.attempt_id<>p_attempt or req.status<>'pending'then raise exception 'AI_CONFLICT: Request is no longer pending';end if;
 if p_error is null and(p_content is null or length(btrim(p_content))not between 1 and 8000)then raise exception 'AI_INPUT: Invalid response';end if;
 if p_error is not null and p_error not in('provider_unavailable','cancelled','internal')then raise exception 'AI_INPUT: Invalid error';end if;
 update public.ai_requests set status=case when p_error is null then'complete'else'error'end,usage=p_usage where user_id=p_owner and request_id=p_request;
 update public.ai_messages set content=case when p_error is null then p_content else''end,status=case when p_error is null then'complete'else'error'end,error_code=p_error where user_id=p_owner and request_id=p_request and role='assistant'returning * into answer;
 update public.ai_conversations set updated_at=now()where user_id=p_owner and id=req.conversation_id;
 return to_jsonb(answer)-'user_id';
end;$$;
revoke all on function public.validate_ai_options(jsonb),public.ai_conversation_records(),public.ai_message_records(uuid,integer),public.create_ai_conversation(uuid),public.save_ai_privacy(uuid,jsonb),public.delete_ai_conversation(uuid),public.ai_context_bundle(uuid),public.begin_ai_request(uuid,uuid,uuid,text,jsonb,text),public.finish_ai_request(uuid,uuid,uuid,text,text,jsonb)from public,anon;
revoke all on function public.begin_ai_request(uuid,uuid,uuid,text,jsonb,text),public.finish_ai_request(uuid,uuid,uuid,text,text,jsonb)from authenticated;
grant execute on function public.validate_ai_options(jsonb),public.ai_conversation_records(),public.ai_message_records(uuid,integer),public.create_ai_conversation(uuid),public.save_ai_privacy(uuid,jsonb),public.delete_ai_conversation(uuid),public.ai_context_bundle(uuid)to authenticated;
grant execute on function public.begin_ai_request(uuid,uuid,uuid,text,jsonb,text),public.finish_ai_request(uuid,uuid,uuid,text,text,jsonb)to service_role;
commit;
