-- Daily non-prize quizzes and family polls.
create table if not exists public.sajra_daily_activities (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('quiz', 'poll')),
  title text not null check (char_length(title) between 1 and 90),
  prompt text not null check (char_length(prompt) between 1 and 500),
  options jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 5),
  correct_index integer,
  explanation text,
  reference text,
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  is_published boolean not null default true,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  constraint sajra_daily_quiz_answer_check check ((kind = 'quiz' and correct_index >= 0 and correct_index < jsonb_array_length(options)) or (kind = 'poll' and correct_index is null)),
  constraint sajra_daily_dates_check check (ends_at > starts_at)
);

create table if not exists public.sajra_daily_responses (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.sajra_daily_activities(id) on delete cascade,
  participant_hash text not null,
  answer_index integer not null check (answer_index >= 0),
  is_correct boolean,
  created_at timestamptz not null default now(),
  unique (activity_id, participant_hash)
);

create index if not exists sajra_daily_activities_public_dates_idx
  on public.sajra_daily_activities (is_published, starts_at desc, ends_at);
create index if not exists sajra_daily_responses_activity_idx
  on public.sajra_daily_responses (activity_id);

alter table public.sajra_daily_activities enable row level security;
alter table public.sajra_daily_responses enable row level security;
revoke all on public.sajra_daily_activities, public.sajra_daily_responses from public, anon, authenticated;
grant all on public.sajra_daily_activities, public.sajra_daily_responses to service_role;
