-- Keep winner announcements and public scoreboards when an admin deletes the quiz.
create table if not exists public.quiz_winner_records (
  id uuid primary key default gen_random_uuid(),
  source_competition_id uuid not null unique,
  quiz_title text not null,
  prize text not null,
  winner_name text not null,
  winner_score integer,
  prize_handover_status text not null default 'pending'
    check (prize_handover_status in ('pending', 'contacted', 'handed_over')),
  participants jsonb not null default '[]'::jsonb
    check (jsonb_typeof(participants) = 'array'),
  created_at timestamptz not null default now()
);

alter table public.quiz_winner_records enable row level security;
revoke all on public.quiz_winner_records from public, anon, authenticated;
grant all on public.quiz_winner_records to service_role;

-- Preserve winners already selected before this independent history existed.
insert into public.quiz_winner_records (
  source_competition_id, quiz_title, prize, winner_name, winner_score,
  prize_handover_status, participants, created_at
)
select c.id, c.title, c.prize,
  coalesce(nullif(btrim(w.member_name), ''), 'Participant'), w.score,
  coalesce(c.prize_handover_status, 'pending'),
  coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', e.id,
      'memberName', coalesce(nullif(btrim(e.member_name), ''), 'Participant'),
      'score', e.score
    ) order by e.score desc nulls last, e.submitted_at asc nulls last)
    from public.quiz_entries e
    where e.competition_id = c.id
  ), '[]'::jsonb), c.created_at
from public.quiz_competitions c
join public.quiz_entries w on w.id = c.winner_entry_id
on conflict (source_competition_id) do nothing;
