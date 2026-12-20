-- PiTube database setup. Run in Supabase SQL Editor.
-- This script is designed for the schema discussed in the project.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique,
  email text unique,
  pi_uid text unique,
  auth_provider text default 'email',
  created_at timestamptz default now()
);

create table if not exists public.channels (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid unique references public.profiles(id) on delete cascade,
  name text not null,
  handle text unique not null,
  description text,
  banner_url text,
  avatar_url text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.videos (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid references public.channels(id) on delete cascade,
  title text not null,
  description text,
  video_url text not null,
  thumbnail_url text,
  duration_seconds int default 0,
  views_count bigint default 0,
  is_short boolean default false,
  published_at timestamptz default now(),
  storage_path text
);
alter table public.videos add column if not exists storage_path text;

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  subscriber_id uuid references public.profiles(id) on delete cascade,
  channel_id uuid references public.channels(id) on delete cascade,
  created_at timestamptz default now(),
  unique(subscriber_id, channel_id)
);

create table if not exists public.playlists (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid references public.channels(id) on delete cascade,
  title text not null,
  description text,
  created_at timestamptz default now()
);

create table if not exists public.playlist_videos (
  playlist_id uuid references public.playlists(id) on delete cascade,
  video_id uuid references public.videos(id) on delete cascade,
  position int default 0,
  primary key (playlist_id, video_id)
);

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_channels_updated on public.channels;
create trigger trg_channels_updated before update on public.channels
for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, username)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'username', 'user_' || substr(new.id::text, 1, 8))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists trg_handle_new_user on auth.users;
create trigger trg_handle_new_user after insert on auth.users
for each row execute function public.handle_new_user();

create or replace function public.create_default_channel()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.channels (owner_id, name, handle)
  values (
    new.id,
    coalesce(new.username, 'قناتي'),
    'user_' || substr(new.id::text, 1, 8)
  )
  on conflict (owner_id) do nothing;
  return new;
end;
$$;

drop trigger if exists trg_profile_channel on public.profiles;
create trigger trg_profile_channel after insert on public.profiles
for each row execute function public.create_default_channel();

create or replace function public.increment_views(vid uuid)
returns void language sql security definer set search_path = public as $$
  update public.videos set views_count = views_count + 1 where id = vid;
$$;

-- RLS
alter table public.profiles enable row level security;
alter table public.channels enable row level security;
alter table public.videos enable row level security;
alter table public.subscriptions enable row level security;
alter table public.playlists enable row level security;
alter table public.playlist_videos enable row level security;

drop policy if exists profiles_read_all on public.profiles;
drop policy if exists profiles_read_self on public.profiles;
create policy profiles_read_self on public.profiles for select using (auth.uid() = id);
drop policy if exists profiles_self_update on public.profiles;
create policy profiles_self_update on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists channels_read_all on public.channels;
create policy channels_read_all on public.channels for select using (true);
drop policy if exists channels_owner_insert on public.channels;
create policy channels_owner_insert on public.channels for insert with check (auth.uid() = owner_id);
drop policy if exists channels_owner_update on public.channels;
create policy channels_owner_update on public.channels for update using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
drop policy if exists channels_owner_delete on public.channels;
create policy channels_owner_delete on public.channels for delete using (auth.uid() = owner_id);

drop policy if exists videos_read_all on public.videos;
create policy videos_read_all on public.videos for select using (true);
drop policy if exists videos_owner_manage on public.videos;
create policy videos_owner_manage on public.videos for all
using (channel_id in (select id from public.channels where owner_id = auth.uid()))
with check (channel_id in (select id from public.channels where owner_id = auth.uid()));

drop policy if exists subs_read_all on public.subscriptions;
create policy subs_read_all on public.subscriptions for select using (true);
drop policy if exists subs_self_manage on public.subscriptions;
create policy subs_self_manage on public.subscriptions for all
using (auth.uid() = subscriber_id) with check (auth.uid() = subscriber_id);

drop policy if exists playlists_read_all on public.playlists;
create policy playlists_read_all on public.playlists for select using (true);
drop policy if exists playlists_owner_manage on public.playlists;
create policy playlists_owner_manage on public.playlists for all
using (channel_id in (select id from public.channels where owner_id = auth.uid()))
with check (channel_id in (select id from public.channels where owner_id = auth.uid()));

drop policy if exists playlist_videos_read_all on public.playlist_videos;
create policy playlist_videos_read_all on public.playlist_videos for select using (true);
drop policy if exists playlist_videos_owner_manage on public.playlist_videos;
create policy playlist_videos_owner_manage on public.playlist_videos for all
using (playlist_id in (
  select p.id from public.playlists p join public.channels c on c.id = p.channel_id
  where c.owner_id = auth.uid()
))
with check (playlist_id in (
  select p.id from public.playlists p join public.channels c on c.id = p.channel_id
  where c.owner_id = auth.uid()
));

-- Storage bucket and policies. File path must start with AUTH_USER_ID/
insert into storage.buckets (id, name, public)
values ('channel-media', 'channel-media', true)
on conflict (id) do update set public = true;

drop policy if exists media_insert_own on storage.objects;
create policy media_insert_own on storage.objects for insert
with check (bucket_id = 'channel-media' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists media_update_own on storage.objects;
create policy media_update_own on storage.objects for update
using (bucket_id = 'channel-media' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'channel-media' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists media_delete_own on storage.objects;
create policy media_delete_own on storage.objects for delete
using (bucket_id = 'channel-media' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists media_read_all on storage.objects;
create policy media_read_all on storage.objects for select
using (bucket_id = 'channel-media');
