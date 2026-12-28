-- Paused competitions stop accepting entries and quiz submissions until resumed.
alter table public.quiz_competitions
  drop constraint if exists quiz_competitions_status_check;

alter table public.quiz_competitions
  add constraint quiz_competitions_status_check
  check (status in ('draft', 'open', 'paused', 'closed', 'completed', 'cancelled'));

alter table public.quiz_competitions
  add column if not exists start_notification_sent_at timestamptz;
