alter table public.sajra_daily_participants
  add column if not exists batch_day integer not null default 0;

alter table public.sajra_daily_participants
  drop constraint if exists sajra_daily_participants_batch_day_check;

alter table public.sajra_daily_participants
  add constraint sajra_daily_participants_batch_day_check check (batch_day >= 0);

create index if not exists sajra_daily_participants_activity_cycle_day_idx
  on public.sajra_daily_participants (activity_id, cycle_number, batch_day, completed_at desc);
