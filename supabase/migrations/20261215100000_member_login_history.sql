create table if not exists public.member_login_history (
  id bigint generated always as identity primary key,
  member_id bigint not null,
  unique_id text not null,
  member_name text not null,
  logged_in_at timestamptz not null default now()
);

create index if not exists member_login_history_logged_in_at_idx
  on public.member_login_history (logged_in_at desc);

alter table public.member_login_history enable row level security;
revoke all on public.member_login_history from public, anon, authenticated;
grant all on public.member_login_history to service_role;
