-- Committee payments happen between participants outside Sajra. Store recipient
-- UPI details and payment references so staff can verify transfers manually.
alter table public.savings_committee_payouts
  add column if not exists recipient_upi_id text;

alter table public.savings_committee_contributions
  add column if not exists payment_reference text,
  add column if not exists payment_submitted_at timestamptz;

alter table public.savings_committee_contributions
  drop constraint if exists savings_committee_contributions_status_check;

alter table public.savings_committee_contributions
  add constraint savings_committee_contributions_status_check
  check (status in ('pending', 'submitted', 'received'));

create unique index if not exists savings_committee_contributions_payment_reference_unique
  on public.savings_committee_contributions (committee_id, lower(payment_reference))
  where payment_reference is not null;
