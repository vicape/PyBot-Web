-- Rehearsal only; applies after course-plan and atomic-reading lab files.
begin;
create table plan_lab.release_control (
  name text primary key,
  writers_enabled boolean not null
);
insert into plan_lab.release_control values ('course_readings',true);

create table plan_lab.operations (
  course_id uuid not null,
  actor uuid not null,
  operation text not null check (operation in ('publish','assign')),
  request_id uuid not null,
  input_hash text not null,
  response jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key(course_id,actor,operation,request_id)
);
revoke all on plan_lab.release_control,plan_lab.operations from public,anon,authenticated;

-- Apply only to attested rows; ordinary assignment dates and display title are not bound.
create function plan_lab.protect_attested_activity()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if row(old.id,old.course_id,old.content_source_type,old.content_source_id,old.content_lesson_id,
        old.content_snapshot,old.activity_kind,old.created_by,old.origin)
 is distinct from
    row(new.id,new.course_id,new.content_source_type,new.content_source_id,new.content_lesson_id,
        new.content_snapshot,new.activity_kind,new.created_by,new.origin)
  and exists(select 1 from plan_lab.frozen where activity_id=old.id) then
   raise exception 'A verified reading snapshot cannot be changed' using errcode='PT409';
 end if;
 return new;
end;
$$;
revoke all on function plan_lab.protect_attested_activity() from public,anon,authenticated;
create trigger qa_protect_attested_activity before update of id,course_id,content_source_type,content_source_id,content_lesson_id,
  content_snapshot,activity_kind,created_by,origin
 on public.activities for each row execute function plan_lab.protect_attested_activity();

create function plan_lab.run_once(p_kind text,p_course uuid,p_key uuid,p_version int,p_item uuid,p_ids uuid[])
returns jsonb language plpgsql set search_path='' as $$
declare
 who uuid:=auth.uid(); canonical_ids uuid[]; sig text; old plan_lab.operations%rowtype;
 result jsonb; enabled boolean;
begin
 perform plan_lab.require_course_teacher(p_course,who);
 if p_key is null or p_version is null or p_ids is null or cardinality(p_ids)>150
     or array_position(p_ids,null) is not null or p_kind not in ('publish','assign') then
  raise exception 'Invalid request' using errcode='22023';
 end if;
 select writers_enabled into enabled from plan_lab.release_control where name='course_readings' for share;
 if enabled is distinct from true then raise exception 'Reading writer paused' using errcode='PT503'; end if;
 -- Student IDs are a set. Plan selection retains duplicates so invalid inputs still
 -- fail validation (the program projector publishes sorted item IDs, not this request order).
 if p_kind='assign' then
   select coalesce(array_agg(i order by i),'{}') into canonical_ids from (select distinct unnest(p_ids) i) unique_ids;
 else
   select coalesce(array_agg(i order by i),'{}') into canonical_ids from unnest(p_ids) i;
 end if;
 sig:=encode(sha256(convert_to(jsonb_build_array(p_version,p_item,to_jsonb(canonical_ids))::text,'UTF8')),'hex');
 perform pg_advisory_xact_lock(hashtextextended(
   'qa-request:'||p_kind||':'||p_course::text||':'||who::text||':'||p_key::text,0));
 select * into old from plan_lab.operations x
   where x.course_id=p_course and x.actor=who and x.operation=p_kind and x.request_id=p_key;
 if found then
  if old.input_hash<>sig then raise exception 'Request key already used with different inputs' using errcode='PT409'; end if;
  return old.response;
 end if;
 if p_kind='publish' then
  result:=to_jsonb(public.qa_publish_owned_readings(p_course,p_version,canonical_ids));
 else
  result:=to_jsonb(public.qa_assign_owned_reading(p_course,p_version,p_item,canonical_ids));
 end if;
 insert into plan_lab.operations(course_id,actor,operation,request_id,input_hash,response)
    values(p_course,who,p_kind,p_key,sig,result);
 return result;
end;
$$;

create function public.qa_publish_owned_readings_once(p_course uuid,p_expected integer,p_items uuid[],p_request uuid)
returns integer language sql security definer set search_path='' as $$
 select (plan_lab.run_once('publish',p_course,p_request,p_expected,null,p_items)#>>'{}')::integer;
$$;
create function public.qa_assign_owned_reading_once(p_course uuid,p_expected integer,p_item uuid,p_students uuid[],p_request uuid)
returns uuid language sql security definer set search_path='' as $$
 select (plan_lab.run_once('assign',p_course,p_request,p_expected,p_item,p_students)#>>'{}')::uuid;
$$;
revoke all on function public.qa_publish_owned_readings(uuid,integer,uuid[]) from authenticated;
revoke all on function public.qa_assign_owned_reading(uuid,integer,uuid,uuid[]) from authenticated;
revoke all on function public.qa_publish_owned_readings_once(uuid,integer,uuid[],uuid) from public,anon,authenticated;
revoke all on function public.qa_assign_owned_reading_once(uuid,integer,uuid,uuid[],uuid) from public,anon,authenticated;
grant execute on function public.qa_publish_owned_readings_once(uuid,integer,uuid[],uuid) to authenticated;
grant execute on function public.qa_assign_owned_reading_once(uuid,integer,uuid,uuid[],uuid) to authenticated;
commit;
