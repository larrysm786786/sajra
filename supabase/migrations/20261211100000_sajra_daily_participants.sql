create table if not exists public.sajra_daily_participants (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.sajra_daily_activities(id) on delete cascade,
  participant_hash text not null,
  participant_type text not null check (participant_type in ('guest', 'sajra_member')),
  display_name text not null check (length(btrim(display_name)) between 2 and 80),
  unique_id text,
  member_id bigint,
  cycle_number integer not null check (cycle_number >= 0),
  score integer not null check (score >= 0),
  question_count integer not null check (question_count > 0),
  completed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (activity_id, participant_hash),
  check ((participant_type = 'guest' and member_id is null and unique_id is null)
      or (participant_type = 'sajra_member' and member_id is not null))
);

create index if not exists sajra_daily_participants_activity_completed_idx
  on public.sajra_daily_participants (activity_id, completed_at desc);

alter table public.sajra_daily_participants enable row level security;
revoke all on public.sajra_daily_participants from public, anon, authenticated;
grant all on public.sajra_daily_participants to service_role;

create or replace function public.delete_sajra_daily_participant(p_participant_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $function$
declare
  selected_entry public.sajra_daily_participants%rowtype;
begin
  select * into selected_entry
  from public.sajra_daily_participants
  where id = p_participant_id
  for update;

  if not found then
    raise exception 'Participant entry not found' using errcode = 'P0002';
  end if;

  delete from public.sajra_daily_question_responses
  where activity_id = selected_entry.activity_id
    and participant_hash = selected_entry.participant_hash;

  delete from public.sajra_daily_responses
  where activity_id = selected_entry.activity_id
    and participant_hash = selected_entry.participant_hash;

  delete from public.sajra_daily_participants where id = selected_entry.id;
end;
$function$;

revoke all on function public.delete_sajra_daily_participant(uuid) from public, anon, authenticated;
grant execute on function public.delete_sajra_daily_participant(uuid) to service_role;
