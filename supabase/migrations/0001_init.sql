-- Jarvis v1: conversations + messages, each row owned by one user.
-- Run this in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.

create table if not exists public.conversations (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title       text not null default 'New conversation',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.messages (
  id               uuid primary key default gen_random_uuid(),
  conversation_id  uuid not null references public.conversations (id) on delete cascade,
  user_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  role             text not null check (role in ('user', 'assistant')),
  content          text not null,
  created_at       timestamptz not null default now()
);

create index if not exists conversations_user_updated_idx
  on public.conversations (user_id, updated_at desc);
create index if not exists messages_conversation_created_idx
  on public.messages (conversation_id, created_at);

-- Expose the tables to the Data API for logged-in users only (RLS below still limits rows).
revoke all on public.conversations, public.messages from anon;
grant select, insert, update, delete on public.conversations to authenticated;
grant select, insert, delete on public.messages to authenticated;

-- Row Level Security: every user only sees and changes their own rows.
alter table public.conversations enable row level security;
alter table public.messages enable row level security;

drop policy if exists "own conversations: select" on public.conversations;
drop policy if exists "own conversations: insert" on public.conversations;
drop policy if exists "own conversations: update" on public.conversations;
drop policy if exists "own conversations: delete" on public.conversations;

create policy "own conversations: select" on public.conversations
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "own conversations: insert" on public.conversations
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own conversations: update" on public.conversations
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "own conversations: delete" on public.conversations
  for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "own messages: select" on public.messages;
drop policy if exists "own messages: insert" on public.messages;
drop policy if exists "own messages: delete" on public.messages;

create policy "own messages: select" on public.messages
  for select to authenticated using ((select auth.uid()) = user_id);
-- A message may only be added to a conversation the same user owns.
create policy "own messages: insert" on public.messages
  for insert to authenticated with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id and c.user_id = (select auth.uid())
    )
  );
create policy "own messages: delete" on public.messages
  for delete to authenticated using ((select auth.uid()) = user_id);
