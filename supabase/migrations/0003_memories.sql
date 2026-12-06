-- Jarvis: long-term memory. Facts about the user that Jarvis remembers across all chats.
-- Run in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.

create table if not exists public.memories (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  content     text not null check (char_length(content) between 1 and 500),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists memories_user_created_idx on public.memories (user_id, created_at);

revoke all on public.memories from anon;
grant select, insert, update, delete on public.memories to authenticated;

alter table public.memories enable row level security;

drop policy if exists "own memories: select" on public.memories;
drop policy if exists "own memories: insert" on public.memories;
drop policy if exists "own memories: update" on public.memories;
drop policy if exists "own memories: delete" on public.memories;

create policy "own memories: select" on public.memories
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "own memories: insert" on public.memories
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own memories: update" on public.memories
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "own memories: delete" on public.memories
  for delete to authenticated using ((select auth.uid()) = user_id);
