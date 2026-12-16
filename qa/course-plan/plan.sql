-- Disposable local rehearsal only. Not a production migration.
begin;
create schema plan_lab;
revoke all on schema plan_lab from public, anon, authenticated;
create table plan_lab.materials (
  course_id uuid not null references public.courses(id),
  item_id uuid not null,
  instructional_payload jsonb not null check(jsonb_typeof(instructional_payload)='object'),
  revision text not null check (revision=encode(sha256(convert_to(instructional_payload::text,'UTF8')),'hex')),
  primary key (course_id,item_id,revision)
);
create table plan_lab.versions (
  course_id uuid not null references public.courses(id),
  version integer not null check(version>0),
  published_by uuid not null references auth.users(id),
  published_at timestamptz not null default clock_timestamp(),
  primary key(course_id,version)
);
create table plan_lab.items (
  course_id uuid not null,
  version integer not null,
  item_id uuid not null,
  revision text not null,
  primary key(course_id,version,item_id),
  foreign key(course_id,version) references plan_lab.versions(course_id,version),
  foreign key(course_id,item_id,revision) references plan_lab.materials(course_id,item_id,revision)
);
-- The fixture loader writes this mapping, playing the role of a trusted frozen-snapshot allocator.
create table plan_lab.frozen (
  activity_id uuid not null references public.activities(id),
  snapshot_item_id text not null,
  course_id uuid not null,
  item_id uuid not null,
  revision text not null,
  primary key(activity_id,snapshot_item_id),
  foreign key (course_id,item_id,revision) references plan_lab.materials(course_id,item_id,revision)
);
create function plan_lab.reject_changes()
returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Immutable lab records' using errcode='55000'; end;
$$;
create trigger protect_material before update or delete on plan_lab.materials
for each row execute function plan_lab.reject_changes();
create trigger protect_version before update or delete on plan_lab.versions
for each row execute function plan_lab.reject_changes();
create trigger protect_plan_item before update or delete on plan_lab.items
for each row execute function plan_lab.reject_changes();
create trigger protect_frozen before update or delete on plan_lab.frozen
for each row execute function plan_lab.reject_changes();
revoke all on all tables in schema plan_lab from public,anon,authenticated;

-- Compare-and-append serializes publication and preserves the old version verbatim.
create function public.qa_publish_course_plan(p_course uuid,p_expected integer,p_items jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare
  who uuid := auth.uid();
  previous integer;
begin
  if who is null or not public.is_course_teacher(p_course) then
    raise exception 'Course teacher required' using errcode='42501';
  end if;
  if p_expected is null or p_expected<0 or p_items is null
      or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Invalid publication' using errcode='22023';
  end if;
  if jsonb_array_length(p_items)>1000 then raise exception 'Plan limit' using errcode='22023'; end if;
  -- Only one teacher publication per course at a time (including its first version).
  perform pg_advisory_xact_lock(hashtextextended('qa-course-plan:'||p_course::text,0));
  select coalesce(max(version),0) into previous from plan_lab.versions where course_id=p_course;
  if previous<>p_expected then raise exception 'Publication version changed' using errcode='PT409'; end if;
  insert into plan_lab.versions(course_id,version,published_by) values(p_course,previous+1,who);
  insert into plan_lab.items(course_id,version,item_id,revision)
    select p_course,previous+1,item_id,revision
    from jsonb_to_recordset(p_items) as x(item_id uuid, revision text);
  return previous+1;
end;
$$;

-- Returns only this learner's counts; deliberately no titles, keys or material from the plan.
-- In rehearsal, count only the approved plan's exact revisions. Unmapped legacy assignments
-- do not become part of the plan. Reports about all enabled assignments must detect those separately.
create function public.qa_own_course_plan(p_course uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  who uuid := auth.uid();
  joined_at timestamptz;
  current_version integer;
  whole integer;
  enabled integer;
  done integer;
begin
  select cm.created_at into joined_at from public.course_members cm
      where cm.course_id=p_course and cm.user_id=who and cm.role='student';
  if joined_at is null then raise exception 'Learner membership required' using errcode='42501'; end if;
  select max(version) into current_version from plan_lab.versions where course_id=p_course;
  if current_version is null then return jsonb_build_object('state','unavailable'); end if;
  with assigned as (
    select f.item_id,f.revision,bool_or(coalesce(p.status='completed' and
      p.completed_at >= greatest(joined_at,a.created_at,target.created_at),false)) as done
    from plan_lab.frozen f
    join public.activities a on a.id=f.activity_id and a.course_id=f.course_id
    left join public.activity_item_progress p on p.activity_id=a.id and p.user_id=who
       and p.snapshot_item_id=f.snapshot_item_id
    left join public.activity_assignees target on target.activity_id=a.id and target.user_id=who
    where f.course_id=p_course and (
      target.user_id is not null or not public.activity_has_assignees(a.id)
    )
    group by f.item_id,f.revision
  )
  select count(*),count(*) filter(where f.item_id is not null),count(*) filter(where f.done)
    into whole, enabled,done
  from plan_lab.items pi left join assigned f using (item_id,revision)
  where pi.course_id=p_course and pi.version=current_version;
  return jsonb_build_object('state',case when whole=0 then 'not_applicable' else 'available' end,
    'version',current_version,'planned',whole,'assigned',enabled,'completed',done);
end;
$$;
revoke all on function public.qa_publish_course_plan(uuid,integer,jsonb) from public,anon,authenticated;
revoke all on function public.qa_own_course_plan(uuid) from public,anon,authenticated;
grant execute on function public.qa_publish_course_plan(uuid,integer,jsonb) to authenticated;
grant execute on function public.qa_own_course_plan(uuid) to authenticated;
commit;
