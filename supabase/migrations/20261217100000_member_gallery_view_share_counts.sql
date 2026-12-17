create table if not exists public.member_gallery_views (
  photo_id uuid not null references public.member_gallery_submissions(id) on delete cascade,
  actor_hash text not null check (length(actor_hash) = 64),
  viewed_at timestamptz not null default now(),
  primary key (photo_id, actor_hash)
);

create table if not exists public.member_gallery_shares (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null references public.member_gallery_submissions(id) on delete cascade,
  actor_hash text not null check (length(actor_hash) = 64),
  shared_at timestamptz not null default now()
);

create index if not exists member_gallery_shares_photo_idx
  on public.member_gallery_shares (photo_id);

alter table public.member_gallery_views enable row level security;
alter table public.member_gallery_shares enable row level security;

revoke all on public.member_gallery_views, public.member_gallery_shares from anon, authenticated;
grant all on public.member_gallery_views, public.member_gallery_shares to service_role;

create or replace function public.member_gallery_interaction_counts(photo_ids uuid[], actor_hash_input text)
returns table(photo_id uuid, likes bigint, comments bigint, shares bigint, views bigint, liked boolean)
language sql
stable
security definer
set search_path = public
as $$
  select requested.id,
    (select count(*) from public.member_gallery_likes l where l.photo_id = requested.id),
    (select count(*) from public.member_gallery_comments c where c.photo_id = requested.id),
    (select count(*) from public.member_gallery_shares s where s.photo_id = requested.id),
    (select count(*) from public.member_gallery_views v where v.photo_id = requested.id),
    exists(select 1 from public.member_gallery_likes l where l.photo_id = requested.id and l.actor_hash = actor_hash_input)
  from unnest(photo_ids) as requested(id);
$$;

revoke all on function public.member_gallery_interaction_counts(uuid[], text) from public, anon, authenticated;
grant execute on function public.member_gallery_interaction_counts(uuid[], text) to service_role;
