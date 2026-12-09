-- Morning briefing: one per user and day. The text is also posted as a chat
-- (conversation_id) so the user can ask follow-up questions.
-- Run this in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.

create table if not exists public.briefings (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day              date not null,
  content          text not null,
  data             jsonb,
  conversation_id  uuid references public.conversations (id) on delete set null,
  created_at       timestamptz not null default now(),
  unique (user_id, day)
);

create index if not exists briefings_user_day_idx on public.briefings (user_id, day desc);

revoke all on public.briefings from anon;
grant select, insert, update, delete on public.briefings to authenticated;

alter table public.briefings enable row level security;

drop policy if exists "own briefings: select" on public.briefings;
drop policy if exists "own briefings: insert" on public.briefings;
drop policy if exists "own briefings: update" on public.briefings;
drop policy if exists "own briefings: delete" on public.briefings;

create policy "own briefings: select" on public.briefings
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "own briefings: insert" on public.briefings
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own briefings: update" on public.briefings
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "own briefings: delete" on public.briefings
  for delete to authenticated using ((select auth.uid()) = user_id);
