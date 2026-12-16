-- Only a local, disposable proof. Never add this file to hosted migrations.
begin;
do $$ begin
 if current_database() not like 'rehearsal_%' then raise exception 'Disposable database required'; end if;
end $$;
create schema guide_lab;
revoke all on schema guide_lab from public,anon,authenticated;
create table guide_lab.approved (
 activity_id uuid primary key references public.activities(id) on delete cascade,
 course_id uuid not null references public.courses(id) on delete cascade,
 kind text not null check(kind in ('reading','evaluation')),
 subject text not null check(subject in ('history','math','general')),
 item_key text check(item_key is null or char_length(item_key) between 1 and 200),
 check((kind='evaluation' and item_key is null) or (kind='reading' and item_key is not null))
);
alter table guide_lab.approved enable row level security;
revoke all on guide_lab.approved from public,anon,authenticated;

-- Narrow facts only. The caller does not send an identity, subject, item key, rubric or text.
create function public.qa_own_study_advice(p_course uuid,p_activity uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare who uuid:=auth.uid(); context record; snapshot jsonb; item jsonb; fact text;
begin
 if who is null or not exists(select 1 from public.course_members
   where course_id=p_course and user_id=who and role='student') then return jsonb_build_object('state','unavailable'); end if;
 select a.content_snapshot into snapshot from public.activities a
 where a.id=p_activity and a.course_id=p_course and (
   not public.activity_has_assignees(a.id) or public.is_activity_assignee(a.id,who)
 );
 if not found then return jsonb_build_object('state','unavailable'); end if;
 select x.kind,x.subject,x.item_key into context from guide_lab.approved x
 where x.activity_id=p_activity and x.course_id=p_course;
 if not found then return jsonb_build_object('state','unavailable'); end if;
 if context.kind='evaluation' then return jsonb_build_object('state','restricted'); end if;
 -- Pilot supports a verified reading only, never mixed with exercise/quiz/assessment or linked files.
 if snapshot->>'sourceType' is distinct from 'lesson' or jsonb_typeof(snapshot->'items') is distinct from 'array'
   then return jsonb_build_object('state','unavailable'); end if;
 if jsonb_array_length(snapshot->'items')<>1 then return jsonb_build_object('state','unavailable'); end if;
 item:=public.find_activity_snapshot_item(snapshot,context.item_key);
 if item->>'type' is distinct from 'material'
    or jsonb_typeof(item->'content') is distinct from 'object'
    or ((item->'content')-'body')<>'{}'::jsonb
    or jsonb_typeof(item->'content'->'body') is distinct from 'string'
    or length(trim(item->'content'->>'body'))=0
    then return jsonb_build_object('state','unavailable'); end if;
 select status into fact from public.activity_item_progress
 where activity_id=p_activity and user_id=who and snapshot_item_id=context.item_key;
 -- Absence in this exact scoped query means no recorded start, not a course progress percentage.
 return jsonb_build_object('state','reading','subject',context.subject,'progress',coalesce(fact,'not_started'));
end;
$$;
revoke all on function public.qa_own_study_advice(uuid,uuid) from public,anon,authenticated;
grant execute on function public.qa_own_study_advice(uuid,uuid) to authenticated;
commit;
