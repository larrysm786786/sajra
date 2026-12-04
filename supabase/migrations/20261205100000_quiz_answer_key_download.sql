-- Preserve the answer key with the independent public winner record, so it remains
-- downloadable even after the original competition is deleted.
alter table public.quiz_winner_records
  add column if not exists answer_key jsonb not null default '[]'::jsonb
  check (jsonb_typeof(answer_key) = 'array');

-- Backfill existing winner records while their original questions are still present.
update public.quiz_winner_records record
set answer_key = coalesce((
  select jsonb_agg(jsonb_build_object(
    'question', question.prompt,
    'choices', question.choices,
    'correctAnswer', question.choices ->> question.correct_index
  ) order by question.position)
  from public.quiz_questions question
  where question.competition_id = record.source_competition_id
), '[]'::jsonb)
where record.answer_key = '[]'::jsonb;
