begin;

-- Retain the original signature for older clients during native/web rollouts.
create function public.save_preferences(
  p_name text, p_lifestyle text, p_priority text, p_challenge text,
  p_schedule text, p_theme text, p_timezone text
) returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'Choose a valid timezone';
  end if;

  perform public.save_preferences(p_name, p_lifestyle, p_priority, p_challenge, p_schedule, p_theme);
  update public.user_settings set timezone = p_timezone where user_id = auth.uid();
end;
$$;

revoke all on function public.save_preferences(text, text, text, text, text, text, text) from public, anon;
grant execute on function public.save_preferences(text, text, text, text, text, text, text) to authenticated;

commit;
