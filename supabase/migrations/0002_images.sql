-- Jarvis: private storage for generated images.
-- Files live at images/<user id>/<file>.png and only their owner can read them.
-- Run in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('images', 'images', false, 10485760, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "jarvis images: select own" on storage.objects;
drop policy if exists "jarvis images: insert own" on storage.objects;
drop policy if exists "jarvis images: delete own" on storage.objects;

create policy "jarvis images: select own" on storage.objects
  for select to authenticated
  using (bucket_id = 'images' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "jarvis images: insert own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'images' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "jarvis images: delete own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'images' and (storage.foldername(name))[1] = (select auth.uid())::text);
