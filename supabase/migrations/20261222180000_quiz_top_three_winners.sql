-- Preserve a three-place podium for each prize quiz while keeping the existing
-- winner_entry_id and winner fields compatible with older clients.
alter table public.quiz_competitions
  add column if not exists winner_entries jsonb not null default '[]'::jsonb
    check (jsonb_typeof(winner_entries) = 'array');

alter table public.quiz_winner_records
  add column if not exists winners jsonb not null default '[]'::jsonb
    check (jsonb_typeof(winners) = 'array');

update public.quiz_competitions c
set winner_entries = jsonb_build_array(jsonb_build_object(
  'entryId', e.id,
  'place', 1,
  'memberId', e.member_id,
  'memberName', coalesce(nullif(btrim(e.member_name), ''), 'Participant'),
  'participantFatherName', e.participant_father_name,
  'score', e.score,
  'participantType', case when e.member_id is null then 'guest' else 'member' end
))
from public.quiz_entries e
where c.winner_entry_id = e.id and c.winner_entries = '[]'::jsonb;
