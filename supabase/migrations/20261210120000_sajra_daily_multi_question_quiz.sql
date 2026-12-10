alter table public.sajra_daily_activities
  add column if not exists questions jsonb not null default '[]'::jsonb;

alter table public.sajra_daily_activities
  add constraint sajra_daily_questions_array_check
  check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) <= 20);

create table if not exists public.sajra_daily_question_responses (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.sajra_daily_activities(id) on delete cascade,
  participant_hash text not null,
  question_index integer not null check (question_index >= 0),
  answer_index integer not null check (answer_index >= 0),
  is_correct boolean not null,
  created_at timestamptz not null default now(),
  unique (activity_id, participant_hash, question_index)
);

create index if not exists sajra_daily_question_responses_activity_idx
  on public.sajra_daily_question_responses (activity_id, question_index);

alter table public.sajra_daily_question_responses enable row level security;
revoke all on public.sajra_daily_question_responses from public, anon, authenticated;
grant all on public.sajra_daily_question_responses to service_role;
