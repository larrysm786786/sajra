-- Keep member sign-ins valid on each device instead of replacing the single
-- session stored on member_profile_access at every login.
create table if not exists public.member_profile_sessions (
  session_hash text primary key,
  member_id bigint not null references public.member_profile_access(member_id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists member_profile_sessions_member_expiry_idx
  on public.member_profile_sessions (member_id, expires_at desc);

alter table public.member_profile_sessions enable row level security;
revoke all on public.member_profile_sessions from public, anon, authenticated;
grant all on public.member_profile_sessions to service_role;

insert into public.member_profile_sessions (session_hash, member_id, expires_at)
select session_hash, member_id, session_expires_at
from public.member_profile_access
where session_hash is not null and session_expires_at > now()
on conflict (session_hash) do nothing;
