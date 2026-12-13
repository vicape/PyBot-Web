begin;

-- Do not replace a live definition with a different rule than the reviewed source.
do $$
begin
  if (select md5(btrim(regexp_replace(prosrc, '[[:space:]]+', ' ', 'g')))
      from pg_proc where oid = to_regprocedure('public.list_pybotclass_my_courses(uuid)'))
     is distinct from '06a770a349c2b9ce50b346756d2f801f' then
    raise exception 'Existing Mis cursos implementation differs from the reviewed baseline';
  end if;
end;
$$;

-- Internal shared implementation. No browser role may pass a user id to it.
create function public._pybotclass_courses_for_subject(p_subject uuid, p_org_id uuid)
returns table (
  course_id uuid,
  course_title text,
  org_id uuid,
  org_name text,
  classroom_course_id text,
  my_course_role text,
  student_count bigint,
  activity_count bigint,
  submission_count bigint,
  pending_grade_count bigint
)
language plpgsql
security definer
stable
set search_path = ''
as $$
declare
  v_uid uuid := p_subject;
begin
  if v_uid is null then
    return;
  end if;

  return query
  with visible as (
    select c.id as course_id, coalesce(om.role, 'teacher') as my_course_role
    from public.courses c
    join public.organization_members om on om.org_id = c.org_id
    where c.org_id is not null
      and om.user_id = v_uid
      and om.role in ('owner', 'teacher')
      and (p_org_id is null or c.org_id = p_org_id)
    union
    select c.id as course_id, 'teacher'::text as my_course_role
    from public.courses c
    join public.organization_member_roles omr on omr.org_id = c.org_id
    where c.org_id is not null
      and omr.user_id = v_uid
      and omr.role in ('owner', 'teacher')
      and (p_org_id is null or c.org_id = p_org_id)
    union
    select cm.course_id, cm.role
    from public.course_members cm
    join public.courses c on c.id = cm.course_id
    where cm.user_id = v_uid
      and (p_org_id is null or c.org_id = p_org_id)
  ),
  distinct_visible as (
    select distinct on (v.course_id)
      v.course_id,
      v.my_course_role
    from visible v
    order by v.course_id,
      case v.my_course_role
        when 'student' then 1
        when 'owner' then 2
        when 'teacher' then 3
        else 4
      end
  ),
  latest_subs as (
    select distinct on (s.activity_id, s.user_id)
      s.activity_id,
      s.user_id,
      s.status
    from public.activity_submissions s
    order by s.activity_id, s.user_id, s.version desc
  )
  select
    dv.course_id,
    c.title,
    c.org_id,
    coalesce(o.name, ''),
    c.classroom_course_id,
    dv.my_course_role,
    (
      select count(*)::bigint
      from public.course_members cm
      where cm.course_id = dv.course_id and cm.role = 'student'
    ),
    (
      select count(*)::bigint
      from public.activities a
      where a.course_id = dv.course_id
    ),
    (
      select count(*)::bigint
      from latest_subs ls
      join public.activities a on a.id = ls.activity_id
      where a.course_id = dv.course_id
        and ls.status in ('submitted', 'graded', 'returned')
    ),
    (
      select count(*)::bigint
      from latest_subs ls
      join public.activities a on a.id = ls.activity_id
      where a.course_id = dv.course_id
        and ls.status = 'submitted'
    )
  from distinct_visible dv
  join public.courses c on c.id = dv.course_id
  left join public.organizations o on o.id = c.org_id
  order by c.title, dv.course_id;
end;
$$;


revoke all on function public._pybotclass_courses_for_subject(uuid,uuid) from public, anon, authenticated, service_role;

create or replace function public.list_pybotclass_my_courses(p_org_id uuid default null)
returns table (
  course_id uuid,
  course_title text,
  org_id uuid,
  org_name text,
  classroom_course_id text,
  my_course_role text,
  student_count bigint,
  activity_count bigint,
  submission_count bigint,
  pending_grade_count bigint
)
language sql stable security definer set search_path = ''
as $$
  select * from public._pybotclass_courses_for_subject(auth.uid(), p_org_id);
$$;
grant execute on function public.list_pybotclass_my_courses(uuid) to authenticated;

create function public.admin_preview_user_courses(p_subject uuid)
returns table (
  course_id uuid,
  course_title text,
  org_id uuid,
  org_name text,
  classroom_course_id text,
  my_course_role text,
  student_count bigint,
  activity_count bigint,
  submission_count bigint,
  pending_grade_count bigint
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not coalesce(public.is_super_admin(), false) then
    raise exception using errcode='42501', message='Vista reservada a SuperAdmin';
  end if;
  return query select * from public._pybotclass_courses_for_subject(p_subject, null);
end;
$$;
revoke all on function public.admin_preview_user_courses(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_preview_user_courses(uuid) to authenticated;

create function public.admin_preview_course_users(p_query text default '', p_after uuid default null)
returns table (id uuid, display_name text, email text)
language plpgsql stable security definer set search_path = ''
as $$
declare search text := lower(left(btrim(coalesce(p_query, '')), 120));
begin
  if auth.uid() is null or not coalesce(public.is_super_admin(), false) then
    raise exception using errcode='42501', message='Vista reservada a SuperAdmin';
  end if;
  return query select p.id, p.display_name, p.email
  from public.profiles p
  where (p_after is null or p.id > p_after)
    and (search = '' or position(search in lower(coalesce(p.display_name,''))) > 0
                     or position(search in lower(coalesce(p.email,''))) > 0)
  order by p.id limit 31;
end;
$$;
revoke all on function public.admin_preview_course_users(text,uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_preview_course_users(text,uuid) to authenticated;

-- Reproduce the subject's activity assignment rule without changing session
-- identity or returning anyone's work, grades, feedback or tokens.
create function public.admin_preview_user_course_activities(p_subject uuid,p_course uuid,p_activity uuid default null)
returns table (activity_id uuid, title text, description text, due_at timestamptz,
 activity_kind text, content_snapshot jsonb, content_lesson_id uuid, starter_code text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_course_role text;
  v_staff boolean;
begin
  if auth.uid() is null or not coalesce(public.is_super_admin(), false) then
    raise exception using errcode='42501', message='Vista reservada a SuperAdmin';
  end if;
  select c.org_id into v_org from public.courses c where c.id = p_course;
  if not found or p_subject is null then
    raise exception using errcode='P0002', message='Curso o usuario no encontrado';
  end if;
  select cm.role into v_course_role from public.course_members cm
    where cm.course_id = p_course and cm.user_id = p_subject;
  v_staff := v_org is not null and (
    exists (select 1 from public.organization_members om
      where om.org_id=v_org and om.user_id=p_subject and om.role in ('teacher','owner'))
    or exists (select 1 from public.organization_member_roles omr
      where omr.org_id=v_org and omr.user_id=p_subject and omr.role in ('teacher','owner'))
  );
  if v_course_role is null and not v_staff then
    raise exception using errcode='42501', message='El curso no figura en Mis cursos de esta cuenta';
  end if;
  return query select a.id, a.title, a.description, a.due_at, a.activity_kind,
    case when p_activity is not null then a.content_snapshot end,
    case when p_activity is not null then a.content_lesson_id end,
    case when p_activity is not null then a.starter_code end
  from public.activities a
  where a.course_id=p_course and (p_activity is null or a.id=p_activity) and (
    exists (select 1 from public.profiles p where p.id=p_subject and p.is_super_admin)
    or v_course_role='teacher'
    or (v_staff and v_course_role is distinct from 'student')
    or (v_course_role is not null and (
      not public.activity_has_assignees(a.id)
      or public.is_activity_assignee(a.id,p_subject)
    ))
  )
  order by a.created_at desc, a.id;
end;
$$;
revoke all on function public.admin_preview_user_course_activities(uuid,uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_preview_user_course_activities(uuid,uuid,uuid) to authenticated;
commit;
