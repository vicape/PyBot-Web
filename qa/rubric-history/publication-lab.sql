-- Disposable database only. Do not put in the hosted migration queue.
do $$
begin
  if current_setting('pyclass_lab.enable_rubric_publication',true) is distinct from 'yes'
    or current_database() not like 'rehearsal_%' then
    raise exception 'Rubric publication rehearsal requires a disposable database';
  end if;
end $$;

create schema pyclass_rubric_publication_lab;
revoke all on schema pyclass_rubric_publication_lab from public, anon;
grant usage on schema pyclass_rubric_publication_lab to authenticated;

create table pyclass_rubric_publication_lab.publication (
  event_id bigint generated always as identity primary key,
  submission_id uuid not null references public.activity_submissions(id) on delete cascade,
  submission_version integer not null check(submission_version>0),
  published_at timestamptz not null,
  definition_signature text not null,
  definition jsonb not null,
  results jsonb not null
);
create index on pyclass_rubric_publication_lab.publication(submission_id, event_id desc);
alter table pyclass_rubric_publication_lab.publication enable row level security;
revoke all on pyclass_rubric_publication_lab.publication from public, anon, authenticated;

-- The lab wraps the existing publish function in one transaction. Nothing
-- rewires grade_activity_submission or alters tables on the existing path.
create function pyclass_rubric_publication_lab.publish_with_snapshot(
  p_submission_id uuid, p_grade numeric, p_feedback text, p_scores jsonb
) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  attempt record;
  rubric record;
  criteria jsonb;
  frozen jsonb;
  selected_scores jsonb;
  outcome jsonb;
  signature text;
  score_count integer;
  criterion_count integer;
  event bigint;
  release_time timestamptz;
begin
  if uid is null or p_submission_id is null then
    return jsonb_build_object('ok',false,'error','forbidden');
  end if;
  select s.activity_id,s.version,a.course_id into attempt
  from public.activity_submissions s join public.activities a on a.id=s.activity_id
  where s.id=p_submission_id;
  if not found or not coalesce(public.is_course_teacher(attempt.course_id),false) then
    return jsonb_build_object('ok',false,'error','forbidden');
  end if;

  -- Serializes competing publications of this submission. The grading call
  -- rechecks permissions and the official transition; this lock changes no status.
  perform 1 from public.activity_submissions where id=p_submission_id for update;
  perform 1 from public.activities where id=attempt.activity_id for share;
  select r.id,r.scoring_mode,r.schema_generation,r.frozen_at into rubric
  from public.activity_rubrics r where r.activity_id=attempt.activity_id for share;
  if not found or rubric.schema_generation is distinct from 2 then
    return jsonb_build_object('ok',false,'error','not_supported');
  end if;
  perform 1 from public.activity_rubric_criteria c where c.rubric_id=rubric.id order by c.id for share;
  perform 1 from public.activity_rubric_levels l
    join public.activity_rubric_criteria c on c.id=l.criterion_id
    where c.rubric_id=rubric.id order by l.id for share of l;
  select coalesce(jsonb_agg(jsonb_build_object(
      'criterionId',c.id,'name',c.name,'description',c.description,'maxPoints',c.max_points,
      'levels',coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'name',l.name,
         'descriptor',l.descriptor,'points',l.points) order by l.sort_order,l.id)
         from public.activity_rubric_levels l where l.criterion_id=c.id),'[]'::jsonb)
    ) order by c.sort_order,c.id),'[]'::jsonb), count(*)
  into criteria,criterion_count
  from public.activity_rubric_criteria c where c.rubric_id=rubric.id;
  if criterion_count=0 then return jsonb_build_object('ok',false,'error','not_supported'); end if;
  frozen:=jsonb_build_object('mode',rubric.scoring_mode,'schemaGeneration',rubric.schema_generation,
    'frozenAt',rubric.frozen_at,'criteria',criteria);
  signature:=encode(sha256(convert_to(frozen::text,'UTF8')),'hex');

  begin
    outcome:=public.grade_activity_submission(p_submission_id,p_grade,p_feedback,p_scores);
    if outcome->>'ok' is distinct from 'true' then
      -- A failed official grade must never leave an archival event.
      raise sqlstate 'PZR01' using message='grade_not_published';
    end if;
    select s.graded_at into release_time from public.activity_submissions s
    where s.id=p_submission_id and s.status='graded';
    select coalesce(jsonb_agg(jsonb_build_object(
        'criterionId',s.criterion_id,'levelName',s.level_name,'levelDescriptor',s.level_descriptor,
        'points',s.points,'comment',s.comment
      ) order by c.sort_order,c.id),'[]'::jsonb), count(*)
    into selected_scores,score_count
    from public.activity_submission_rubric_scores s
    join public.activity_rubric_criteria c on c.id=s.criterion_id
    where s.submission_id=p_submission_id and c.rubric_id=rubric.id;
    if release_time is null or score_count<>criterion_count then
      raise sqlstate 'PZR02' using message='incomplete_snapshot';
    end if;
    insert into pyclass_rubric_publication_lab.publication(submission_id,submission_version,published_at,definition_signature,definition,results)
    values(p_submission_id,attempt.version,release_time,signature,frozen,selected_scores) returning event_id into event;
  exception
    when sqlstate 'PZR01' then return jsonb_build_object('ok',false,'error',coalesce(outcome->>'error','grade_not_published'));
    when sqlstate 'PZR02' then return jsonb_build_object('ok',false,'error','incomplete_snapshot');
  end;
  return jsonb_build_object('ok',true,'eventId',event,'grade',outcome->'grade','version',attempt.version);
end;
$$;
revoke all on function pyclass_rubric_publication_lab.publish_with_snapshot(uuid,numeric,text,jsonb) from public, anon;
grant execute on function pyclass_rubric_publication_lab.publish_with_snapshot(uuid,numeric,text,jsonb) to authenticated;

create function pyclass_rubric_publication_lab.read_publications(p_submission_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  attempt record;
  events jsonb;
begin
  if uid is null then return jsonb_build_object('ok',false,'error','unavailable'); end if;
  select s.user_id,s.activity_id,a.course_id into attempt
  from public.activity_submissions s join public.activities a on a.id=s.activity_id
  where s.id=p_submission_id;
  if not found or not (
    coalesce(public.is_course_teacher(attempt.course_id),false) or
    (attempt.user_id=uid and coalesce(public.activity_visible_to_me(attempt.activity_id),false))
  ) then
    return jsonb_build_object('ok',false,'error','unavailable');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('eventId',p.event_id,'version',p.submission_version,
    'publishedAt',p.published_at,'signature',p.definition_signature,'definition',p.definition,'results',p.results)
    order by p.event_id desc),'[]'::jsonb) into events
  from (select * from pyclass_rubric_publication_lab.publication p
        where p.submission_id=p_submission_id order by p.event_id desc limit 20) p;
  return jsonb_build_object('ok',true,'events',events);
end;
$$;
revoke all on function pyclass_rubric_publication_lab.read_publications(uuid) from public, anon;
grant execute on function pyclass_rubric_publication_lab.read_publications(uuid) to authenticated;
