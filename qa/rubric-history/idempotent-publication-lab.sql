-- Disposable rubric publication lab only; never ship to a hosted DB.
begin;
create table pyclass_rubric_publication_lab.receipts (
  course_id uuid not null references public.courses(id) on delete cascade,
  teacher_id uuid not null references auth.users(id) on delete cascade,
  submission_id uuid not null references public.activity_submissions(id) on delete cascade,
  request_id uuid not null,
  input_signature text not null,
  event_id bigint not null references pyclass_rubric_publication_lab.publication(event_id) on delete cascade,
  grade numeric,
  version integer not null,
  stored_at timestamptz not null default clock_timestamp(),
  primary key (course_id,teacher_id,submission_id,request_id)
);
alter table pyclass_rubric_publication_lab.receipts enable row level security;
revoke all on pyclass_rubric_publication_lab.receipts from public,anon,authenticated;

create function pyclass_rubric_publication_lab.publish_snapshot_once(
  p_submission_id uuid,p_grade numeric,p_feedback text,p_scores jsonb,p_request_id uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who uuid:=auth.uid();
  course uuid;
  attempt_version integer;
  sig text;
  prev pyclass_rubric_publication_lab.receipts%rowtype;
  result jsonb;
begin
  select a.course_id,s.version into course,attempt_version
  from public.activity_submissions s join public.activities a on a.id=s.activity_id
  where s.id=p_submission_id
  for share of a;
  if not found or who is null or not coalesce(public.is_course_teacher(course),false)
     then return jsonb_build_object('ok',false,'error','forbidden'); end if;
  if p_request_id is null or octet_length(coalesce(p_feedback,''))>32768
     or octet_length(coalesce(p_scores::text,''))>65536 then
    return jsonb_build_object('ok',false,'error','invalid_request'); end if;
  sig:=encode(sha256(convert_to(jsonb_build_array(attempt_version,trim_scale(p_grade),p_feedback,p_scores)::text,'UTF8')),'hex');
  perform pg_advisory_xact_lock(hashtextextended(
    'qa-rubric-once:'||course::text||':'||who::text||':'||p_submission_id::text||':'||p_request_id::text,0));
  if not coalesce(public.is_course_teacher(course),false)
    then return jsonb_build_object('ok',false,'error','forbidden'); end if;
  select * into prev from pyclass_rubric_publication_lab.receipts r
  where r.course_id=course and r.teacher_id=who and r.submission_id=p_submission_id and r.request_id=p_request_id;
  if found then
    if prev.input_signature<>sig then return jsonb_build_object('ok',false,'error','request_conflict'); end if;
    return jsonb_build_object('ok',true,'eventId',prev.event_id,'grade',prev.grade,'version',prev.version);
  end if;
  result:=pyclass_rubric_publication_lab.publish_with_snapshot(p_submission_id,p_grade,p_feedback,p_scores);
  if result->>'ok' is distinct from 'true' then return result; end if;
  insert into pyclass_rubric_publication_lab.receipts(course_id,teacher_id,submission_id,request_id,input_signature,event_id,grade,version)
    values(course,who,p_submission_id,p_request_id,sig,(result->>'eventId')::bigint,(result->>'grade')::numeric,(result->>'version')::integer);
  return result;
end;
$$;
revoke all on function pyclass_rubric_publication_lab.publish_with_snapshot(uuid,numeric,text,jsonb) from authenticated;
revoke all on function pyclass_rubric_publication_lab.publish_snapshot_once(uuid,numeric,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function pyclass_rubric_publication_lab.publish_snapshot_once(uuid,numeric,text,jsonb,uuid) to authenticated;
commit;

