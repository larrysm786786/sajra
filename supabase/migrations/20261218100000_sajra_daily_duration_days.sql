alter table public.sajra_daily_activities
  add column if not exists duration_days integer;

alter table public.sajra_daily_activities
  drop constraint if exists sajra_daily_duration_days_check;

alter table public.sajra_daily_activities
  add constraint sajra_daily_duration_days_check
  check (duration_days is null or duration_days between 1 and 50);
