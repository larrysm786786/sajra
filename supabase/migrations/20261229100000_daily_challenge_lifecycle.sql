do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.sajra_daily_activities'::regclass
      and conname = 'sajra_daily_activities_pkey'
  ) then
    alter table public.sajra_daily_activities
      add constraint sajra_daily_activities_pkey primary key (id);
  end if;
end;
$$;

alter table public.sajra_daily_activities
  add column if not exists result_announced_at timestamptz,
  add column if not exists start_notification_sent_at timestamptz,
  add column if not exists winner_participant_hash text;

create table if not exists public.sajra_daily_attempts (
  activity_id uuid not null references public.sajra_daily_activities(id) on delete cascade,
  participant_hash text not null,
  participant_type text not null check (participant_type in ('guest', 'sajra_member')),
  member_id bigint,
  display_name text,
  unique_id text,
  cycle_number integer not null default 0 check (cycle_number >= 0),
  batch_day integer not null default 0 check (batch_day >= 0),
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  score integer,
  question_count integer,
  primary key (activity_id, participant_hash),
  check ((participant_type = 'guest' and member_id is null and unique_id is null)
      or participant_type = 'sajra_member')
);

create index if not exists sajra_daily_attempts_activity_updated_idx
  on public.sajra_daily_attempts (activity_id, updated_at desc);

create table if not exists public.sajra_daily_private_notices (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.sajra_daily_activities(id) on delete cascade,
  participant_hash text not null,
  title text not null check (length(title) between 1 and 100),
  message text not null check (length(message) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists sajra_daily_private_notices_participant_idx
  on public.sajra_daily_private_notices (activity_id, participant_hash, created_at desc);

alter table public.sajra_daily_private_notices enable row level security;
revoke all on public.sajra_daily_private_notices from public, anon, authenticated;
grant all on public.sajra_daily_private_notices to service_role;

alter table public.sajra_daily_attempts enable row level security;
revoke all on public.sajra_daily_attempts from public, anon, authenticated;
grant all on public.sajra_daily_attempts to service_role;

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

  delete from public.sajra_daily_attempts
  where activity_id = selected_entry.activity_id
    and participant_hash = selected_entry.participant_hash;

  delete from public.sajra_daily_participants where id = selected_entry.id;
end;
$function$;

revoke all on function public.delete_sajra_daily_participant(uuid) from public, anon, authenticated;
grant execute on function public.delete_sajra_daily_participant(uuid) to service_role;
