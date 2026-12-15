begin;

alter table pyclass_ai_private.content_link_grants
  add column allow_lesson_context boolean not null default false;

create table pyclass_ai_private.content_link_reads (
  grant_id uuid not null references pyclass_ai_private.content_link_grants(id) on delete cascade,
  lesson_id uuid not null references public.content_lessons(id) on delete cascade,
  primary key (grant_id,lesson_id)
);
alter table pyclass_ai_private.content_link_reads enable row level security;
revoke all on pyclass_ai_private.content_link_reads from public, anon, authenticated;

create function public.pyclass_ai_content_link_create_context(p_content_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare grant_result jsonb;
begin
  grant_result := public.pyclass_ai_content_link_create(p_content_id);
  update pyclass_ai_private.content_link_grants set allow_lesson_context=true
  where link_hash=sha256(convert_to(grant_result->>'code','UTF8')) and owner_id=auth.uid();
  return grant_result;
end;
$$;

-- Only bounded instructional text, never raw blocks, config, media source URLs or hrefs.
create function pyclass_ai_private.ai_context_clean(s text, max_len int)
returns text language sql immutable set search_path = '' as $$
 select left(regexp_replace(regexp_replace(left(s,max_len+256),
   '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}','[correo omitido]','gi'),
   'https?://[^[:space:]<>]+','[enlace omitido]','gi'),max_len)
$$;

create function pyclass_ai_private.ai_context_excerpt(p_doc jsonb, max_len int)
returns text language sql immutable set search_path = '' as $$
  with recursive blocks(b, path, depth) as (
    select a.value,array[a.n],1 from jsonb_array_elements(
      case when jsonb_typeof(p_doc)='array' then p_doc else '[]'::jsonb end
    ) with ordinality a(value,n) where a.n <= 80
    union all
    select a.value, p.path||a.n,p.depth+1 from blocks p
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(p.b->'children')='array' then p.b->'children' else '[]'::jsonb end
    ) with ordinality a(value,n) where p.depth<3 and a.n<=10
  ), visible_blocks as (
    select b,path from blocks where b->>'type' in (
      'paragraph','heading','bulletListItem','numberedListItem','checkListItem','quote','codeBlock'
    ) order by path limit 80
  )
  select coalesce(pyclass_ai_private.ai_context_clean(string_agg(
    case
      when jsonb_typeof(b->'content')='array' then coalesce((
        select string_agg(left(v.value->>'text',4000),'' order by v.n)
        from jsonb_array_elements(b->'content') with ordinality v(value,n)
        where v.n<=60 and v.value->>'type'='text' and jsonb_typeof(v.value->'text')='string'
      ),'')
      when jsonb_typeof(b->'content')='string' then left(b->>'content',4000)
      else ''
    end,E'\n' order by path
  ),max_len),'') from visible_blocks
$$;

create function public.pyclass_ai_content_link_redeem_context(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare base jsonb; meta jsonb; units jsonb; target uuid; grant_owner uuid;
begin
  base := public.pyclass_ai_content_link_redeem(p_code);
  select g.content_id,g.owner_id into target,grant_owner from pyclass_ai_private.content_link_grants g
  where g.session_hash=sha256(convert_to(base->>'session','UTF8')) and g.allow_lesson_context;
  if not found then return base || jsonb_build_object('lesson_context_allowed',false); end if;
  select jsonb_strip_nulls(jsonb_build_object(
    'title',pyclass_ai_private.ai_context_clean(c.title,160),
    'description',pyclass_ai_private.ai_context_clean(c.description,1600),
    'language',c.language_code,'age_min',c.recommended_age_min,'age_max',c.recommended_age_max,
    'minutes',c.estimated_minutes,'level',c.difficulty,
    'objectives',(select coalesce(jsonb_agg(pyclass_ai_private.ai_context_clean(o.value,480) order by o.n),'[]'::jsonb)
      from jsonb_array_elements_text(case when jsonb_typeof(to_jsonb(c.learning_objectives))='array' then to_jsonb(c.learning_objectives) else '[]'::jsonb end) with ordinality o(value,n) where o.n<=12)
  )) into meta from public.learning_contents c where c.id=target and c.owner_id=grant_owner;
  if not found then raise sqlstate 'PT401' using message='invalid_link'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('title',pyclass_ai_private.ai_context_clean(u.title,160),'lessons',(
    select coalesce(jsonb_agg(jsonb_build_object(
      'lesson_ref',l.id,'title',pyclass_ai_private.ai_context_clean(l.title,160),'items',(
        select coalesce(jsonb_agg(jsonb_build_object('title',pyclass_ai_private.ai_context_clean(m.title,160),'kind',m.type)
          order by m.position,m.id),'[]'::jsonb) from public.content_items m where m.lesson_id=l.id
      )) order by l.position,l.id),'[]'::jsonb) from public.content_lessons l where l.unit_id=u.id
  )) order by u.position,u.id),'[]'::jsonb)
  into units from public.content_units u join public.learning_contents c on c.id=u.content_id where u.content_id=target and c.owner_id=grant_owner;
  if octet_length(units::text) > 125*1024 then raise sqlstate 'PT413' using message='outline_oversize'; end if;
  return base || jsonb_build_object('lesson_context_allowed',true,'content_title',meta->>'title','content_profile',meta,'outline',units);
end;
$$;

create function public.pyclass_ai_content_link_lesson_context(p_session text,p_lesson_ref uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare g pyclass_ai_private.content_link_grants%rowtype; lesson public.content_lessons%rowtype;
  mat jsonb; body_excerpt text;
begin
  if p_session is null or p_session !~ '^pcs_[a-f0-9]{64}$' then raise sqlstate 'PT401' using message='invalid_session'; end if;
  select * into g from pyclass_ai_private.content_link_grants g0
    where g0.session_hash=sha256(convert_to(p_session,'UTF8')) and g0.session_expires_at>now()
    and g0.revoked_at is null and g0.redeemed_at is not null and g0.allow_lesson_context for update;
  if not found then raise sqlstate 'PT401' using message='invalid_session'; end if;
  select l.* into lesson from public.content_lessons l
    join public.content_units u on u.id=l.unit_id
    join public.learning_contents c on c.id=u.content_id
    where l.id=p_lesson_ref and c.id=g.content_id and c.owner_id=g.owner_id;
  if not found then raise sqlstate 'PT404' using message='lesson_not_found'; end if;
  if not exists (select 1 from pyclass_ai_private.content_link_reads r where r.grant_id=g.id and r.lesson_id=lesson.id) then
    if (select count(*) from pyclass_ai_private.content_link_reads r where r.grant_id=g.id) >= 15
    then raise sqlstate 'PT429' using message='reading_limit'; end if;
    insert into pyclass_ai_private.content_link_reads(grant_id,lesson_id) values(g.id,lesson.id);
  end if;
  body_excerpt := pyclass_ai_private.ai_context_excerpt(lesson.document_json,6000);
  select coalesce(jsonb_agg(jsonb_build_object('title',pyclass_ai_private.ai_context_clean(m.title,160),'kind',m.type,
    'excerpt',pyclass_ai_private.ai_context_excerpt(m.content->'document_json',2200))
    order by m.position,m.id),'[]'::jsonb) into mat
  from (select i.* from public.content_items i where i.lesson_id=lesson.id order by i.position,i.id limit 12) m;
  return jsonb_build_object('lesson_ref',lesson.id,'title',pyclass_ai_private.ai_context_clean(lesson.title,160),
    'description',pyclass_ai_private.ai_context_clean(lesson.description,800),'lesson_excerpt',body_excerpt,
    'items',mat,'excerpt_only',true);
end;
$$;

revoke all on function public.pyclass_ai_content_link_create_context(uuid),
  public.pyclass_ai_content_link_redeem_context(text),public.pyclass_ai_content_link_lesson_context(text,uuid)
from public, anon, authenticated;
grant execute on function public.pyclass_ai_content_link_create_context(uuid) to authenticated;
grant execute on function public.pyclass_ai_content_link_redeem_context(text),
  public.pyclass_ai_content_link_lesson_context(text,uuid) to anon;


-- Mixed proposals remain review-only. Target references never grant rights by themselves.
create function pyclass_ai_private.validate_context_proposal(p jsonb)
returns void language plpgsql immutable set search_path = '' as $$
declare g jsonb; i jsonb; n int := 0;
begin
  if octet_length(p::text)>96000 then raise sqlstate 'PT413' using message='oversize'; end if;
  perform pyclass_ai_private.check_object(p,array['title','units','add_to_lessons'],'proposal');
  perform pyclass_ai_private.check_text(p->'title',160,'title');
  if not (p ?| array['units','add_to_lessons']) then raise sqlstate 'PT422' using message='proposal'; end if;
  if p ? 'units' then perform pyclass_ai_private.validate_link_proposal(p - 'add_to_lessons'); end if;
  if not (p ? 'add_to_lessons') then return; end if;
  if jsonb_typeof(p->'add_to_lessons') is distinct from 'array' then raise sqlstate 'PT422' using message='add_to_lessons'; end if;
  if jsonb_array_length(p->'add_to_lessons') not between 1 and 8 then raise sqlstate 'PT422' using message='add_to_lessons'; end if;
  for g in select value from jsonb_array_elements(p->'add_to_lessons') loop
    perform pyclass_ai_private.check_object(g,array['lesson_ref','items'],'lesson');
    if coalesce(g->>'lesson_ref','') !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' then
      raise sqlstate 'PT422' using message='lesson_ref';
    end if;
    if jsonb_typeof(g->'items') is distinct from 'array' then raise sqlstate 'PT422' using message='lesson.items'; end if;
    if jsonb_array_length(g->'items') not between 1 and 6 then raise sqlstate 'PT422' using message='lesson.items'; end if;
    for i in select value from jsonb_array_elements(g->'items') loop
      n := n+1;
      perform pyclass_ai_private.check_object(i,array['title','kind','text'],'item');
      perform pyclass_ai_private.check_text(i->'title',160,'item.title');
      perform pyclass_ai_private.check_text(i->'text',14000,'item.text');
      if coalesce(i->>'kind','') not in ('material','example','exercise','assignment') then
        raise sqlstate 'PT422' using message='item.kind';
      end if;
    end loop;
    if exists(select 1 from jsonb_array_elements(g->'items') x
       group by lower(regexp_replace(btrim(x->>'title'),'[[:space:]]+',' ','g')) having count(*)>1) then
      raise sqlstate 'PT422' using message='duplicate_item';
    end if;
  end loop;
  if n>24 or exists(select 1 from jsonb_array_elements(p->'add_to_lessons') x group by x->>'lesson_ref' having count(*)>1)
  then raise sqlstate 'PT422' using message='add_to_lessons'; end if;
end;
$$;

create or replace function public.pyclass_ai_content_link_read(p_content_id uuid,p_proposal_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare raw jsonb; enriched jsonb;
begin
  select d.payload into raw from pyclass_ai_private.content_link_proposals d
  join public.learning_contents c on c.id=d.content_id and c.owner_id=d.owner_id
  where d.id=p_proposal_id and d.content_id=p_content_id and d.owner_id=auth.uid() and d.discarded_at is null;
  if not found or not(raw ? 'add_to_lessons') then return raw; end if;
  select jsonb_agg(x.value || jsonb_build_object('lesson_title',coalesce((
    select l.title from public.content_lessons l join public.content_units u on u.id=l.unit_id
    where l.id=(x.value->>'lesson_ref')::uuid and u.content_id=p_content_id
  ),'Lección ya no disponible')) order by x.n)
  into enriched from jsonb_array_elements(raw->'add_to_lessons') with ordinality x(value,n);
  return raw || jsonb_build_object('add_to_lessons',enriched);
end;
$$;

create function public.pyclass_ai_content_link_submit_context(p_session text, p_proposal jsonb)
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
  perform pyclass_ai_private.validate_context_proposal(p_proposal);
  if p_proposal ? 'add_to_lessons' then
    if not g.allow_lesson_context then raise sqlstate 'PT401' using message='invalid_session'; end if;
    if exists (select 1 from jsonb_array_elements(p_proposal->'add_to_lessons') proposed
      where not exists (select 1 from public.content_lessons l join public.content_units u on u.id=l.unit_id
        where l.id=(proposed->>'lesson_ref')::uuid and u.content_id=g.content_id)) then
      raise sqlstate 'PT404' using message='lesson_not_found';
    end if;
  end if;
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

create or replace function public.pyclass_ai_content_link_apply(p_content_id uuid,p_proposal_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); d pyclass_ai_private.content_link_proposals%rowtype;
  c public.learning_contents%rowtype; u jsonb; l jsonb; m jsonb; doc jsonb;
  unit_id uuid; lesson_id uuid; iu int; il int; im int; start_pos int; add_group jsonb; appended int := 0;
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
  perform pyclass_ai_private.validate_context_proposal(d.payload);
  if exists(select 1 from public.content_units u0, jsonb_array_elements(coalesce(d.payload->'units','[]'::jsonb)) added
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
  for add_group in select value from jsonb_array_elements(coalesce(d.payload->'add_to_lessons','[]'::jsonb)) loop
    select l.id into lesson_id from public.content_lessons l join public.content_units u on u.id=l.unit_id
      where l.id=(add_group->>'lesson_ref')::uuid and u.content_id=c.id for update of l;
    if not found then raise sqlstate 'PT409' using message='lesson_changed'; end if;
    if exists(select 1 from public.content_items i, jsonb_array_elements(add_group->'items') proposed
      where i.lesson_id=(add_group->>'lesson_ref')::uuid and lower(regexp_replace(btrim(i.title),'[[:space:]]+',' ','g'))=
        lower(regexp_replace(btrim(proposed->>'title'),'[[:space:]]+',' ','g'))) then
      raise sqlstate 'PT409' using message='duplicate_item';
    end if;
    select coalesce(max(i.position),-1)+1 into im from public.content_items i where i.lesson_id=(add_group->>'lesson_ref')::uuid;
    for m in select value from jsonb_array_elements(add_group->'items') loop
        select jsonb_agg(jsonb_build_object('id',gen_random_uuid(),'type','paragraph','props','{}'::jsonb,
          'content',case when line.value='' then '[]'::jsonb else
          jsonb_build_array(jsonb_build_object('type','text','text',line.value,'styles','{}'::jsonb)) end,
          'children','[]'::jsonb) order by line.n)
        into doc from regexp_split_to_table(m->>'text', E'\\r?\\n') with ordinality as line(value,n);
        insert into public.content_items(lesson_id,type,title,position,content)
        values(lesson_id,m->>'kind',m->>'title',im,jsonb_build_object('document_json',doc,'document_version',1));
      im := im + 1;
      appended := appended + 1;
    end loop;
  end loop;
  update pyclass_ai_private.content_link_proposals set applied_at=now() where id=d.id;
  return jsonb_build_object('applied',true,'replayed',false,'units_added',iu-start_pos,'items_added',appended);
end;
$$;


revoke all on function public.pyclass_ai_content_link_submit_context(text,jsonb) from public,anon,authenticated;
grant execute on function public.pyclass_ai_content_link_submit_context(text,jsonb) to anon;

commit;
