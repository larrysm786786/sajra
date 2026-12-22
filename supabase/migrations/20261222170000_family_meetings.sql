create table if not exists public.sajra_family_meetings (
  id uuid primary key default gen_random_uuid(),
  room_code text not null unique check (length(room_code) between 40 and 80),
  title text not null check (length(title) between 1 and 120),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled', 'live', 'ended', 'cancelled')),
  host_type text not null check (host_type in ('member', 'staff')),
  host_member_id bigint,
  host_user_id uuid references auth.users(id),
  host_name text not null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  ended_at timestamptz,
  check (ends_at > starts_at),
  check ((host_type = 'member' and host_member_id is not null and host_user_id is null)
      or (host_type = 'staff' and host_user_id is not null and host_member_id is null))
);

create index if not exists sajra_family_meetings_schedule_idx
  on public.sajra_family_meetings (starts_at desc);

create table if not exists public.sajra_family_meeting_participants (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.sajra_family_meetings(id) on delete cascade,
  participant_key text not null,
  participant_type text not null check (participant_type in ('member', 'staff')),
  member_id bigint,
  member_unique_id text,
  user_id uuid references auth.users(id),
  display_name text not null,
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  join_count integer not null default 1 check (join_count > 0),
  unique (meeting_id, participant_key),
  check ((participant_type = 'member' and member_id is not null and user_id is null)
      or (participant_type = 'staff' and user_id is not null and member_id is null))
);

create index if not exists sajra_family_meeting_participants_meeting_idx
  on public.sajra_family_meeting_participants (meeting_id, joined_at);

alter table public.sajra_family_meetings enable row level security;
alter table public.sajra_family_meeting_participants enable row level security;
revoke all on public.sajra_family_meetings, public.sajra_family_meeting_participants from public, anon, authenticated;
grant all on public.sajra_family_meetings, public.sajra_family_meeting_participants to service_role;
