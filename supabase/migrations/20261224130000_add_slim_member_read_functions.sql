-- Return only the member fields needed by lookup/list workflows so callers do not
-- download every profile photo, publication, and biography from sajra_state.
create or replace function public.sajra_member_directory()
returns setof jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'id', nullif(m.value->>'id', '')::bigint,
    'uniqueId', m.value->>'uniqueId',
    'name', m.value->>'name',
    'gender', m.value->>'gender',
    'dob', m.value->>'dob',
    'dod', m.value->>'dod'
  )
  from public.sajra_state as archive
  cross join lateral jsonb_array_elements(coalesce(archive.state->'members', '[]'::jsonb)) as m(value)
  where archive.id = 'main';
$$;

create or replace function public.sajra_member_by_id(p_member_id bigint)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select m.value
  from public.sajra_state as archive
  cross join lateral jsonb_array_elements(coalesce(archive.state->'members', '[]'::jsonb)) as m(value)
  where archive.id = 'main'
    and nullif(m.value->>'id', '')::bigint = p_member_id
  limit 1;
$$;

create or replace function public.sajra_member_by_unique_id(p_unique_id text)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select m.value
  from public.sajra_state as archive
  cross join lateral jsonb_array_elements(coalesce(archive.state->'members', '[]'::jsonb)) as m(value)
  where archive.id = 'main'
    and upper(m.value->>'uniqueId') = upper(p_unique_id)
  limit 1;
$$;

create or replace function public.sajra_archive_uses_public_url(p_public_url text)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select position(p_public_url in (archive.state - 'activityLog')::text) > 0
  from public.sajra_state as archive
  where archive.id = 'main';
$$;

revoke all on function public.sajra_member_directory() from public, anon, authenticated;
revoke all on function public.sajra_member_by_id(bigint) from public, anon, authenticated;
revoke all on function public.sajra_member_by_unique_id(text) from public, anon, authenticated;
revoke all on function public.sajra_archive_uses_public_url(text) from public, anon, authenticated;
grant execute on function public.sajra_member_directory() to service_role;
grant execute on function public.sajra_member_by_id(bigint) to service_role;
grant execute on function public.sajra_member_by_unique_id(text) to service_role;
grant execute on function public.sajra_archive_uses_public_url(text) to service_role;
