begin;

create schema if not exists pyclass_ai_private;
revoke all on schema pyclass_ai_private from public, anon, authenticated;

create table pyclass_ai_private.integrations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  label text not null,
  token_hash bytea not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days'),
  revoked_at timestamptz
);

create index pyclass_ai_integrations_owner_idx on pyclass_ai_private.integrations(owner_id, created_at desc);

create table pyclass_ai_private.drafts (
  id uuid primary key default gen_random_uuid(),
  integration_id uuid not null references pyclass_ai_private.integrations(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  request_key text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  imported jsonb,
  unique (owner_id, request_key)
);
create index pyclass_ai_drafts_created_idx on pyclass_ai_private.drafts(owner_id, created_at desc, id desc);

alter table pyclass_ai_private.integrations enable row level security;
alter table pyclass_ai_private.drafts enable row level security;
revoke all on all tables in schema pyclass_ai_private from public, anon, authenticated;

create function pyclass_ai_private.check_object(p_obj jsonb, p_fields text[], p_location text)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(p_obj) is distinct from 'object' then
    raise sqlstate 'PT422' using message = p_location;
  end if;
  if (p_obj - p_fields) <> '{}'::jsonb then
    raise sqlstate 'PT422' using message = p_location;
  end if;
end;
$$;

create function pyclass_ai_private.check_text(p_value jsonb, p_max int, p_location text, p_required boolean default true)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if p_value is null and not p_required then return; end if;
  if jsonb_typeof(p_value) is distinct from 'string'
    or char_length(p_value #>> '{}') > p_max
    or (p_required and (p_value #>> '{}') !~ '[^[:space:]]') then
    raise sqlstate 'PT422' using message = p_location;
  end if;
end;
$$;

create function pyclass_ai_private.validate_draft(p jsonb)
returns void language plpgsql immutable set search_path = '' as $$
declare
  m jsonb;
  r jsonb;
  c jsonb;
  l jsonb;
  mode text;
begin
  if octet_length(p::text) > 98304 then
    raise sqlstate 'PT413' using message = 'oversize';
  end if;
  perform pyclass_ai_private.check_object(p, array['title','course','materials','rubrics'], 'draft');
  perform pyclass_ai_private.check_text(p->'title', 160, 'title');
  if not (p ?| array['course','materials','rubrics']) then
    raise sqlstate 'PT422' using message = 'draft';
  end if;
  if p ? 'course' then
    perform pyclass_ai_private.check_object(p->'course', array['title'], 'course');
    perform pyclass_ai_private.check_text(p->'course'->'title', 160, 'course.title');
  end if;
  if p ? 'materials' then
    if jsonb_typeof(p->'materials') is distinct from 'array' then
      raise sqlstate 'PT422' using message = 'materials';
    end if;
    if jsonb_array_length(p->'materials') not between 1 and 12 then
      raise sqlstate 'PT422' using message = 'materials';
    end if;
    for m in select value from jsonb_array_elements(p->'materials') loop
      perform pyclass_ai_private.check_object(m, array['kind','title','text'], 'materials.item');
      if coalesce(m->>'kind','') not in ('material','example','exercise','assignment') then
        raise sqlstate 'PT422' using message = 'materials.kind';
      end if;
      perform pyclass_ai_private.check_text(m->'title', 160, 'materials.title');
      perform pyclass_ai_private.check_text(m->'text', 12000, 'materials.text');
    end loop;
  end if;
  if p ? 'rubrics' then
    if jsonb_typeof(p->'rubrics') is distinct from 'array' then
      raise sqlstate 'PT422' using message = 'rubrics';
    end if;
    if jsonb_array_length(p->'rubrics') not between 1 and 4 then
      raise sqlstate 'PT422' using message = 'rubrics';
    end if;
    for r in select value from jsonb_array_elements(p->'rubrics') loop
      perform pyclass_ai_private.check_object(r, array['name','description','scoring_mode','criteria'], 'rubrics.item');
      perform pyclass_ai_private.check_text(r->'name', 160, 'rubrics.name');
      perform pyclass_ai_private.check_text(r->'description', 1500, 'rubrics.description', false);
      mode := coalesce(r->>'scoring_mode', '');
      if mode not in ('qualitative','points') then
        raise sqlstate 'PT422' using message = 'rubrics.scoring_mode';
      end if;
      if jsonb_typeof(r->'criteria') is distinct from 'array' then
        raise sqlstate 'PT422' using message = 'rubrics.criteria';
      end if;
      if jsonb_array_length(r->'criteria') not between 1 and 12 then
        raise sqlstate 'PT422' using message = 'rubrics.criteria';
      end if;
      for c in select value from jsonb_array_elements(r->'criteria') loop
        perform pyclass_ai_private.check_object(c, array['name','description','levels'], 'rubrics.criterion');
        perform pyclass_ai_private.check_text(c->'name', 160, 'rubrics.criterion.name');
        perform pyclass_ai_private.check_text(c->'description', 1500, 'rubrics.criterion.description', false);
        if jsonb_typeof(c->'levels') is distinct from 'array' then
          raise sqlstate 'PT422' using message = 'rubrics.levels';
        end if;
        if jsonb_array_length(c->'levels') not between 2 and 6 then
          raise sqlstate 'PT422' using message = 'rubrics.levels';
        end if;
        for l in select value from jsonb_array_elements(c->'levels') loop
          perform pyclass_ai_private.check_object(l, array['name','descriptor','points'], 'rubrics.level');
          perform pyclass_ai_private.check_text(l->'name', 160, 'rubrics.level.name');
          perform pyclass_ai_private.check_text(l->'descriptor', 1500, 'rubrics.level.descriptor');
          if mode = 'points' then
            if jsonb_typeof(l->'points') is distinct from 'number'
              or (l->>'points') !~ '^(0|[1-9][0-9]{0,2})$' then
              raise sqlstate 'PT422' using message = 'rubrics.level.points';
            end if;
          elsif l ? 'points' then
            raise sqlstate 'PT422' using message = 'rubrics.level.points';
          end if;
        end loop;
      end loop;
    end loop;
  end if;
end;
$$;

create function public.pyclass_ai_create_key(p_label text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  token text := 'pca_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  key_id uuid;
begin
  if uid is null then raise sqlstate 'PT401' using message = 'no_session'; end if;
  if p_label is null or p_label !~ '[^[:space:]]' or char_length(p_label) > 80 then
    raise sqlstate 'PT422' using message = 'label';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 412));
  if (select count(*) from pyclass_ai_private.integrations k where k.owner_id=uid
      and k.revoked_at is null and k.expires_at > now()) >= 5 then
    raise sqlstate 'PT429' using message = 'key_quota';
  end if;
  insert into pyclass_ai_private.integrations(owner_id,label,token_hash)
  values(uid,btrim(p_label),sha256(convert_to(token,'UTF8'))) returning id into key_id;
  return jsonb_build_object('key_id',key_id,'token',token);
end;
$$;

create function public.pyclass_ai_list_keys()
returns table(id uuid, label text, expires_at timestamptz)
language sql security definer stable set search_path = '' as $$
  select k.id,k.label,k.expires_at from pyclass_ai_private.integrations k
  where k.owner_id=auth.uid() and k.revoked_at is null and k.expires_at > now()
  order by k.created_at desc,k.id;
$$;

create function public.pyclass_ai_revoke_key(p_key_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update pyclass_ai_private.integrations set revoked_at=now()
  where id=p_key_id and owner_id=auth.uid() and revoked_at is null;
  return found;
end;
$$;

create function public.pyclass_ai_submit_draft(p_token text, p_request_key text, p_draft jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare k pyclass_ai_private.integrations%rowtype; d pyclass_ai_private.drafts%rowtype;
begin
  if p_token is null or p_token !~ '^pca_[a-f0-9]{64}$' then
    raise sqlstate 'PT401' using message = 'invalid_integration_key';
  end if;
  select * into k from pyclass_ai_private.integrations
    where token_hash=sha256(convert_to(p_token,'UTF8'))
      and revoked_at is null and expires_at > now() for update;
  if not found then raise sqlstate 'PT401' using message = 'invalid_integration_key'; end if;
  if p_request_key is null or p_request_key !~ '^[a-zA-Z0-9._-]{8,120}$' then
    raise sqlstate 'PT422' using message = 'idempotency_key';
  end if;
  perform pyclass_ai_private.validate_draft(p_draft);
  perform pg_advisory_xact_lock(hashtextextended(k.owner_id::text, 413));
  select * into d from pyclass_ai_private.drafts where owner_id=k.owner_id and request_key=p_request_key;
  if found then
    if d.integration_id <> k.id or d.payload is distinct from p_draft then
      raise sqlstate 'PT409' using message = 'idempotency_conflict';
    end if;
    return jsonb_build_object('draft_id',d.id,'replayed',true);
  end if;
  if (select count(*) from pyclass_ai_private.drafts
      where owner_id=k.owner_id and created_at >= now() - interval '1 hour') >= 30
    or (select count(*) from pyclass_ai_private.drafts where owner_id=k.owner_id and imported is null) >= 100 then
    raise sqlstate 'PT429' using message = 'draft_quota';
  end if;
  insert into pyclass_ai_private.drafts(integration_id,owner_id,request_key,payload)
  values(k.id,k.owner_id,p_request_key,p_draft) returning * into d;
  return jsonb_build_object('draft_id',d.id,'replayed',false);
end;
$$;

create function public.pyclass_ai_list_drafts(p_before timestamptz default null)
returns table(id uuid, created_at timestamptz, title text, imported jsonb)
language sql security definer stable set search_path = '' as $$
  select d.id,d.created_at,d.payload->>'title',d.imported
  from pyclass_ai_private.drafts d where d.owner_id=auth.uid()
    and (p_before is null or d.created_at < p_before)
  order by d.created_at desc, d.id desc limit 25;
$$;

create function public.pyclass_ai_read_draft(p_draft_id uuid)
returns jsonb language sql security definer stable set search_path = '' as $$
  select d.payload from pyclass_ai_private.drafts d where d.id=p_draft_id and d.owner_id=auth.uid();
$$;

create function public.pyclass_ai_discard_draft(p_draft_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  -- Keep the envelope and request key as a tombstone; late retries cannot recreate it.
  update pyclass_ai_private.drafts set imported='{"discarded":true}'::jsonb
  where id=p_draft_id and owner_id=auth.uid() and imported is null;
  return found;
end;
$$;

-- Atomic, explicit owner action. Nothing is ever assigned, shared or published here.
create function public.pyclass_ai_import_draft(p_draft_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  d pyclass_ai_private.drafts%rowtype;
  result jsonb := '{}'::jsonb;
  native jsonb;
  rubric_ids jsonb := '[]'::jsonb;
  material_id uuid;
  unit_id uuid;
  lesson_id uuid;
  m jsonb;
  r jsonb;
  doc jsonb;
  i int := 0;
begin
  if uid is null then raise sqlstate 'PT401' using message = 'no_session'; end if;
  select * into d from pyclass_ai_private.drafts where id=p_draft_id and owner_id=uid for update;
  if not found then raise sqlstate 'PT404' using message = 'not_found'; end if;
  if d.imported ? 'discarded' then raise sqlstate 'PT409' using message = 'discarded'; end if;
  if d.imported is not null then return d.imported; end if;
  perform pyclass_ai_private.validate_draft(d.payload);

  if d.payload ? 'course' then
    native := public.create_personal_course(d.payload->'course'->>'title', null);
    if (native->>'ok') is distinct from 'true' then raise exception 'course_import_failed'; end if;
    result := result || jsonb_build_object('course_id',native->'course_id');
  end if;

  if d.payload ? 'materials' then
    insert into public.learning_contents(owner_id,title,visibility,status,preparation_status)
      values(uid,d.payload->>'title','private','draft','draft') returning id into material_id;
    insert into public.content_units(content_id,title)
      values(material_id,'Material importado') returning id into unit_id;
    insert into public.content_lessons(unit_id,title)
      values(unit_id,'Material para revisar') returning id into lesson_id;
    for m in select value from jsonb_array_elements(d.payload->'materials') loop
      -- Only native text in paragraph nodes. Never accept generated HTML, URLs,
      -- file references, executable embeds, or instructor/student identifiers.
      select jsonb_agg(jsonb_build_object(
        'id',gen_random_uuid(), 'type','paragraph','props','{}'::jsonb,
        'content',case when line.value='' then '[]'::jsonb else
          jsonb_build_array(jsonb_build_object('type','text','text',line.value,'styles','{}'::jsonb)) end,
        'children','[]'::jsonb
      ) order by line.n) into doc
      from regexp_split_to_table(m->>'text', E'\\r?\\n') with ordinality as line(value,n);
      insert into public.content_items(lesson_id,type,title,position,content)
      values(lesson_id,m->>'kind',m->>'title',i,jsonb_build_object('document_json',doc,'document_version',1));
      i := i + 1;
    end loop;
    result := result || jsonb_build_object('content_id', material_id);
  end if;

  for r in select value from jsonb_array_elements(coalesce(d.payload->'rubrics','[]'::jsonb)) loop
    native := public.upsert_rubric_template(null,r->>'name',r->>'description',r->>'scoring_mode',r->'criteria');
    if (native->>'ok') is distinct from 'true' then raise exception 'rubric_import_failed'; end if;
    rubric_ids := rubric_ids || jsonb_build_array(native->'template_id');
  end loop;
  result := result || jsonb_build_object('rubric_ids',rubric_ids);
  update pyclass_ai_private.drafts set imported=result where id=d.id;
  return result;
end;
$$;

revoke all on function public.pyclass_ai_create_key(text),
  public.pyclass_ai_list_keys(), public.pyclass_ai_revoke_key(uuid),
  public.pyclass_ai_list_drafts(timestamptz), public.pyclass_ai_read_draft(uuid),
  public.pyclass_ai_discard_draft(uuid), public.pyclass_ai_import_draft(uuid)
  from public, anon, authenticated;
grant execute on function public.pyclass_ai_create_key(text),
  public.pyclass_ai_list_keys(), public.pyclass_ai_revoke_key(uuid),
  public.pyclass_ai_list_drafts(timestamptz), public.pyclass_ai_read_draft(uuid),
  public.pyclass_ai_discard_draft(uuid), public.pyclass_ai_import_draft(uuid) to authenticated;
revoke all on function public.pyclass_ai_submit_draft(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.pyclass_ai_submit_draft(text,text,jsonb) to anon;
commit;
