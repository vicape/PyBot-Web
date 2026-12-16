-- Local QA only. Apply after video-history-lab.sql in the very same disposable database.
begin;
create table pyclass_video_history_lab.verified_assets (
  media_id uuid primary key,
  owner_id uuid not null references auth.users(id),
  course_id uuid not null references public.courses(id),
  revision text not null check (revision ~ '^[a-f0-9]{64}$'),
  duration_ms bigint not null check (duration_ms between 1 and 86400000),
  media_ref text not null unique
);
create table pyclass_video_history_lab.verified_bindings (
  activity_id uuid not null references public.activities(id) on delete cascade,
  item_id text not null,
  asset_id uuid not null references pyclass_video_history_lab.verified_assets(media_id),
  primary key (activity_id,item_id)
);
revoke all on pyclass_video_history_lab.verified_assets,pyclass_video_history_lab.verified_bindings
  from public,anon,authenticated;
create or replace function pyclass_video_history_lab.media_contract(p_activity_id uuid,p_item_id text)
returns table(revision text,duration_ms bigint) language sql stable set search_path='' as $$
 select v.revision,v.duration_ms
 from pyclass_video_history_lab.verified_bindings b
 join pyclass_video_history_lab.verified_assets v on v.media_id=b.asset_id
 join public.activities a on a.id=b.activity_id and a.course_id=v.course_id and a.created_by=v.owner_id
 cross join lateral (
   select public.find_activity_snapshot_item(a.content_snapshot,p_item_id) as item
 ) item_data
 where b.activity_id=p_activity_id and b.item_id=p_item_id
   and item_data.item->>'type'='video'
   and coalesce(item_data.item->'content'->>'url',item_data.item->'content'->>'src')=v.media_ref;
$$;
commit;

