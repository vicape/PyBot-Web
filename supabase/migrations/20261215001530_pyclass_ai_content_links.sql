begin;

create table pyclass_ai_private.content_link_grants (
  id uuid primary key default gen_random_uuid(),
  content_id uuid not null references public.learning_contents(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  link_hash bytea not null unique,
  expires_at timestamptz not null default now() + interval '15 minutes',
  created_at timestamptz not null default now(),
  redeemed_at timestamptz,
  session_hash bytea unique,
  session_expires_at timestamptz,
  revoked_at timestamptz
);
create index ai_content_links_owner on pyclass_ai_private.content_link_grants(owner_id, created_at desc);
create index ai_content_links_target on pyclass_ai_private.content_link_grants(content_id);

create table pyclass_ai_private.content_link_proposals (
  id uuid primary key default gen_random_uuid(),
  grant_id uuid not null unique references pyclass_ai_private.content_link_grants(id) on delete cascade,
  content_id uuid not null references public.learning_contents(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  applied_at timestamptz,
  discarded_at timestamptz
);
create index ai_content_links_proposals on pyclass_ai_private.content_link_proposals(content_id, owner_id, created_at desc);

alter table pyclass_ai_private.content_link_grants enable row level security;
alter table pyclass_ai_private.content_link_proposals enable row level security;
revoke all on pyclass_ai_private.content_link_grants, pyclass_ai_private.content_link_proposals from public, anon, authenticated;

create function pyclass_ai_private.validate_link_proposal(p jsonb)
returns void language plpgsql immutable set search_path = '' as $$
declare u jsonb; l jsonb; m jsonb; n_lessons int := 0; n_items int := 0;
begin
  if octet_length(p::text) > 96000 then raise sqlstate 'PT413' using message = 'oversize'; end if;
  perform pyclass_ai_private.check_object(p, array['title','units'], 'proposal');
  perform pyclass_ai_private.check_text(p->'title',160,'title');
  if jsonb_typeof(p->'units') is distinct from 'array' then raise sqlstate 'PT422' using message='units'; end if;
  if jsonb_array_length(p->'units') not between 1 and 8 then raise sqlstate 'PT422' using message='units'; end if;
  for u in select value from jsonb_array_elements(p->'units') loop
    perform pyclass_ai_private.check_object(u,array['title','lessons'],'unit');
    perform pyclass_ai_private.check_text(u->'title',160,'unit.title');
    if jsonb_typeof(u->'lessons') is distinct from 'array' then raise sqlstate 'PT422' using message='unit.lessons'; end if;
    if jsonb_array_length(u->'lessons') not between 1 and 12 then raise sqlstate 'PT422' using message='unit.lessons'; end if;
    for l in select value from jsonb_array_elements(u->'lessons') loop
      n_lessons := n_lessons + 1;
      perform pyclass_ai_private.check_object(l,array['title','items'],'lesson');
      perform pyclass_ai_private.check_text(l->'title',160,'lesson.title');
      if jsonb_typeof(l->'items') is distinct from 'array' then raise sqlstate 'PT422' using message='lesson.items'; end if;
      if jsonb_array_length(l->'items') not between 1 and 8 then raise sqlstate 'PT422' using message='lesson.items'; end if;
      for m in select value from jsonb_array_elements(l->'items') loop
        n_items := n_items + 1;
        perform pyclass_ai_private.check_object(m,array['title','kind','text'],'item');
        perform pyclass_ai_private.check_text(m->'title',160,'item.title');
        perform pyclass_ai_private.check_text(m->'text',14000,'item.text');
        if coalesce(m->>'kind','') not in ('material','example','exercise','assignment') then
          raise sqlstate 'PT422' using message='item.kind';
        end if;
      end loop;
    end loop;
  end loop;
  if n_lessons > 24 or n_items > 48 then raise sqlstate 'PT422' using message='size'; end if;
  if exists (select 1 from jsonb_array_elements(p->'units') x
      group by lower(regexp_replace(btrim(x->>'title'),'[[:space:]]+',' ','g')) having count(*) > 1) then
    raise sqlstate 'PT422' using message='duplicate_unit';
  end if;
end;
$$;

-- The logged-in owner grants access here. Creating a fresh link revokes pending access to this same resource.
create function public.pyclass_ai_content_link_create(p_content_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); secret text := 'pcl_' || replace(gen_random_uuid()::text || gen_random_uuid()::text,'-',''); until_at timestamptz;
begin
  if uid is null then raise sqlstate 'PT401' using message='no_session'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 415));
  perform 1 from public.learning_contents c where c.id=p_content_id and c.owner_id=uid for update;
  if not found then raise sqlstate 'PT404' using message='not_found'; end if;
  if (select count(*) from pyclass_ai_private.content_link_grants g where g.owner_id=uid and g.created_at > now()-interval '1 hour') >= 20 then
    raise sqlstate 'PT429' using message='link_quota';
  end if;
  update pyclass_ai_private.content_link_grants g set revoked_at=now()
  where g.content_id=p_content_id and g.owner_id=uid and g.revoked_at is null;
  insert into pyclass_ai_private.content_link_grants(content_id,owner_id,link_hash)
  values(p_content_id,uid,sha256(convert_to(secret,'UTF8'))) returning expires_at into until_at;
  return jsonb_build_object('code',secret,'expires_at',until_at);
end;
$$;

create function public.pyclass_ai_content_link_revoke(p_content_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise sqlstate 'PT401' using message='no_session'; end if;
  perform 1 from public.learning_contents c where c.id=p_content_id and c.owner_id=uid for update;
  if not found then raise sqlstate 'PT404' using message='not_found'; end if;
  update pyclass_ai_private.content_link_grants g set revoked_at=now()
  where g.content_id=p_content_id and g.owner_id=uid and g.revoked_at is null;
end;
$$;

-- Service exposes only titles and types, never lesson bodies, author, enrollments, grades, etc.
create function public.pyclass_ai_content_link_redeem(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare g pyclass_ai_private.content_link_grants%rowtype;
  sid text := 'pcs_' || replace(gen_random_uuid()::text || gen_random_uuid()::text,'-','');
  outline jsonb; header_title text;
begin
  if p_code is null or p_code !~ '^pcl_[a-f0-9]{64}$' then raise sqlstate 'PT401' using message='invalid_link'; end if;
  update pyclass_ai_private.content_link_grants g0
  set redeemed_at=now(), session_hash=sha256(convert_to(sid,'UTF8')),session_expires_at=now()+interval '20 minutes'
  where g0.link_hash=sha256(convert_to(p_code,'UTF8')) and g0.expires_at > now()
    and g0.revoked_at is null and g0.redeemed_at is null
  returning * into g;
  if not found then raise sqlstate 'PT401' using message='invalid_link'; end if;
  select left(c.title,160) into header_title from public.learning_contents c where c.id=g.content_id and c.owner_id=g.owner_id;
  if not found then raise sqlstate 'PT401' using message='invalid_link'; end if;
  if (select count(*) from public.content_units u0 where u0.content_id=g.content_id) > 40
    or (select count(*) from public.content_units u0 join public.content_lessons l0 on l0.unit_id=u0.id where u0.content_id=g.content_id) > 200
    or (select count(*) from public.content_units u0 join public.content_lessons l0 on l0.unit_id=u0.id join public.content_items m0 on m0.lesson_id=l0.id where u0.content_id=g.content_id) > 500 then
    raise sqlstate 'PT413' using message='outline_oversize';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('title',left(u.title,160),'lessons', (
     select coalesce(jsonb_agg(jsonb_build_object('title',left(l.title,160),'items',(
       select coalesce(jsonb_agg(jsonb_build_object('title',left(m.title,160),'kind',m.type) order by m.position,m.id),'[]'::jsonb)
       from public.content_items m where m.lesson_id=l.id
     )) order by l.position,l.id),'[]'::jsonb) from public.content_lessons l where l.unit_id=u.id
  )) order by u.position,u.id),'[]'::jsonb)
  into outline from public.content_units u where u.content_id=g.content_id;
  if octet_length(outline::text) > 96*1024 then raise sqlstate 'PT413' using message='outline_oversize'; end if;
  return jsonb_build_object('session',sid,'content_title',header_title,'outline',outline);
end;
$$;

create function public.pyclass_ai_content_link_submit(p_session text, p_proposal jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare g pyclass_ai_private.content_link_grants%rowtype; d pyclass_ai_private.content_link_proposals%rowtype;
begin
  if p_session is null or p_session !~ '^pcs_[a-f0-9]{64}$' then raise sqlstate 'PT401' using message='invalid_session'; end if;
  select * into g from pyclass_ai_private.content_link_grants g0
    where g0.session_hash=sha256(convert_to(p_session,'UTF8')) and g0.session_expires_at>now()
    and g0.revoked_at is null and g0.redeemed_at is not null for update;
  if not found then raise sqlstate 'PT401' using message='invalid_session'; end if;
  if not exists (select 1 from public.learning_contents c where c.id=g.content_id and c.owner_id=g.owner_id) then
    raise sqlstate 'PT401' using message='invalid_session';
  end if;
  perform pyclass_ai_private.validate_link_proposal(p_proposal);
  select * into d from pyclass_ai_private.content_link_proposals d0 where d0.grant_id=g.id;
  if found then
    if d.payload is distinct from p_proposal then raise sqlstate 'PT409' using message='already_submitted'; end if;
    return jsonb_build_object('proposal_id',d.id,'content_id',g.content_id,'replayed',true);
  end if;
  if (select count(*) from pyclass_ai_private.content_link_proposals d0
       where d0.content_id=g.content_id and d0.applied_at is null and d0.discarded_at is null) >= 15 then
    raise sqlstate 'PT429' using message='proposal_quota';
  end if;
  insert into pyclass_ai_private.content_link_proposals(grant_id,content_id,owner_id,payload)
  values(g.id,g.content_id,g.owner_id,p_proposal) returning * into d;
  return jsonb_build_object('proposal_id',d.id,'content_id',g.content_id,'replayed',false);
end;
$$;

create function public.pyclass_ai_content_link_list(p_content_id uuid)
returns table(id uuid, title text, created_at timestamptz) language sql stable security definer set search_path = '' as $$
  select d.id,d.payload->>'title',d.created_at from pyclass_ai_private.content_link_proposals d
  join public.learning_contents c on c.id=d.content_id and c.owner_id=d.owner_id
  where d.content_id=p_content_id and d.owner_id=auth.uid() and d.applied_at is null and d.discarded_at is null
  order by d.created_at desc,d.id limit 15;
$$;

create function public.pyclass_ai_content_link_read(p_content_id uuid,p_proposal_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select d.payload from pyclass_ai_private.content_link_proposals d
  join public.learning_contents c on c.id=d.content_id and c.owner_id=d.owner_id
  where d.id=p_proposal_id and d.content_id=p_content_id and d.owner_id=auth.uid() and d.discarded_at is null;
$$;

create function public.pyclass_ai_content_link_discard(p_content_id uuid,p_proposal_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update pyclass_ai_private.content_link_proposals d set discarded_at=now()
  from public.learning_contents c
  where c.id=d.content_id and c.owner_id=d.owner_id and d.id=p_proposal_id and d.content_id=p_content_id
    and d.owner_id=auth.uid() and d.applied_at is null and d.discarded_at is null;
  return found;
end;
$$;

-- Separate human action; only appends units to this PRIVATE draft, never edits existing rows or publication state.
create function public.pyclass_ai_content_link_apply(p_content_id uuid,p_proposal_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); d pyclass_ai_private.content_link_proposals%rowtype;
  c public.learning_contents%rowtype; u jsonb; l jsonb; m jsonb; doc jsonb;
  unit_id uuid; lesson_id uuid; iu int; il int; im int; start_pos int;
begin
  if uid is null then raise sqlstate 'PT401' using message='no_session'; end if;
  select * into c from public.learning_contents c0 where c0.id=p_content_id and c0.owner_id=uid for update;
  if not found then raise sqlstate 'PT404' using message='not_found'; end if;
  select * into d from pyclass_ai_private.content_link_proposals d0
    where d0.id=p_proposal_id and d0.content_id=c.id and d0.owner_id=uid for update;
  if not found then raise sqlstate 'PT404' using message='not_found'; end if;
  if d.applied_at is not null then return jsonb_build_object('applied',true,'replayed',true); end if;
  if d.discarded_at is not null then raise sqlstate 'PT409' using message='discarded'; end if;
  if c.visibility is distinct from 'private' or c.status is distinct from 'draft' then
    raise sqlstate 'PT409' using message='requires_private_draft';
  end if;
  perform pyclass_ai_private.validate_link_proposal(d.payload);
  if exists(select 1 from public.content_units u0, jsonb_array_elements(d.payload->'units') added
    where u0.content_id=c.id
      and lower(regexp_replace(btrim(u0.title),'[[:space:]]+',' ','g'))=lower(regexp_replace(btrim(added->>'title'),'[[:space:]]+',' ','g'))) then
    raise sqlstate 'PT409' using message='duplicate_unit';
  end if;
  select coalesce(max(u0.position),-1)+1 into start_pos from public.content_units u0 where u0.content_id=c.id;
  iu := start_pos;
  for u in select value from jsonb_array_elements(d.payload->'units') loop
    insert into public.content_units(content_id,title,position) values(c.id,u->>'title',iu) returning id into unit_id;
    iu := iu + 1; il := 0;
    for l in select value from jsonb_array_elements(u->'lessons') loop
      insert into public.content_lessons(unit_id,title,position) values(unit_id,l->>'title',il) returning id into lesson_id;
      il := il + 1; im := 0;
      for m in select value from jsonb_array_elements(l->'items') loop
        select jsonb_agg(jsonb_build_object('id',gen_random_uuid(),'type','paragraph','props','{}'::jsonb,
          'content',case when line.value='' then '[]'::jsonb else
          jsonb_build_array(jsonb_build_object('type','text','text',line.value,'styles','{}'::jsonb)) end,
          'children','[]'::jsonb) order by line.n)
        into doc from regexp_split_to_table(m->>'text', E'\\r?\\n') with ordinality as line(value,n);
        insert into public.content_items(lesson_id,type,title,position,content)
        values(lesson_id,m->>'kind',m->>'title',im,jsonb_build_object('document_json',doc,'document_version',1));
        im := im + 1;
      end loop;
    end loop;
  end loop;
  update pyclass_ai_private.content_link_proposals set applied_at=now() where id=d.id;
  return jsonb_build_object('applied',true,'replayed',false,'units_added',iu-start_pos);
end;
$$;

revoke all on function public.pyclass_ai_content_link_create(uuid),public.pyclass_ai_content_link_revoke(uuid),
  public.pyclass_ai_content_link_list(uuid), public.pyclass_ai_content_link_read(uuid,uuid),
  public.pyclass_ai_content_link_discard(uuid,uuid), public.pyclass_ai_content_link_apply(uuid,uuid),
  public.pyclass_ai_content_link_redeem(text),public.pyclass_ai_content_link_submit(text,jsonb)
from public, anon, authenticated;

grant execute on function public.pyclass_ai_content_link_create(uuid),public.pyclass_ai_content_link_revoke(uuid),
  public.pyclass_ai_content_link_list(uuid),public.pyclass_ai_content_link_read(uuid,uuid),
  public.pyclass_ai_content_link_discard(uuid,uuid),public.pyclass_ai_content_link_apply(uuid,uuid) to authenticated;
grant execute on function public.pyclass_ai_content_link_redeem(text),public.pyclass_ai_content_link_submit(text,jsonb) to anon;

commit;
