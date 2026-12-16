-- Local QA extension; apply after plan.sql. No production migration.
begin;

create function plan_lab.capture_reading(p_item uuid,p_actor uuid)
returns table(item_id uuid,lesson_id uuid,unit_id uuid,content_id uuid, title text, payload jsonb,revision text)
language plpgsql set search_path='' as $$
declare r record;
begin
  select i.id,i.lesson_id,u.id as unit_id,c.id as content_id,i.title,i.type,i.content,i.config
    into r
  from public.content_items i join public.content_lessons l on l.id=i.lesson_id
    join public.content_units u on u.id=l.unit_id join public.learning_contents c on c.id=u.content_id
  where i.id=p_item and c.owner_id=p_actor
  for share of i,l,u,c;
  if not found then raise exception 'Owned reading required' using errcode='42501'; end if;
  if r.type<>'material' or pg_column_size(r.content)>40000
      or jsonb_typeof(r.content) is distinct from 'object'
      or (r.content-'body') <> '{}'::jsonb
      or jsonb_typeof(r.content->'body') is distinct from 'string'
      or length(btrim(r.content->>'body'))=0
      or concat(r.title,' ',r.content->>'body') ~* '(https?:|data:|blob:|www[.]|//|attachment:|embed:|iframe:)'
      or translate(concat(r.title,' ',r.content->>'body'),'<>{}[]'||chr(92),'')<>concat(r.title,' ',r.content->>'body')
      or jsonb_typeof(r.config) is distinct from 'object'
      or (r.config-'required'-'completion_rule') <> '{}'::jsonb
      or ((r.config ? 'required') and jsonb_typeof(r.config->'required') is distinct from 'boolean')
      or ((r.config ? 'completion_rule') and coalesce(r.config->>'completion_rule','') not in ('none','marked_complete'))
    then raise exception 'Unverified reading format' using errcode='22023'; end if;
  item_id:=r.id; lesson_id:=r.lesson_id; unit_id:=r.unit_id; content_id:=r.content_id; title:=r.title;
  payload:=jsonb_build_object('kind','plain_reading_v1','content',r.content_id,'lesson',r.lesson_id,
    'type','material','title',r.title,'body',r.content->>'body','required',coalesce((r.config->>'required')::boolean,true));
  revision:=encode(sha256(convert_to(payload::text,'UTF8')),'hex');
  return next;
end;
$$;

create function plan_lab.require_course_teacher(p_course uuid,p_actor uuid)
returns void language plpgsql set search_path='' as $$
begin
  perform 1 from public.course_members cm where cm.course_id=p_course and cm.user_id=p_actor and cm.role='teacher' for share;
  if not found then raise exception 'Course teacher required' using errcode='42501'; end if;
end;
$$;

-- Prospective, explicitly approved plan. No callers submit revisions or JSON.
create function public.qa_publish_owned_readings(p_course uuid,p_expected integer,p_items uuid[])
returns integer language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); item uuid; r record; approved jsonb:='[]';
begin
  perform plan_lab.require_course_teacher(p_course,who);
  if p_items is null or cardinality(p_items)>150 or array_position(p_items,null) is not null then
    raise exception 'Invalid reading list' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('qa-course-plan:'||p_course::text,0));
  for item in select unnest(p_items) order by 1 loop
    select * into r from plan_lab.capture_reading(item,who);
    insert into plan_lab.materials(course_id,item_id,instructional_payload,revision)
      values(p_course,r.item_id,r.payload,r.revision) on conflict do nothing;
    approved:=approved||jsonb_build_array(jsonb_build_object('item_id',r.item_id,'revision',r.revision));
  end loop;
  return public.qa_publish_course_plan(p_course,p_expected,approved);
end;
$$;

-- One text item only; selected by ID, frozen from the owning teacher's row.
create function public.qa_assign_owned_reading(p_course uuid,p_expected integer,p_item uuid,p_students uuid[])
returns uuid language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); r record; student uuid; activity uuid; current_version integer; snap jsonb;
begin
  perform plan_lab.require_course_teacher(p_course,who);
  if p_expected is null or p_expected<1 or p_students is null or cardinality(p_students) not between 1 and 150
      or array_position(p_students,null) is not null then
    raise exception 'Invalid audience' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('qa-course-plan:'||p_course::text,0));
  select max(version) into current_version from plan_lab.versions where course_id=p_course;
  if current_version is distinct from p_expected then raise exception 'Publication version changed' using errcode='PT409'; end if;
  for student in select distinct unnest(p_students) order by 1 loop
    perform 1 from public.course_members cm
      where cm.course_id=p_course and cm.user_id=student and cm.role='student' for share;
    if not found then raise exception 'Audience is outside the course' using errcode='42501'; end if;
  end loop;
  select * into r from plan_lab.capture_reading(p_item,who);
  if not exists(select 1 from plan_lab.items pi where pi.course_id=p_course and pi.version=current_version
    and pi.item_id=r.item_id and pi.revision=r.revision) then
    raise exception 'Reading revision not in approved plan' using errcode='PT409';
  end if;
  snap:=jsonb_build_object('schemaVersion',3,'sourceType','lesson','sourceId',r.lesson_id,'contentId',r.content_id,
    'unitId',r.unit_id,'mediaOwnerId',who,'title',r.title,'itemType','lesson','document_json','[]'::jsonb,
    'items',jsonb_build_array(jsonb_build_object('snapshotItemId',r.item_id,'sourceItemId',r.item_id,
       'type','material','title',r.title,'position',0,'content',jsonb_build_object('body',r.payload->>'body'),
       'config',jsonb_build_object('required',r.payload->'required'))));
  insert into public.activities(course_id,title,created_by,origin,activity_kind,content_source_type,content_source_id,content_lesson_id,content_snapshot,max_points)
    values(p_course,r.title,who,'pybot','material','lesson',r.lesson_id,r.lesson_id,snap,null)
    returning id into activity;
  insert into public.activity_assignees(activity_id,user_id) select activity,student_id from (select distinct unnest(p_students) student_id) ids;
  insert into plan_lab.frozen(activity_id,snapshot_item_id,course_id,item_id,revision)
    values(activity,r.item_id::text,p_course,r.item_id,r.revision);
  return activity;
end;
$$;

-- Older fixture RPC accepts arbitrary revision identities; keep it private for this run.
revoke all on function public.qa_publish_course_plan(uuid,integer,jsonb) from authenticated;
revoke all on function public.qa_publish_owned_readings(uuid,integer,uuid[]) from public,anon,authenticated;
revoke all on function public.qa_assign_owned_reading(uuid,integer,uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.qa_publish_owned_readings(uuid,integer,uuid[]) to authenticated;
grant execute on function public.qa_assign_owned_reading(uuid,integer,uuid,uuid[]) to authenticated;
commit;

