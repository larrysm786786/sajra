-- Recreate the uniqueness keys required by gallery and Daily Challenge writes.
-- Duplicate rows were removed before applying this migration.
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.family_feature_audit'::regclass and conname = 'family_feature_audit_pkey') then
    alter table public.family_feature_audit add constraint family_feature_audit_pkey primary key (id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.family_memory_capsules'::regclass and conname = 'family_memory_capsules_pkey') then
    alter table public.family_memory_capsules add constraint family_memory_capsules_pkey primary key (id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.member_gallery_comments'::regclass and conname = 'member_gallery_comments_pkey') then
    alter table public.member_gallery_comments add constraint member_gallery_comments_pkey primary key (id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.member_gallery_likes'::regclass and conname = 'member_gallery_likes_pkey') then
    alter table public.member_gallery_likes add constraint member_gallery_likes_pkey primary key (photo_id, actor_hash);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.member_gallery_views'::regclass and conname = 'member_gallery_views_pkey') then
    alter table public.member_gallery_views add constraint member_gallery_views_pkey primary key (photo_id, actor_hash);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.member_login_history'::regclass and conname = 'member_login_history_pkey') then
    alter table public.member_login_history add constraint member_login_history_pkey primary key (id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.member_profile_sessions'::regclass and conname = 'member_profile_sessions_pkey') then
    alter table public.member_profile_sessions add constraint member_profile_sessions_pkey primary key (session_hash);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.profile_update_links'::regclass and conname = 'profile_update_links_pkey') then
    alter table public.profile_update_links add constraint profile_update_links_pkey primary key (token_hash);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.sajra_daily_participants'::regclass and conname = 'sajra_daily_participants_pkey') then
    alter table public.sajra_daily_participants add constraint sajra_daily_participants_pkey primary key (id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.sajra_daily_participants'::regclass and conname = 'sajra_daily_participants_activity_id_participant_hash_key') then
    alter table public.sajra_daily_participants add constraint sajra_daily_participants_activity_id_participant_hash_key unique (activity_id, participant_hash);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.sajra_daily_question_responses'::regclass and conname = 'sajra_daily_question_responses_pkey') then
    alter table public.sajra_daily_question_responses add constraint sajra_daily_question_responses_pkey primary key (id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.sajra_daily_question_responses'::regclass and conname = 'sajra_daily_question_responses_activity_id_participant_hash_question_index_key') then
    alter table public.sajra_daily_question_responses add constraint sajra_daily_question_responses_activity_id_participant_hash_question_index_key unique (activity_id, participant_hash, question_index);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.sajra_family_meeting_participants'::regclass and conname = 'sajra_family_meeting_participants_pkey') then
    alter table public.sajra_family_meeting_participants add constraint sajra_family_meeting_participants_pkey primary key (id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.sajra_family_meeting_participants'::regclass and conname = 'sajra_family_meeting_participants_meeting_id_participant_key_key') then
    alter table public.sajra_family_meeting_participants add constraint sajra_family_meeting_participants_meeting_id_participant_key_key unique (meeting_id, participant_key);
  end if;
end $$;

-- The restored identity values can be ahead of their sequences.
select setval(pg_get_serial_sequence('public.family_feature_audit', 'id'), coalesce(max(id), 1), count(*) > 0)
from public.family_feature_audit;
select setval(pg_get_serial_sequence('public.member_login_history', 'id'), coalesce(max(id), 1), count(*) > 0)
from public.member_login_history;
