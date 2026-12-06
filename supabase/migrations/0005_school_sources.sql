-- Jarvis: the school mailbox accepts several sources.
--   moodle = Lehre (Moodle agent, unchanged)
--   teams  = BM (Teams agent: Teams assignments + OneNote class notebooks)
-- Each source has its own ingest key, so one can be revoked without the other.
-- Run in the Supabase dashboard: SQL Editor -> New query -> paste -> Run. Safe to run twice.

-- 1) Snapshots get a source.
alter table public.moodle_snapshots add column if not exists source text not null default 'moodle';
alter table public.moodle_snapshots drop constraint if exists moodle_snapshots_source_check;
alter table public.moodle_snapshots
  add constraint moodle_snapshots_source_check check (source in ('moodle', 'teams'));
create index if not exists moodle_snapshots_user_source_received_idx
  on public.moodle_snapshots (user_id, source, received_at desc);

-- 2) One key per user AND source (the existing key stays the Moodle key).
alter table public.ingest_keys add column if not exists source text not null default 'moodle';
alter table public.ingest_keys drop constraint if exists ingest_keys_source_check;
alter table public.ingest_keys
  add constraint ingest_keys_source_check check (source in ('moodle', 'teams'));
alter table public.ingest_keys drop constraint if exists ingest_keys_pkey;
alter table public.ingest_keys add constraint ingest_keys_pkey primary key (user_id, source);

-- 3) Generic mailbox slot. Callable with the public key + the secret ingest key of that source.
create or replace function public.ingest_school_snapshot(p_key text, p_source text, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_run  timestamptz;
begin
  if p_source is null or p_source not in ('moodle', 'teams') then
    raise exception 'unknown source' using errcode = '22023';
  end if;
  if p_key is null or length(p_key) < 32 then
    raise exception 'invalid key' using errcode = '28000';
  end if;

  select k.user_id into v_user
  from public.ingest_keys k
  where k.source = p_source
    and k.key_hash = encode(extensions.digest(convert_to(p_key, 'UTF8'), 'sha256'), 'hex');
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

  insert into public.moodle_snapshots (user_id, source, run_at, status, data)
  values (v_user, p_source, v_run, left(p_data ->> 'status', 200), p_data);

  update public.ingest_keys set last_used_at = now()
  where user_id = v_user and source = p_source;

  -- Keep the latest 20 snapshots per source.
  delete from public.moodle_snapshots s
  where s.user_id = v_user
    and s.source = p_source
    and s.id not in (
      select id from public.moodle_snapshots
      where user_id = v_user and source = p_source
      order by received_at desc
      limit 20
    );

  return jsonb_build_object('ok', true, 'source', p_source, 'received_at', now());
end;
$$;

revoke all on function public.ingest_school_snapshot(text, text, jsonb) from public;
grant execute on function public.ingest_school_snapshot(text, text, jsonb) to anon, authenticated;

-- 4) The old Moodle slot keeps working (the Moodle agent needs no change).
create or replace function public.ingest_moodle_snapshot(p_key text, p_data jsonb)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public.ingest_school_snapshot(p_key, 'moodle', p_data);
$$;

revoke all on function public.ingest_moodle_snapshot(text, jsonb) from public;
grant execute on function public.ingest_moodle_snapshot(text, jsonb) to anon, authenticated;
