-- Disposable PostgreSQL rehearsal only. This file is not a Supabase migration.
do $$
begin
  if current_setting('pyclass_lab.enable_video_history', true) is distinct from 'yes'
    or current_database() not like 'rehearsal_%' then
    raise exception 'video history lab requires a disposable rehearsal database';
  end if;
end $$;

create schema pyclass_video_history_lab;
revoke all on schema pyclass_video_history_lab from public, anon;
grant usage on schema pyclass_video_history_lab to authenticated;

create table pyclass_video_history_lab.coverage (
  activity_id uuid not null references public.activities(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  snapshot_item_id text not null,
  revision text not null,
  duration_ms bigint not null check (duration_ms between 1 and 86400000),
  covered int8multirange not null,
  updated_at timestamptz not null default now(),
  primary key (activity_id, user_id, snapshot_item_id, revision)
);
alter table pyclass_video_history_lab.coverage enable row level security;
revoke all on pyclass_video_history_lab.coverage from public, anon, authenticated;
create index on pyclass_video_history_lab.coverage(updated_at);

-- An immutable asset revision and duration must be present in the *assigned* snapshot.
-- Older or externally mutable videos with no verified revision are not tracked.
create function pyclass_video_history_lab.media_contract(p_activity_id uuid, p_item_id text)
returns table(revision text, duration_ms bigint)
language plpgsql stable
set search_path = ''
as $$
declare
  snapshot jsonb;
  item jsonb;
  asset_version text;
  media_ref text;
  millis text;
begin
  select a.content_snapshot into snapshot from public.activities a where a.id=p_activity_id;
  item := public.find_activity_snapshot_item(snapshot,p_item_id);
  if item->>'type' is distinct from 'video' then return; end if;
  asset_version := item->'config'->>'coverageRevision';
  millis := item->'config'->>'coverageDurationMs';
  media_ref := coalesce(item->'content'->>'url',item->'content'->>'src',item->'content'->>'videoUrl');
  if asset_version is null or asset_version !~ '^[a-zA-Z0-9_-]{8,128}$'
     or media_ref is null or media_ref not like 'content-media://%'
     or millis is null or millis !~ '^[1-9][0-9]{0,7}$' then return; end if;
  if millis::bigint > 86400000 then return; end if;
  return query select md5(jsonb_build_array(asset_version, media_ref, millis)::text), millis::bigint;
end;
$$;
revoke all on function pyclass_video_history_lab.media_contract(uuid,text) from public, anon, authenticated;

-- Only own reads/writes by a currently assigned student; no caller-supplied user ID.
create function pyclass_video_history_lab.own_coverage(
  p_activity_id uuid, p_snapshot_item_id text, p_expected_revision text default null,
  p_ranges jsonb default null
) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  key text := trim(coalesce(p_snapshot_item_id,''));
  contract record;
  entry jsonb;
  start_ms bigint;
  end_ms bigint;
  batch int8multirange := '{}'::int8multirange;
  result int8multirange;
  total bigint;
begin
  if uid is null or p_activity_id is null or key='' or char_length(key)>200
     or not coalesce(public.can_write_activity_item_progress(p_activity_id),false) then
    return jsonb_build_object('ok',false,'error','forbidden');
  end if;
  select * into contract from pyclass_video_history_lab.media_contract(p_activity_id,key);
  if not found then return jsonb_build_object('ok',false,'error','unsupported_media'); end if;

  if p_ranges is null then
    select c.covered into result
    from pyclass_video_history_lab.coverage c
    where c.activity_id=p_activity_id and c.user_id=uid and c.snapshot_item_id=key and c.revision=contract.revision
      and c.updated_at >= now() - interval '90 days';
  else
    if p_expected_revision is distinct from contract.revision then
      return jsonb_build_object('ok',false,'error','revision_mismatch');
    end if;
    if jsonb_typeof(p_ranges) is distinct from 'array' or pg_column_size(p_ranges)>16384 then
      return jsonb_build_object('ok',false,'error','invalid_ranges');
    end if;
    if jsonb_array_length(p_ranges)>128 then return jsonb_build_object('ok',false,'error','too_many_ranges'); end if;
    for entry in select value from jsonb_array_elements(p_ranges) loop
      if jsonb_typeof(entry) is distinct from 'array' then
        return jsonb_build_object('ok',false,'error','invalid_ranges');
      end if;
      if jsonb_array_length(entry)<>2
         or jsonb_typeof(entry->0) is distinct from 'number'
         or jsonb_typeof(entry->1) is distinct from 'number'
         or (entry->>0) !~ '^[0-9]{1,8}$' or (entry->>1) !~ '^[0-9]{1,8}$' then
        return jsonb_build_object('ok',false,'error','invalid_ranges');
      end if;
      start_ms := (entry->>0)::bigint;
      end_ms := (entry->>1)::bigint;
      if start_ms>=end_ms or end_ms>contract.duration_ms then
        return jsonb_build_object('ok',false,'error','invalid_ranges');
      end if;
      batch := batch + int8multirange(int8range(start_ms,end_ms,'[)'));
    end loop;
    -- PostgreSQL atomically unions the latest committed row, including concurrent retries.
    insert into pyclass_video_history_lab.coverage as c
      (activity_id,user_id,snapshot_item_id,revision,duration_ms,covered)
    values (p_activity_id,uid,key,contract.revision,contract.duration_ms,batch)
    on conflict (activity_id,user_id,snapshot_item_id,revision) do update set
      covered = case when c.updated_at < now()-interval '90 days' then excluded.covered else c.covered + excluded.covered end,
      updated_at = now()
    where c.duration_ms=excluded.duration_ms and
      (c.updated_at < now()-interval '90 days' or
        (select count(*) from unnest(c.covered + excluded.covered)) <= 512)
    returning covered into result;
    if not found then return jsonb_build_object('ok',false,'error','coverage_limit'); end if;
  end if;
  if result is not null then
    select coalesce(sum(upper(r)-lower(r)),0) into total from unnest(result) as r;
  end if;
  return jsonb_build_object('ok',true,'revision',contract.revision,'durationMs',contract.duration_ms,'coveredMs',total);
end;
$$;
revoke all on function pyclass_video_history_lab.own_coverage(uuid,text,text,jsonb) from public, anon;
grant execute on function pyclass_video_history_lab.own_coverage(uuid,text,text,jsonb) to authenticated;

-- Operator-only rehearsal of physical retention; no timer or hosted job is enabled.
create function pyclass_video_history_lab.purge_expired_coverage()
returns bigint
language sql
set search_path = ''
as $$
  with deleted as (
    delete from pyclass_video_history_lab.coverage
    where updated_at < now() - interval '90 days'
    returning 1
  )
  select count(*) from deleted;
$$;
revoke all on function pyclass_video_history_lab.purge_expired_coverage() from public, anon, authenticated;
