alter table public.sajra_daily_activities
  drop constraint if exists sajra_daily_questions_array_check;

alter table public.sajra_daily_activities
  add constraint sajra_daily_questions_array_check
  check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) <= 50);

alter table public.sajra_daily_question_responses
  add column if not exists cycle_number integer not null default 0 check (cycle_number >= 0);

create index if not exists sajra_daily_question_responses_cycle_idx
  on public.sajra_daily_question_responses (activity_id, cycle_number, question_index);
