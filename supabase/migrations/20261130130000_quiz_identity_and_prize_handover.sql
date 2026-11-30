-- Bind quiz entries to authenticated guests or logged-in Sajra members and track
-- prize delivery without exposing contact details to public visitors.
alter table public.quiz_entries
  add column if not exists participant_user_id uuid references auth.users(id) on delete set null,
  add column if not exists participant_contact text;

alter table public.quiz_competitions
  add column if not exists prize_handover_status text not null default 'pending'
    check (prize_handover_status in ('pending', 'contacted', 'handed_over')),
  add column if not exists prize_handover_note text,
  add column if not exists prize_handed_over_at timestamptz;

create unique index if not exists quiz_entries_competition_user_key
  on public.quiz_entries (competition_id, participant_user_id)
  where participant_user_id is not null;
