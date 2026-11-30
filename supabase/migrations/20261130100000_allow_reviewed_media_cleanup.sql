-- Rejected member photos retain their review record, but no longer retain the file path.
alter table public.member_gallery_submissions alter column media_path drop not null;
