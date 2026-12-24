alter table public.sajra_family_meetings
  add column if not exists invited_member_unique_ids text[] not null default '{}';
