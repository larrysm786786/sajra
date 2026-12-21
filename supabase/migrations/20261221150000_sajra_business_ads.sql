create table if not exists public.sajra_business_ads (
  id uuid primary key default gen_random_uuid(),
  business_name text not null check (char_length(business_name) between 1 and 100),
  video_url text not null check (video_url like 'https://%'),
  cta_label text,
  cta_url text,
  placements text[] not null check (cardinality(placements) > 0 and placements <@ array['reels','app_fullscreen']::text[]),
  duration_seconds integer not null default 30 check (duration_seconds between 6 and 120),
  skip_after_seconds integer not null default 5 check (skip_after_seconds = 5),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint sajra_business_ads_valid_window check (ends_at > starts_at)
);

create index if not exists sajra_business_ads_public_idx on public.sajra_business_ads (is_active, starts_at, ends_at);
alter table public.sajra_business_ads enable row level security;
revoke all on public.sajra_business_ads from anon, authenticated;
grant all on public.sajra_business_ads to service_role;
