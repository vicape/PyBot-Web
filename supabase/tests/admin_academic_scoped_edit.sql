-- Run only on an isolated database. Every row in this test is synthetic.
begin;
insert into auth.users(id,email) values
 ('e6000000-0000-4000-8000-000000000001','editor@example.invalid'),
 ('e6000000-0000-4000-8000-000000000002','teacher@example.invalid'),
 ('e6000000-0000-4000-8000-000000000003','student@example.invalid');
update public.profiles set is_super_admin=true where id='e6000000-0000-4000-8000-000000000001';
update public.profiles set preferred_role='teacher' where id='e6000000-0000-4000-8000-000000000002';
update public.profiles set preferred_role='student' where id='e6000000-0000-4000-8000-000000000003';

insert into public.learning_contents(id,owner_id,title) values
 ('e6100000-0000-4000-8000-000000000001','e6000000-0000-4000-8000-000000000002','Original');
insert into public.content_units(id,content_id,title) values
 ('e6100000-0000-4000-8000-000000000002','e6100000-0000-4000-8000-000000000001','Unit');
insert into public.content_lessons(id,unit_id,title,document_json,document_version) values
 ('e6100000-0000-4000-8000-000000000003','e6100000-0000-4000-8000-000000000002','Lesson','[]',3);
insert into public.content_items(id,lesson_id,type,title,content,config) values
 ('e6100000-0000-4000-8000-000000000004','e6100000-0000-4000-8000-000000000003','material','Item','{"body":"old","other":"keep"}','{"required":true}');
insert into public.rubric_templates(id,owner_id,name,scoring_mode) values
 ('e6100000-0000-4000-8000-000000000005','e6000000-0000-4000-8000-000000000002','Rubric','points');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"e6000000-0000-4000-8000-000000000001","role":"authenticated"}',true);

do $$
declare v jsonb;
begin
 v:=public.admin_edit_academic_record('content','e6100000-0000-4000-8000-000000000001',
   '{"title":"Original","description":null}','{"title":"Edited"}');
 if v->>'title' <> 'Edited' then raise exception 'Authorized edit did not persist'; end if;
 if not exists (select 1 from public.learning_contents where id='e6100000-0000-4000-8000-000000000001' and owner_id='e6000000-0000-4000-8000-000000000002' and visibility='private' and status='draft') then
   raise exception 'Ownership or visibility changed'; end if;

 perform public.admin_edit_academic_record('lesson','e6100000-0000-4000-8000-000000000003',
   '{"title":"Lesson","description":null,"document":[]}',
   '{"document":[{"type":"paragraph","content":"New"}]}');
 if not exists (select 1 from public.content_lessons where id='e6100000-0000-4000-8000-000000000003' and document_version=4) then
    raise exception 'Version did not advance'; end if;

 perform public.admin_edit_academic_record('item','e6100000-0000-4000-8000-000000000004',
   '{"title":"Item","body":"old","document":null}','{"body":"updated"}');
 if not exists (select 1 from public.content_items where id='e6100000-0000-4000-8000-000000000004' and content->>'other'='keep' and config->>'required'='true') then
    raise exception 'Editing one field discarded other metadata'; end if;

 perform public.admin_edit_academic_record('rubric','e6100000-0000-4000-8000-000000000005',
   '{"title":"Rubric","description":null}','{"description":"Updated description"}');

 begin
   perform public.admin_edit_academic_record('content','e6100000-0000-4000-8000-000000000001',
     '{"title":"Original","description":null}','{"title":"Stale edit"}');
   raise exception 'Stale edit was accepted';
 exception when serialization_failure then null;
 end;

 begin
   perform public.admin_edit_academic_record('content','e6100000-0000-4000-8000-000000000001',
     '{"title":"Edited","description":null}','{"visibility":"community"}');
   raise exception 'Visibility change was accepted';
 exception when invalid_parameter_value then null;
 end;
end;
$$;

do $$
declare caller uuid;
begin
 for caller in select unnest(array['e6000000-0000-4000-8000-000000000002'::uuid,'e6000000-0000-4000-8000-000000000003'::uuid])
 loop
   perform set_config('request.jwt.claims',jsonb_build_object('sub',caller,'role','authenticated')::text,true);
   begin
     perform public.admin_edit_academic_record('content','e6100000-0000-4000-8000-000000000001',
       '{"title":"Edited","description":null}','{"title":"Not allowed through administrative function"}');
     raise exception 'Non-admin was allowed to use administrative editing';
   exception when insufficient_privilege then null;
   end;
 end loop;

 perform set_config('request.jwt.claims','{"sub":"e6000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
 update public.learning_contents set title='Owner edit' where id='e6100000-0000-4000-8000-000000000001';
 if not found then raise exception 'Owner lost usual edits'; end if;
end;
$$;

reset role;
do $$
begin
  if (select count(*) from public.admin_academic_edit_audit) <> 4
     or exists(select 1 from public.admin_academic_edit_audit where actor_id<>'e6000000-0000-4000-8000-000000000001')
  then raise exception 'Auditing mismatch'; end if;
  if has_function_privilege('anon','public.admin_edit_academic_record(text,uuid,jsonb,jsonb)','EXECUTE')
     or has_table_privilege('authenticated','public.admin_academic_edit_audit','UPDATE')
  then raise exception 'Excessive database grants'; end if;
end;
$$;
rollback;
