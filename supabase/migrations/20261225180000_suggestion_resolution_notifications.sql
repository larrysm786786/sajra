-- Keep the verified author of a member-submitted suggestion so its resolution
-- can be sent only to that member's registered devices.
create table if not exists public.member_suggestion_submitters (
  suggestion_id bigint primary key,
  member_id bigint not null references public.member_profile_access(member_id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists member_suggestion_submitters_member_idx
  on public.member_suggestion_submitters (member_id);

alter table public.member_suggestion_submitters enable row level security;
revoke all on public.member_suggestion_submitters from public, anon, authenticated;
grant all on public.member_suggestion_submitters to service_role;

create or replace function public.resolve_sajra_suggestion(p_suggestion_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  archive public.sajra_state%rowtype;
  suggestion jsonb;
  resolved_suggestion jsonb;
  next_suggestions jsonb;
begin
  if p_suggestion_id is null or p_suggestion_id <= 0 then
    raise exception 'Invalid suggestion';
  end if;

  select * into archive from public.sajra_state where id = 'main' for update;
  if not found then raise exception 'Sajra archive is not initialized'; end if;

  select value into suggestion
  from jsonb_array_elements(coalesce(archive.state -> 'suggestions', '[]'::jsonb)) as rows(value)
  where (value ->> 'id')::bigint = p_suggestion_id;
  if suggestion is null then raise exception 'Suggestion not found'; end if;
  if suggestion ->> 'status' = 'resolved' then return suggestion; end if;

  resolved_suggestion := jsonb_set(suggestion, '{status}', to_jsonb('resolved'::text));
  select coalesce(jsonb_agg(
    case when (value ->> 'id')::bigint = p_suggestion_id then resolved_suggestion else value end
    order by ordinal
  ), '[]'::jsonb)
  into next_suggestions
  from jsonb_array_elements(coalesce(archive.state -> 'suggestions', '[]'::jsonb)) with ordinality as rows(value, ordinal);

  update public.sajra_state
  set state = jsonb_set(archive.state, '{suggestions}', next_suggestions), updated_at = now()
  where id = 'main';
  return resolved_suggestion;
end;
$$;

revoke all on function public.resolve_sajra_suggestion(bigint) from public, anon, authenticated;
grant execute on function public.resolve_sajra_suggestion(bigint) to service_role;
