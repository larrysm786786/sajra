alter table public.sajra_business_ads
  alter column video_url drop not null,
  add column if not exists media_path text,
  add column if not exists media_type text not null default 'video';

alter table public.sajra_business_ads
  drop constraint if exists sajra_business_ads_video_url_check;

alter table public.sajra_business_ads
  add constraint sajra_business_ads_media_source_check check (
    (video_url is not null and video_url like 'https://%' and media_path is null)
    or (video_url is null and media_path like 'business-ads/%' and media_type in ('image', 'video'))
  );
