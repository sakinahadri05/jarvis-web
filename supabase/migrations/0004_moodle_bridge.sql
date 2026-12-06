-- Jarvis: "mailbox" for Moodle data sent by the Claude scheduled task (agent-data JSON).
-- The task only gets an ingest key: it can DROP data in, but never read anything.
-- Run in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.

-- One secret ingest key per user (only its SHA-256 hash is stored).
create table if not exists public.ingest_keys (
  user_id       uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  key_hash      text not null unique,
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz
);

-- Snapshots of the agent-data block (latest 20 per user are kept).
create table if not exists public.moodle_snapshots (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  run_at       timestamptz,
  status       text,
  data         jsonb not null,
  received_at  timestamptz not null default now()
);
create index if not exists moodle_snapshots_user_received_idx
  on public.moodle_snapshots (user_id, received_at desc);

revoke all on public.ingest_keys, public.moodle_snapshots from anon;
grant select, insert, update, delete on public.ingest_keys to authenticated;
grant select, delete on public.moodle_snapshots to authenticated;

alter table public.ingest_keys enable row level security;
alter table public.moodle_snapshots enable row level security;

drop policy if exists "own ingest key: select" on public.ingest_keys;
drop policy if exists "own ingest key: insert" on public.ingest_keys;
drop policy if exists "own ingest key: update" on public.ingest_keys;
drop policy if exists "own ingest key: delete" on public.ingest_keys;
create policy "own ingest key: select" on public.ingest_keys
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "own ingest key: insert" on public.ingest_keys
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own ingest key: update" on public.ingest_keys
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "own ingest key: delete" on public.ingest_keys
  for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "own snapshots: select" on public.moodle_snapshots;
drop policy if exists "own snapshots: delete" on public.moodle_snapshots;
create policy "own snapshots: select" on public.moodle_snapshots
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "own snapshots: delete" on public.moodle_snapshots
  for delete to authenticated using ((select auth.uid()) = user_id);
-- No insert policy: snapshots can only arrive through the function below.

-- The mailbox slot. Callable with the public key + the secret ingest key.
create or replace function public.ingest_moodle_snapshot(p_key text, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_run  timestamptz;
begin
  if p_key is null or length(p_key) < 32 then
    raise exception 'invalid key' using errcode = '28000';
  end if;

  select k.user_id into v_user
  from public.ingest_keys k
  where k.key_hash = encode(extensions.digest(convert_to(p_key, 'UTF8'), 'sha256'), 'hex');
  if v_user is null then
    raise exception 'invalid key' using errcode = '28000';
  end if;

  if p_data is null or jsonb_typeof(p_data) <> 'object' or not (p_data ? 'aufgaben') then
    raise exception 'p_data must be the agent-data object (with "aufgaben")' using errcode = '22023';
  end if;
  if pg_column_size(p_data) > 2000000 then
    raise exception 'payload too large' using errcode = '22023';
  end if;

  begin
    v_run := (p_data ->> 'run')::timestamptz;
  exception when others then
    v_run := null;
  end;

  insert into public.moodle_snapshots (user_id, run_at, status, data)
  values (v_user, v_run, left(p_data ->> 'status', 200), p_data);

  update public.ingest_keys set last_used_at = now() where user_id = v_user;

  delete from public.moodle_snapshots s
  where s.user_id = v_user
    and s.id not in (
      select id from public.moodle_snapshots
      where user_id = v_user
      order by received_at desc
      limit 20
    );

  return jsonb_build_object('ok', true, 'received_at', now());
end;
$$;

revoke all on function public.ingest_moodle_snapshot(text, jsonb) from public;
grant execute on function public.ingest_moodle_snapshot(text, jsonb) to anon, authenticated;
