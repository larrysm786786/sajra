-- Let administrators choose a quiz attempt duration beyond one hour.
-- PostgreSQL integer columns retain their normal 32-bit upper bound.
alter table public.quiz_competitions
  drop constraint if exists quiz_competitions_duration_seconds_check;

alter table public.quiz_competitions
  add constraint quiz_competitions_duration_seconds_check
  check (duration_seconds >= 60);
