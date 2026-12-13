begin;

-- Keep role writes under the existing authorization. The trigger also covers
-- writes to a profile that arrive through an existing server-side function.
create or replace function public.guard_profile_super_admin_role()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.is_super_admin is distinct from true then return new; end if;
  elsif new.is_super_admin is not distinct from old.is_super_admin then
    return new;
  end if;

  if public.is_super_admin()
     or auth.role() = 'service_role'
     or (auth.uid() is null and auth.role() is null and current_user in ('postgres', 'supabase_admin'))
  then
    return new;
  end if;

  raise exception using errcode = '42501', message = 'No autorizado a cambiar el rol de super administrador';
end;
$$;
revoke all on function public.guard_profile_super_admin_role() from public, anon, authenticated;

drop trigger if exists guard_profile_super_admin_role on public.profiles;
create trigger guard_profile_super_admin_role before insert or update on public.profiles
for each row execute function public.guard_profile_super_admin_role();

-- Courses, activities and template rubrics already have SuperAdmin SELECT
-- policies. These SELECT-only additions cover their missing academic detail.
create policy learning_contents_super_admin_select on public.learning_contents
  for select to authenticated using ((select public.is_super_admin()));
create policy content_units_super_admin_select on public.content_units
  for select to authenticated using ((select public.is_super_admin()));
create policy content_lessons_super_admin_select on public.content_lessons
  for select to authenticated using ((select public.is_super_admin()));
create policy content_items_super_admin_select on public.content_items
  for select to authenticated using ((select public.is_super_admin()));
create policy lesson_blocks_super_admin_select on public.lesson_blocks
  for select to authenticated using ((select public.is_super_admin()));
create policy activity_rubrics_super_admin_select on public.activity_rubrics
  for select to authenticated using ((select public.is_super_admin()));
create policy activity_rubric_criteria_super_admin_select on public.activity_rubric_criteria
  for select to authenticated using ((select public.is_super_admin()));
create policy activity_rubric_levels_super_admin_select on public.activity_rubric_levels
  for select to authenticated using ((select public.is_super_admin()));

-- Only media in the existing academic bucket with a verified content owner
-- and a lesson/item belonging to that same content. No other storage access.
create policy content_media_super_admin_select on storage.objects
  for select to authenticated using (
    bucket_id = 'content-media' and (select public.is_super_admin())
    and exists (
      select 1 from public.learning_contents c
      join public.content_units u on u.content_id = c.id
      join public.content_lessons l on l.unit_id = u.id
      where c.owner_id::text = split_part(storage.objects.name, '/', 1)
        and c.id::text = split_part(storage.objects.name, '/', 2)
        and (
          l.id::text = split_part(storage.objects.name, '/', 3)
          or exists (
            select 1 from public.content_items i
            where i.lesson_id = l.id and i.id::text = split_part(storage.objects.name, '/', 3)
          )
        )
    )
  );

commit;
