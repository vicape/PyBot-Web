-- Local QA only, after the course-plan and atomic-reading pilots.
begin;
create function public.qa_teacher_program(p_course uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v integer;
begin
 if auth.uid() is null or not exists(select 1 from public.course_members
   where course_id=p_course and user_id=auth.uid() and role='teacher') then
   raise exception 'Course teacher required' using errcode='42501';
 end if;
 select coalesce(max(version),0) into v from plan_lab.versions where course_id=p_course;
 return jsonb_build_object('version',v,'established',coalesce(
   (select jsonb_agg(item_id order by item_id) from plan_lab.items where course_id=p_course and version=v),'[]'::jsonb));
end;
$$;
revoke all on function public.qa_teacher_program(uuid) from public,anon,authenticated;
grant execute on function public.qa_teacher_program(uuid) to authenticated;
commit;
