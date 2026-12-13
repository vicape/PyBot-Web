-- Run only against an isolated database after applying the project migrations.
begin;

insert into auth.users(id,email) values
 ('e1000000-0000-4000-8000-000000000001','admin@example.invalid'),
 ('e1000000-0000-4000-8000-000000000002','teacher@example.invalid'),
 ('e1000000-0000-4000-8000-000000000003','student@example.invalid'),
 ('e1000000-0000-4000-8000-000000000004','owner@example.invalid');
update public.profiles set is_super_admin = true where id = 'e1000000-0000-4000-8000-000000000001';
update public.profiles set preferred_role = 'teacher' where id = 'e1000000-0000-4000-8000-000000000002';
update public.profiles set preferred_role = 'student' where id = 'e1000000-0000-4000-8000-000000000003';

insert into public.courses(id, title, created_by) values
 ('e2000000-0000-4000-8000-000000000001','Course', 'e1000000-0000-4000-8000-000000000004');
insert into public.activities(id, course_id, title, created_by) values
 ('e2000000-0000-4000-8000-000000000002','e2000000-0000-4000-8000-000000000001','Activity','e1000000-0000-4000-8000-000000000004');
insert into public.learning_contents(id, owner_id, title) values
 ('e3000000-0000-4000-8000-000000000001','e1000000-0000-4000-8000-000000000004','Private content');
insert into public.content_units(id, content_id, title) values
 ('e3000000-0000-4000-8000-000000000002','e3000000-0000-4000-8000-000000000001','Unit');
insert into public.content_lessons(id, unit_id, title) values
 ('e3000000-0000-4000-8000-000000000003','e3000000-0000-4000-8000-000000000002','Lesson');
insert into public.content_items(id, lesson_id, type, title) values
 ('e3000000-0000-4000-8000-000000000004','e3000000-0000-4000-8000-000000000003','material','Reading');
insert into public.lesson_blocks(id, lesson_id, block_type, title) values
 ('e3000000-0000-4000-8000-000000000005','e3000000-0000-4000-8000-000000000003','theory','Block');
insert into public.rubric_templates(id, owner_id, name, scoring_mode) values
 ('e4000000-0000-4000-8000-000000000001','e1000000-0000-4000-8000-000000000004','Template','points');
insert into public.rubric_template_criteria(id, template_id, name) values
 ('e4000000-0000-4000-8000-000000000002','e4000000-0000-4000-8000-000000000001','Criterion');
insert into public.rubric_template_levels(criterion_id, name, points) values
 ('e4000000-0000-4000-8000-000000000002','Level',4);
insert into public.activity_rubrics(id, activity_id) values
 ('e5000000-0000-4000-8000-000000000001','e2000000-0000-4000-8000-000000000002');
insert into public.activity_rubric_criteria(id, rubric_id, name, max_points) values
 ('e5000000-0000-4000-8000-000000000002','e5000000-0000-4000-8000-000000000001','Criterion',4);
insert into public.activity_rubric_levels(criterion_id, name, points) values
 ('e5000000-0000-4000-8000-000000000002','Level',4);
insert into storage.objects(bucket_id,name) values
 ('content-media','e1000000-0000-4000-8000-000000000004/e3000000-0000-4000-8000-000000000001/e3000000-0000-4000-8000-000000000004/pedagogical.pdf'),
 ('content-media','e1000000-0000-4000-8000-000000000004/e3000000-0000-4000-8000-000000000001/e3000000-0000-4000-8000-000000000090/unrelated.pdf');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"e1000000-0000-4000-8000-000000000001","role":"authenticated"}',true);

do $$
begin
 if not exists(select 1 from public.courses where id='e2000000-0000-4000-8000-000000000001' and org_id is null)
    or not exists(select 1 from public.activities where id='e2000000-0000-4000-8000-000000000002')
    or not exists(select 1 from public.learning_contents where id='e3000000-0000-4000-8000-000000000001')
    or not exists(select 1 from public.content_units where id='e3000000-0000-4000-8000-000000000002')
    or not exists(select 1 from public.content_lessons where id='e3000000-0000-4000-8000-000000000003')
    or not exists(select 1 from public.content_items where id='e3000000-0000-4000-8000-000000000004')
    or not exists(select 1 from public.lesson_blocks where id='e3000000-0000-4000-8000-000000000005')
    or not exists(select 1 from public.rubric_templates where id='e4000000-0000-4000-8000-000000000001')
    or not exists(select 1 from public.rubric_template_levels where criterion_id='e4000000-0000-4000-8000-000000000002')
    or not exists(select 1 from public.activity_rubric_levels where criterion_id='e5000000-0000-4000-8000-000000000002')
 then raise exception 'Missing authorized academic detail'; end if;

 if (select count(*) from storage.objects where bucket_id='content-media' and name like 'e1000000-0000-4000-8000-000000000004/%') <> 1
 then raise exception 'Academic storage scope mismatch'; end if;

 update public.content_items set title='Must not change' where id='e3000000-0000-4000-8000-000000000004';
 if found then raise exception 'New write access to foreign content'; end if;
 update public.profiles set is_super_admin = true where id='e1000000-0000-4000-8000-000000000004';
 if not found then raise exception 'Existing authorized role management stopped working'; end if;
 update public.profiles set is_super_admin = false where id='e1000000-0000-4000-8000-000000000004';
end;
$$;

do $$
declare caller uuid;
begin
 for caller in select unnest(array['e1000000-0000-4000-8000-000000000002'::uuid,'e1000000-0000-4000-8000-000000000003'::uuid])
 loop
   perform set_config('request.jwt.claims',jsonb_build_object('sub',caller,'role','authenticated')::text,true);
   if exists(select 1 from public.learning_contents where id='e3000000-0000-4000-8000-000000000001')
      or exists(select 1 from public.content_items where id='e3000000-0000-4000-8000-000000000004')
      or exists(select 1 from public.activity_rubrics where id='e5000000-0000-4000-8000-000000000001')
      or exists(select 1 from storage.objects where name like 'e1000000-0000-4000-8000-000000000004/%')
   then raise exception 'Cross-account data exposed to a non-admin'; end if;
   update public.profiles set display_name='Legitimate edit' where id=caller;
   if not found then raise exception 'A normal profile update was blocked'; end if;
   begin
     update public.profiles set is_super_admin = true where id=caller;
     raise exception 'Role write guard did not reject the unauthorized change';
   exception when insufficient_privilege then null;
   end;
 end loop;
end;
$$;

set local role anon;
select set_config('request.jwt.claims','{"role":"anon"}',true);
do $$
begin
 if exists(select 1 from public.learning_contents where id='e3000000-0000-4000-8000-000000000001')
 then raise exception 'Anonymous access to private content'; end if;
end;
$$;

rollback;
