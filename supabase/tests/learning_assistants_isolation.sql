-- Run only in isolated staging. Synthetic users/course are transaction-bound; no email or login.
begin;
set local statement_timeout = '10s';
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
values
 ('56000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'qa-learning-teacher@example.invalid', now(), '{}', '{}'),
 ('56000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'qa-learning-a@example.invalid', now(), '{}', '{}'),
 ('56000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'qa-learning-b@example.invalid', now(), '{}', '{}');
insert into public.courses(id,title,created_by) values
 ('56000000-0000-4000-8000-000000000011','QA · Curso ficticio A','56000000-0000-4000-8000-000000000001'),
 ('56000000-0000-4000-8000-000000000012','QA · Curso ficticio B','56000000-0000-4000-8000-000000000003');
insert into public.course_members(course_id,user_id,role,source) values
 ('56000000-0000-4000-8000-000000000011','56000000-0000-4000-8000-000000000001','teacher','manual'),
 ('56000000-0000-4000-8000-000000000011','56000000-0000-4000-8000-000000000002','student','manual'),
 ('56000000-0000-4000-8000-000000000011','56000000-0000-4000-8000-000000000003','student','manual'),
 ('56000000-0000-4000-8000-000000000012','56000000-0000-4000-8000-000000000003','teacher','manual')
 on conflict (course_id,user_id) do nothing;
insert into public.activities(id,course_id,title,origin,created_by,activity_kind,content_source_type,content_snapshot) values
 ('56000000-0000-4000-8000-000000000021','56000000-0000-4000-8000-000000000011','QA · Material de todo el curso','pybot',
  '56000000-0000-4000-8000-000000000001','material','lesson','{"sourceType":"lesson","items":[{"id":"qa-reading","type":"material"}]}'),
 ('56000000-0000-4000-8000-000000000022','56000000-0000-4000-8000-000000000011','QA · Material solo para A','pybot',
  '56000000-0000-4000-8000-000000000001','material','lesson','{"sourceType":"lesson","items":[{"id":"qa-exercise","type":"exercise"}]}'),
 ('56000000-0000-4000-8000-000000000023','56000000-0000-4000-8000-000000000012','QA · Material de B','pybot',
  '56000000-0000-4000-8000-000000000003','material','lesson','{"sourceType":"lesson","items":[{"id":"qa-course-b-reading","type":"material"}]}');
insert into public.activity_assignees(activity_id,user_id) values
 ('56000000-0000-4000-8000-000000000022','56000000-0000-4000-8000-000000000002');
insert into public.activity_item_progress(activity_id,user_id,snapshot_item_id,item_type,status) values
 ('56000000-0000-4000-8000-000000000021','56000000-0000-4000-8000-000000000002','qa-reading','material','completed'),
 ('56000000-0000-4000-8000-000000000021','56000000-0000-4000-8000-000000000003','qa-reading','material','in_progress');

set local role authenticated;
do $verify$
declare
 teacher constant uuid := '56000000-0000-4000-8000-000000000001';
 learner_a constant uuid := '56000000-0000-4000-8000-000000000002';
 learner_b constant uuid := '56000000-0000-4000-8000-000000000003';
 course_a constant uuid := '56000000-0000-4000-8000-000000000011';
 course_b constant uuid := '56000000-0000-4000-8000-000000000012';
 shared_activity constant uuid := '56000000-0000-4000-8000-000000000021';
 personal_activity constant uuid := '56000000-0000-4000-8000-000000000022';
 foreign_activity constant uuid := '56000000-0000-4000-8000-000000000023';
 payload jsonb;
begin
 perform set_config('request.jwt.claim.sub',teacher::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',teacher,'role','authenticated')::text,true);
 payload := public.get_course_learning_status_overview(course_a);
 if jsonb_array_length(payload->'students') is distinct from 2 or
    jsonb_array_length(payload->'progress') is distinct from 2 then
   raise exception 'Teacher overview did not return expected fixture counts'; end if;
 if (public.get_course_learning_status_overview(course_b)->>'error') is distinct from 'forbidden'
   then raise exception 'Teacher can read an unrelated course'; end if;

 perform set_config('request.jwt.claim.sub',learner_a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',learner_a,'role','authenticated')::text,true);
 payload := public.get_activity_item_progress(shared_activity, null);
 if (payload#>>'{rows,0,status}') is distinct from 'completed' or jsonb_array_length(payload->'rows') is distinct from 1
   then raise exception 'A does not see its own progress only'; end if;
 if (public.get_activity_item_progress(shared_activity,learner_b)->>'error') is distinct from 'forbidden'
   then raise exception 'A can read B through progress RPC'; end if;
 if (public.get_course_learning_status_overview(course_a)->>'error') is distinct from 'forbidden'
   then raise exception 'A can use teaching overview'; end if;
 if not public.activity_visible_to_me(personal_activity) or public.activity_visible_to_me(foreign_activity)
   then raise exception 'A has incorrect assignment visibility'; end if;

 perform set_config('request.jwt.claim.sub',learner_b::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',learner_b,'role','authenticated')::text,true);
 payload := public.get_activity_item_progress(shared_activity,null);
 if (payload#>>'{rows,0,status}') is distinct from 'in_progress' or jsonb_array_length(payload->'rows') is distinct from 1
   then raise exception 'B does not see its own progress only'; end if;
 if exists (select 1 from public.activity_item_progress where activity_id=shared_activity and user_id=learner_a)
   then raise exception 'B can read A directly'; end if;
 if public.activity_visible_to_me(personal_activity)
   then raise exception 'B can see material assigned only to A'; end if;
 if (public.get_activity_item_progress(personal_activity,null)->>'error') is distinct from 'forbidden'
   then raise exception 'B can ask for progress on unassigned material'; end if;
 if jsonb_array_length(public.get_course_learning_status_overview(course_b)->'students') is distinct from 0
   then raise exception 'B cannot act as teacher in its own other course'; end if;
end
$verify$;
rollback;
select 'learning_assistants_isolation: passed; synthetic data rolled back' as result;
