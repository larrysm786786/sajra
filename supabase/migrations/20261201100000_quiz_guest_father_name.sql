-- Keep a guest quiz participant's father name with their entry for identification.
-- Existing member and guest entries remain valid with a null value.
alter table public.quiz_entries
  add column if not exists participant_father_name text;
