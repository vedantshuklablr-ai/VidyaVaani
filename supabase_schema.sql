-- Run once in Supabase Dashboard → SQL Editor.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  preferred_language text not null default 'en-IN',
  theme text not null default 'light' check (theme in ('light', 'dark')),
  updated_at timestamptz not null default now()
);

create table if not exists public.learning_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  topic text not null check (char_length(topic) between 1 and 300),
  language text not null,
  explanation text not null,
  is_bookmarked boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists learning_history_user_created_idx
  on public.learning_history (user_id, created_at desc);
create index if not exists learning_history_bookmarks_idx
  on public.learning_history (user_id, is_bookmarked)
  where is_bookmarked = true;

alter table public.profiles enable row level security;
alter table public.learning_history enable row level security;

drop policy if exists "Users can read own profile" on public.profiles;
create policy "Users can read own profile" on public.profiles
  for select to authenticated using (auth.uid() = id);
drop policy if exists "Users can create own profile" on public.profiles;
create policy "Users can create own profile" on public.profiles
  for insert to authenticated with check (auth.uid() = id);
drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile" on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);
drop policy if exists "Users can delete own profile" on public.profiles;
create policy "Users can delete own profile" on public.profiles
  for delete to authenticated using (auth.uid() = id);

drop policy if exists "Users can read own learning history" on public.learning_history;
create policy "Users can read own learning history" on public.learning_history
  for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Users can create own learning history" on public.learning_history;
create policy "Users can create own learning history" on public.learning_history
  for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Users can update own learning history" on public.learning_history;
create policy "Users can update own learning history" on public.learning_history
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users can delete own learning history" on public.learning_history;
create policy "Users can delete own learning history" on public.learning_history
  for delete to authenticated using (auth.uid() = user_id);
