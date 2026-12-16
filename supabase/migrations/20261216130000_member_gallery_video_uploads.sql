alter table public.member_gallery_submissions
  add column if not exists media_type text not null default 'image'
  check (media_type in ('image', 'video'));

update public.member_gallery_submissions
set media_type = case
  when media_path ~* '\.(mp4|webm|mov)$' then 'video'
  else 'image'
end
where media_type = 'image';

update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array[
      'image/jpeg', 'image/png', 'image/webp',
      'video/mp4', 'video/webm', 'video/quicktime', 'video/3gpp', 'video/3gpp2', 'video/x-m4v',
      'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/wav'
    ]
where id = 'sajra-private-family-media';
