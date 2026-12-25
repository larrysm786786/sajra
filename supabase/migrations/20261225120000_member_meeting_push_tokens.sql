-- Keep Android push tokens linked to the member currently signed in on each device.
-- Only the service role may read or change these tokens.
create table if not exists public.member_meeting_push_tokens (
  fcm_token text primary key,
  member_id bigint not null references public.member_profile_access(member_id) on delete cascade,
  updated_at timestamptz not null default now()
);

create index if not exists member_meeting_push_tokens_member_idx
  on public.member_meeting_push_tokens (member_id);

alter table public.member_meeting_push_tokens enable row level security;
revoke all on public.member_meeting_push_tokens from public, anon, authenticated;
grant all on public.member_meeting_push_tokens to service_role;
