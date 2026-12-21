alter table public.quiz_competitions
  add column if not exists question_time_seconds integer not null default 30;

alter table public.quiz_competitions
  drop constraint if exists quiz_competitions_question_time_seconds_check;

alter table public.quiz_competitions
  add constraint quiz_competitions_question_time_seconds_check
  check (question_time_seconds between 5 and 300);
