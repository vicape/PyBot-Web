-- Isolated database only. Synthetic users, memberships and materials.
begin;
insert into auth.users(id,email) values
 ('e7000000-0000-4000-8000-000000000001','preview-admin@example.invalid'),
 ('e7000000-0000-4000-8000-000000000002','mixed-teacher@example.invalid'),
 ('e7000000-0000-4000-8000-000000000003','learner@example.invalid'),
 ('e7000000-0000-4000-8000-000000000004','unrelated-owner@example.invalid');
update public.profiles set is_super_admin=true where id='e7000000-0000-4000-8000-000000000001';

insert into public.organizations(id,name,slug,created_by) values
 ('e7100000-0000-4000-8000-000000000001','School','school-preview','e7000000-0000-4000-8000-000000000004');
insert into public.organization_member_roles(org_id,user_id,role) values
 ('e7100000-0000-4000-8000-000000000001','e7000000-0000-4000-8000-000000000002','teacher');
insert into public.courses(id,title,created_by,org_id) values
 ('e7200000-0000-4000-8000-000000000001','A personal course','e7000000-0000-4000-8000-000000000002',null),
 ('e7200000-0000-4000-8000-000000000002','An institutional course','e7000000-0000-4000-8000-000000000004','e7100000-0000-4000-8000-000000000001'),
 ('e7200000-0000-4000-8000-000000000003','Another school course','e7000000-0000-4000-8000-000000000004','e7100000-0000-4000-8000-000000000001'),
 ('e7200000-0000-4000-8000-000000000004','Private unrelated course','e7000000-0000-4000-8000-000000000004',null);
insert into public.course_members(course_id,user_id,role,source) values
 ('e7200000-0000-4000-8000-000000000001','e7000000-0000-4000-8000-000000000002','teacher','manual'),
 ('e7200000-0000-4000-8000-000000000002','e7000000-0000-4000-8000-000000000002','student','manual'),
 ('e7200000-0000-4000-8000-000000000002','e7000000-0000-4000-8000-000000000003','student','manual');
insert into public.activities(id,course_id,title,created_by,starter_code) values
 ('e7300000-0000-4000-8000-000000000001','e7200000-0000-4000-8000-000000000002','All course members','e7000000-0000-4000-8000-000000000004','pass'),
 ('e7300000-0000-4000-8000-000000000002','e7200000-0000-4000-8000-000000000002','Only one subject','e7000000-0000-4000-8000-000000000004','pass'),
 ('e7300000-0000-4000-8000-000000000003','e7200000-0000-4000-8000-000000000003','Another school task','e7000000-0000-4000-8000-000000000004','pass');
insert into public.activity_assignees(activity_id,user_id) values
 ('e7300000-0000-4000-8000-000000000002','e7000000-0000-4000-8000-000000000003');

set local role authenticated;
do $$
declare
 self_rollup jsonb;
 self_activities uuid[];
 preview_rollup jsonb;
 preview_activities uuid[];
 cid uuid := 'e7200000-0000-4000-8000-000000000002';
 subject uuid;
begin
 foreach subject in array array['e7000000-0000-4000-8000-000000000002'::uuid,'e7000000-0000-4000-8000-000000000003'::uuid] loop
   perform set_config('request.jwt.claims',jsonb_build_object('sub',subject,'role','authenticated')::text,true);
   select jsonb_agg(to_jsonb(c) order by course_id) into self_rollup from public.list_pybotclass_my_courses(null) c;
   select array_agg(id order by id) into self_activities from public.activities where course_id=cid;
   begin
     perform * from public.admin_preview_user_courses('e7000000-0000-4000-8000-000000000001');
     raise exception 'Ordinary user can preview another account';
   exception when insufficient_privilege then null;
   end;
   begin
     perform * from public._pybotclass_courses_for_subject(subject,null);
     raise exception 'Internal resolver callable directly';
   exception when insufficient_privilege then null;
   end;

   perform set_config('request.jwt.claims','{"sub":"e7000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
   select jsonb_agg(to_jsonb(c) order by course_id) into preview_rollup from public.admin_preview_user_courses(subject) c;
   select array_agg(activity_id order by activity_id) into preview_activities from public.admin_preview_user_course_activities(subject,cid);
   if self_rollup is distinct from preview_rollup then raise exception 'Course cards differ from subject account'; end if;
   if self_activities is distinct from preview_activities then raise exception 'Visible activities differ from subject account'; end if;
   if exists(select 1 from public.admin_preview_user_course_activities(subject,cid) where starter_code is not null) then
     raise exception 'Activity details must be loaded on demand'; end if;

   if subject='e7000000-0000-4000-8000-000000000002' then
     if jsonb_array_length(preview_rollup) <> 3 or cardinality(preview_activities) <> 1 then
       raise exception 'Personal, inferred teacher, or explicit student case failed'; end if;
     if not exists(select 1 from public.admin_preview_user_course_activities(subject,cid,'e7300000-0000-4000-8000-000000000001')
             where starter_code='pass') then raise exception 'Cannot open visible activity'; end if;
     if exists(select 1 from public.admin_preview_user_course_activities(subject,cid,'e7300000-0000-4000-8000-000000000002'))
     then raise exception 'Direct opening bypasses assignment'; end if;
   end if;
 end loop;
 if (select count(*) from public.admin_preview_course_users('learner',null))<>1 then
   raise exception 'Account search mismatch'; end if;
 begin
   perform * from public.admin_preview_user_course_activities('e7000000-0000-4000-8000-000000000003','e7200000-0000-4000-8000-000000000004');
   raise exception 'Unrelated course is incorrectly visible';
 exception when insufficient_privilege then null;
 end;
end;
$$;
rollback;
