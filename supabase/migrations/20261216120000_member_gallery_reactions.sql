create table if not exists public.member_gallery_likes (
  photo_id uuid not null references public.member_gallery_submissions(id) on delete cascade,
  actor_hash text not null check (length(actor_hash) = 64),
  created_at timestamptz not null default now(),
  primary key (photo_id, actor_hash)
);

create table if not exists public.member_gallery_comments (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null references public.member_gallery_submissions(id) on delete cascade,
  actor_hash text not null check (length(actor_hash) = 64),
  author_name text not null default 'Visitor' check (length(author_name) between 1 and 40),
  body text not null check (length(body) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists member_gallery_comments_photo_created_idx
  on public.member_gallery_comments (photo_id, created_at);

alter table public.member_gallery_likes enable row level security;
alter table public.member_gallery_comments enable row level security;

revoke all on public.member_gallery_likes, public.member_gallery_comments from anon, authenticated;
grant all on public.member_gallery_likes, public.member_gallery_comments to service_role;
