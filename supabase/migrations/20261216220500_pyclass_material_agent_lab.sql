-- Additive, shipped dark: no budget configuration, no activation and no scheduled tasks.
begin;
-- Local candidate only. Do not apply to hosted databases.
create table pyclass_ai_private.agent_lab_previews (
  id uuid primary key default gen_random_uuid(),
  content_id uuid not null references public.learning_contents(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  revision text not null check (revision ~ '^[a-f0-9]{64}$'),
  payload jsonb not null,
  expires_at timestamptz not null default (clock_timestamp() + interval '15 minutes'),
  source_approval_id uuid,
  proposal_id uuid unique references pyclass_ai_private.content_link_proposals(id)
);
create index agent_lab_preview_scope on pyclass_ai_private.agent_lab_previews (owner_id,content_id,expires_at);
alter table pyclass_ai_private.agent_lab_previews enable row level security;
revoke all on pyclass_ai_private.agent_lab_previews from public,anon,authenticated,service_role;

alter table pyclass_ai_private.content_link_proposals
  add column agent_lab_preview_id uuid unique,
  drop constraint content_link_proposal_single_source,
  add constraint content_link_proposal_single_source
    check (num_nonnulls(grant_id,paste_key,agent_lab_preview_id)=1);

-- Revision attests to the exact bounded curriculum index provided to generation, not lesson bodies.
create function pyclass_ai_private.agent_lab_material_context(p_content_id uuid,p_actor uuid,p_lock boolean)
returns jsonb language plpgsql set search_path='' as $$
declare nam text; context jsonb;
begin
  if p_lock then
    select c.title into nam from public.learning_contents c
      where c.id=p_content_id and c.owner_id=p_actor and c.visibility='private' and c.status='draft' for update;
    if not found then raise sqlstate 'PT404' using message='not_found'; end if;
    -- Lock parents first; FK writers of new entries wait, and edits to existing titles serialize.
    perform u.id from public.content_units u where u.content_id=p_content_id order by u.id for update;
    perform l.id from public.content_lessons l join public.content_units u on u.id=l.unit_id
      where u.content_id=p_content_id order by l.id for update of l;
  else
    select c.title into nam from public.learning_contents c
      where c.id=p_content_id and c.owner_id=p_actor and c.visibility='private' and c.status='draft';
    if not found then raise sqlstate 'PT404' using message='not_found'; end if;
  end if;
  select jsonb_build_object('title',left(nam,160),'headings',coalesce(jsonb_agg(x.obj order by x.u,x.uid,x.l,x.lid),'[]'::jsonb))
    into context from (
      select u.position u,u.id uid,coalesce(l.position,-2147483648) l,coalesce(l.id,u.id) lid,
        jsonb_build_object('unit_id',u.id,'lesson_id',l.id,'label',left(coalesce(l.title,u.title),160)) obj
      from public.content_units u left join public.content_lessons l on l.unit_id=u.id
      where u.content_id=p_content_id
      order by 1,2,3,4 limit 12
    ) x;
  return context || jsonb_build_object('revision',encode(sha256(convert_to(context::text,'UTF8')),'hex'));
end;
$$;
revoke all on function pyclass_ai_private.agent_lab_material_context(uuid,uuid,boolean) from public,anon,authenticated,service_role;

create function public.pyclass_agent_lab_read_context(p_content_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise sqlstate 'PT401' using message='no_session'; end if;
  return pyclass_ai_private.agent_lab_material_context(p_content_id,auth.uid(),false);
end;
$$;

-- Only a backend that authenticated the actor and vetted provider output can stage a preview.
create function public.pyclass_agent_lab_stage_preview(p_content_id uuid,p_actor uuid,p_revision text,p_proposal jsonb,p_source_approval_id uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare preview uuid; observed jsonb;
begin
  observed:=pyclass_ai_private.agent_lab_material_context(p_content_id,p_actor,true);
  if p_revision is distinct from observed->>'revision' then
    raise sqlstate 'PT409' using message='material_changed';
  end if;
  perform pyclass_ai_private.agent_lab_assert_source(p_content_id,p_actor,p_source_approval_id,p_revision);
  if p_proposal is null then raise sqlstate 'PT422' using message='proposal'; end if;
  perform pyclass_ai_private.validate_link_proposal(p_proposal);
  delete from pyclass_ai_private.agent_lab_previews
   where content_id=p_content_id and owner_id=p_actor and expires_at<=clock_timestamp();
  if (select count(*) from pyclass_ai_private.agent_lab_previews
      where owner_id=p_actor and content_id=p_content_id) >= 5 then
    raise sqlstate 'PT429' using message='preview_limit';
  end if;
  insert into pyclass_ai_private.agent_lab_previews(content_id,owner_id,revision,payload,source_approval_id)
    values(p_content_id,p_actor,p_revision,p_proposal,p_source_approval_id) returning id into preview;
  return preview;
end;
$$;

-- The confirmation call saves only a previously staged server payload. No apply/publish operation.
create function public.pyclass_agent_lab_confirm_preview(p_content_id uuid,p_review_id uuid,p_revision text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); observed jsonb; entry pyclass_ai_private.agent_lab_previews%rowtype; saved uuid;
begin
  if actor is null then raise sqlstate 'PT401' using message='no_session'; end if;
  observed:=pyclass_ai_private.agent_lab_material_context(p_content_id,actor,true);
  select * into entry from pyclass_ai_private.agent_lab_previews a
    where a.id=p_review_id and a.content_id=p_content_id and a.owner_id=actor
      and a.expires_at>clock_timestamp() for update;
  if not found then raise sqlstate 'PT404' using message='not_found'; end if;
  if p_revision is distinct from entry.revision then
    raise sqlstate 'PT409' using message='material_changed';
  end if;
  if entry.proposal_id is not null then return jsonb_build_object('proposal_id',entry.proposal_id,'replayed',true); end if;
  if entry.revision is distinct from observed->>'revision' then
    raise sqlstate 'PT409' using message='material_changed';
  end if;
  perform pyclass_ai_private.agent_lab_assert_source(p_content_id,actor,entry.source_approval_id,p_revision);
  if (select count(*) from pyclass_ai_private.content_link_proposals d where d.content_id=p_content_id and d.owner_id=actor
      and d.applied_at is null and d.discarded_at is null)>=15 then
    raise sqlstate 'PT429' using message='proposal_quota';
  end if;
  insert into pyclass_ai_private.content_link_proposals(agent_lab_preview_id,content_id,owner_id,payload)
    values(entry.id,p_content_id,actor,entry.payload) returning id into saved;
  update pyclass_ai_private.agent_lab_previews set proposal_id=saved where id=entry.id;
  return jsonb_build_object('proposal_id',saved,'replayed',false);
end;
$$;
revoke all on function public.pyclass_agent_lab_read_context(uuid),
 public.pyclass_agent_lab_confirm_preview(uuid,uuid,text),
 public.pyclass_agent_lab_stage_preview(uuid,uuid,text,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.pyclass_agent_lab_read_context(uuid),public.pyclass_agent_lab_confirm_preview(uuid,uuid,text) to authenticated;
grant execute on function public.pyclass_agent_lab_stage_preview(uuid,uuid,text,jsonb,uuid) to service_role;

-- Local candidate: serial reservation ledger. No hosted migration or provider activation.
create table pyclass_ai_private.agent_lab_budget (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false,
  free_confirmed_until timestamptz,
  key_fingerprint text check(key_fingerprint ~ '^[a-f0-9]{64}$'),
  model text,
  minute_calls integer not null check(minute_calls between 1 and 60),
  day_calls integer not null check(day_calls between 1 and 1000),
  minute_tokens integer not null check(minute_tokens between 1 and 1000000),
  day_tokens integer not null check(day_tokens between 1 and 50000000),
  actor_day_calls integer not null check(actor_day_calls between 1 and 100)
);
create table pyclass_ai_private.agent_lab_reservations (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null,
  content_id uuid not null,
  fingerprint text not null,
  model text not null,
  reserved_at timestamptz not null,
  estimated_tokens integer not null check(estimated_tokens>0),
  claimed_at timestamptz
);
create index agent_lab_reservations_time on pyclass_ai_private.agent_lab_reservations ((coalesce(claimed_at,reserved_at)));
alter table pyclass_ai_private.agent_lab_budget enable row level security;
alter table pyclass_ai_private.agent_lab_reservations enable row level security;
revoke all on pyclass_ai_private.agent_lab_budget,pyclass_ai_private.agent_lab_reservations
 from public,anon,authenticated,service_role;

-- Keep a full rolling 24h and 60s budget; no refund on timeout, truncation or crash.
create function public.pyclass_agent_lab_budget_reserve(
 p_actor uuid,p_content uuid,p_key text,p_model text,p_estimated_tokens integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare cfg pyclass_ai_private.agent_lab_budget%rowtype; ts timestamptz; until_day timestamptz; until_min timestamptz;
  n_day bigint; n_min bigint; n_actor bigint; t_day bigint; t_min bigint; out_id uuid;
begin
  if p_estimated_tokens is null or p_estimated_tokens<1 or p_estimated_tokens>1000000 then
    raise sqlstate 'PT422' using message='budget_input';
  end if;
  select * into cfg from pyclass_ai_private.agent_lab_budget where singleton for update;
  ts:=clock_timestamp();
  if not found or not cfg.enabled or cfg.free_confirmed_until is null or cfg.free_confirmed_until<=ts
      or cfg.key_fingerprint is null or cfg.key_fingerprint is distinct from p_key
      or cfg.model is null or cfg.model is distinct from p_model then
    raise sqlstate 'PT503' using message='free_plan_unconfirmed';
  end if;
  if not exists(select 1 from public.learning_contents c where id=p_content and owner_id=p_actor
      and visibility='private' and status='draft') then
    raise sqlstate 'PT404' using message='not_found';
  end if;
  until_day:=ts-interval '24 hours'; until_min:=ts-interval '60 seconds';
  select count(*), count(*) filter(where coalesce(claimed_at,reserved_at)>until_min), count(*) filter(where actor_id=p_actor),
    coalesce(sum(estimated_tokens),0),coalesce(sum(estimated_tokens) filter(where coalesce(claimed_at,reserved_at)>until_min),0)
    into n_day,n_min,n_actor,t_day,t_min
    from pyclass_ai_private.agent_lab_reservations where coalesce(claimed_at,reserved_at)>until_day;
  if n_day>=cfg.day_calls or n_min>=cfg.minute_calls or n_actor>=cfg.actor_day_calls or
    t_day+p_estimated_tokens>cfg.day_tokens or t_min+p_estimated_tokens>cfg.minute_tokens then
    raise sqlstate 'PT429' using message='free_budget_exhausted';
  end if;
  delete from pyclass_ai_private.agent_lab_reservations where coalesce(claimed_at,reserved_at)<=until_day;
  insert into pyclass_ai_private.agent_lab_reservations(actor_id,content_id,fingerprint,model,reserved_at,estimated_tokens)
    values(p_actor,p_content,p_key,p_model,ts,p_estimated_tokens) returning id into out_id;
  return out_id;
end; $$;

create function public.pyclass_agent_lab_budget_claim(
 p_id uuid,p_actor uuid,p_content uuid,p_key text,p_model text)
returns boolean language plpgsql security definer set search_path='' as $$
declare cfg pyclass_ai_private.agent_lab_budget%rowtype; ts timestamptz;
begin
  select * into cfg from pyclass_ai_private.agent_lab_budget where singleton for update;
  ts:=clock_timestamp();
  if not found or not cfg.enabled or cfg.free_confirmed_until is null or cfg.free_confirmed_until<=ts
     or cfg.key_fingerprint is null or cfg.key_fingerprint is distinct from p_key
     or cfg.model is null or cfg.model is distinct from p_model then
    return false;
  end if;
  if not exists(select 1 from public.learning_contents c where id=p_content and owner_id=p_actor
      and visibility='private' and status='draft') then return false; end if;
  update pyclass_ai_private.agent_lab_reservations set claimed_at=ts
    where id=p_id and actor_id=p_actor and content_id=p_content and fingerprint=p_key and model=p_model
      and claimed_at is null and reserved_at > ts-interval '30 seconds';
  return found;
end; $$;
revoke all on function public.pyclass_agent_lab_budget_reserve(uuid,uuid,text,text,integer),
 public.pyclass_agent_lab_budget_claim(uuid,uuid,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.pyclass_agent_lab_budget_reserve(uuid,uuid,text,text,integer),
 public.pyclass_agent_lab_budget_claim(uuid,uuid,uuid,text,text) to service_role;
create function public.pyclass_agent_lab_budget_ready(p_key text,p_model text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from pyclass_ai_private.agent_lab_budget
    where singleton and enabled and free_confirmed_until>now()
      and key_fingerprint=p_key and model=p_model);
$$;
revoke all on function public.pyclass_agent_lab_budget_ready(text,text) from public,anon,authenticated,service_role;
grant execute on function public.pyclass_agent_lab_budget_ready(text,text) to service_role;

-- Local rollout rehearsal only. Retain the existing three proposal sources and their existing API shapes.
create function pyclass_ai_private.serialize_pending_proposals()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.applied_at is not null or new.discarded_at is not null then return new; end if;
  -- With Agent Lab dark, retain the exact legacy insertion path for paste and external links.
  if new.agent_lab_preview_id is null and not exists(
    select 1 from pyclass_ai_private.agent_lab_budget where singleton and enabled
      and key_fingerprint is not null and model is not null and free_confirmed_until>clock_timestamp()
  ) then return new; end if;
  -- Existing external-link writers can be holding a grant lock; don't wait for a second lock
  -- while another path is holding the content row. A busy writer can retry.
  if not pg_try_advisory_xact_lock(40721,hashtext(new.content_id::text)) then
    raise sqlstate 'PT409' using message='proposal_queue_busy';
  end if;
  if current_setting('transaction_isolation') <> 'read committed' then
    raise sqlstate 'PT409' using message='proposal_retry_isolation';
  end if;
  if (select count(*) from pyclass_ai_private.content_link_proposals d
      where d.content_id=new.content_id and d.applied_at is null and d.discarded_at is null)>=15 then
    raise sqlstate 'PT429' using message='proposal_quota';
  end if;
  return new;
end;
$$;
revoke all on function pyclass_ai_private.serialize_pending_proposals() from public,anon,authenticated,service_role;
create trigger pyclass_ai_serialize_pending_proposals
 before insert on pyclass_ai_private.content_link_proposals for each row
 execute function pyclass_ai_private.serialize_pending_proposals();

-- DB pause also blocks stale tabs and completed model calls that haven't saved a proposal.
-- Preserve existing queue reads and the teacher's normal review/import once saved.
create function pyclass_ai_private.check_agent_lab_write_enabled()
returns void language plpgsql set search_path='' as $$
declare allowed boolean;
begin
  select enabled and key_fingerprint is not null and model is not null and coalesce(free_confirmed_until>clock_timestamp(),false)
    into allowed from pyclass_ai_private.agent_lab_budget where singleton for share;
  if allowed is distinct from true then raise sqlstate 'PT503' using message='agent_lab_paused'; end if;
end;
$$;
revoke all on function pyclass_ai_private.check_agent_lab_write_enabled() from public,anon,authenticated,service_role;
create function pyclass_ai_private.check_agent_lab_write_on_row()
returns trigger language plpgsql set search_path='' as $$
begin
  perform pyclass_ai_private.check_agent_lab_write_enabled();
  return new;
end;
$$;
revoke all on function pyclass_ai_private.check_agent_lab_write_on_row() from public,anon,authenticated,service_role;
create trigger pyclass_ai_agent_lab_before_stage
  before insert on pyclass_ai_private.agent_lab_previews
  for each row execute function pyclass_ai_private.check_agent_lab_write_on_row();
create trigger pyclass_ai_agent_lab_before_save
  before insert on pyclass_ai_private.content_link_proposals
  for each row when(new.agent_lab_preview_id is not null)
  execute function pyclass_ai_private.check_agent_lab_write_on_row();

create index agent_lab_preview_expiration on pyclass_ai_private.agent_lab_previews(expires_at,id);
create function public.pyclass_agent_lab_prune_expired(p_limit integer default 100)
returns integer language plpgsql security definer set search_path='' as $$
declare deleted integer;
begin
  if p_limit is null or p_limit not between 1 and 250 then raise sqlstate 'PT422' using message='batch_size'; end if;
  with batch as (
    select id from pyclass_ai_private.agent_lab_previews
      where expires_at<=clock_timestamp() order by expires_at,id limit p_limit for update skip locked
  )
  delete from pyclass_ai_private.agent_lab_previews p using batch b where p.id=b.id;
  get diagnostics deleted=row_count;
  return deleted;
end;
$$;
revoke all on function public.pyclass_agent_lab_prune_expired(integer) from public,anon,authenticated,service_role;
grant execute on function public.pyclass_agent_lab_prune_expired(integer) to service_role;

-- Local-only source approval. References are existing owned plain curriculum text;
-- never accept an alternate course, student records, provider URLs or browser-supplied authority.
create table pyclass_ai_private.agent_lab_source_approvals(
 id uuid primary key default gen_random_uuid(),
 content_id uuid not null references public.learning_contents(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade,
 item_id uuid not null,
 curriculum_revision text not null,
 source_revision text not null,
 expires_at timestamptz not null default (clock_timestamp()+interval '15 minutes'),
 revoked_at timestamptz
);
create index agent_lab_source_expiration on pyclass_ai_private.agent_lab_source_approvals(expires_at,id);
create unique index agent_lab_one_active_source
 on pyclass_ai_private.agent_lab_source_approvals(content_id,owner_id) where revoked_at is null;
alter table pyclass_ai_private.agent_lab_source_approvals enable row level security;
revoke all on pyclass_ai_private.agent_lab_source_approvals from public,anon,authenticated,service_role;

create function pyclass_ai_private.agent_lab_source_text(p_content uuid,p_item uuid)
returns jsonb language plpgsql set search_path='' as $$
declare r record; txt text; nam text; packet jsonb;
begin
 select i.title,i.content into r from public.content_items i
   join public.content_lessons l on l.id=i.lesson_id
   join public.content_units u on u.id=l.unit_id
   where u.content_id=p_content and i.id=p_item and i.type in ('material','example')
   for share of i,l,u;
 if not found or jsonb_typeof(r.content) is distinct from 'object' or
    (r.content-'body') <> '{}'::jsonb or jsonb_typeof(r.content->'body') is distinct from 'string' then
   raise sqlstate 'PT404' using message='source_not_available';
 end if;
 txt:=btrim(r.content->>'body'); nam:=btrim(r.title);
 if char_length(txt) not between 20 and 1200 or char_length(nam) not between 1 and 100
    or (nam||' '||txt) ~* '(https?:|www[.]|[[:alnum:]._%+-]+@[[:alnum:].-]+[.][[:alpha:]]{2,}|<[^>]+>|(data|blob):)' then
   raise sqlstate 'PT422' using message='source_not_plain_curriculum';
 end if;
 packet:=jsonb_build_object('id',p_item,'label',nam,'excerpt',txt);
 return packet || jsonb_build_object('revision',encode(sha256(convert_to(packet::text,'UTF8')),'hex'));
end;$$;

create function pyclass_ai_private.agent_lab_assert_source(p_content uuid,p_actor uuid,p_approval uuid,p_revision text)
returns jsonb language plpgsql set search_path='' as $$
declare a pyclass_ai_private.agent_lab_source_approvals%rowtype; p jsonb;
begin
 if p_approval is null then return null; end if;
 select * into a from pyclass_ai_private.agent_lab_source_approvals
   where id=p_approval and content_id=p_content and owner_id=p_actor and revoked_at is null
   and expires_at>clock_timestamp() for share;
 if not found then raise sqlstate 'PT409' using message='source_approval_expired'; end if;
 if p_revision is distinct from a.curriculum_revision then
   raise sqlstate 'PT409' using message='source_version_changed';
 end if;
 p:=pyclass_ai_private.agent_lab_source_text(p_content,a.item_id);
 if a.source_revision is distinct from p->>'revision' then
   raise sqlstate 'PT409' using message='source_version_changed';
 end if;
 return p-'revision';
end;$$;
revoke all on function pyclass_ai_private.agent_lab_source_text(uuid,uuid),
 pyclass_ai_private.agent_lab_assert_source(uuid,uuid,uuid,text) from public,anon,authenticated,service_role;

create function public.pyclass_agent_lab_reference_options(p_content_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); ctx jsonb;
begin
 if a is null then raise sqlstate 'PT401' using message='no_session'; end if;
 perform pyclass_ai_private.check_agent_lab_write_enabled();
 ctx:=pyclass_ai_private.agent_lab_material_context(p_content_id,a,false);
 return jsonb_build_object('revision',ctx->>'revision','items',coalesce((
   select jsonb_agg(jsonb_build_object('id',s.id,'label',s.title) order by s.up,s.lp,s.ip,s.id)
   from (select i.id,left(i.title,100) title,u.position up,l.position lp,i.position ip
      from public.content_items i join public.content_lessons l on l.id=i.lesson_id
      join public.content_units u on u.id=l.unit_id
      where u.content_id=p_content_id and i.type in ('material','example')
        and jsonb_typeof(i.content->'body')='string' and (i.content-'body')='{}'::jsonb
        and char_length(btrim(i.content->>'body')) between 20 and 1200
        and char_length(btrim(i.title)) between 1 and 100
        and (i.title||' '||(i.content->>'body')) !~* '(https?:|www[.]|[[:alnum:]._%+-]+@[[:alnum:].-]+[.][[:alpha:]]{2,}|<[^>]+>|(data|blob):)'
      order by 3,4,5,1 limit 12) s
 ),'[]'::jsonb));
end;$$;

create function public.pyclass_agent_lab_approve_reference(p_content_id uuid,p_item_id uuid,p_revision text,p_confirm boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); ctx jsonb; p jsonb; outid uuid;
begin
 if a is null then raise sqlstate 'PT401' using message='no_session'; end if;
 perform pyclass_ai_private.check_agent_lab_write_enabled();
 if p_confirm is distinct from true then raise sqlstate 'PT422' using message='confirmation_required'; end if;
 ctx:=pyclass_ai_private.agent_lab_material_context(p_content_id,a,true);
 if p_revision is distinct from ctx->>'revision' then raise sqlstate 'PT409' using message='material_changed'; end if;
 p:=pyclass_ai_private.agent_lab_source_text(p_content_id,p_item_id);
 update pyclass_ai_private.agent_lab_source_approvals set revoked_at=clock_timestamp()
   where content_id=p_content_id and owner_id=a and revoked_at is null;
 insert into pyclass_ai_private.agent_lab_source_approvals(content_id,owner_id,item_id,curriculum_revision,source_revision)
 values(p_content_id,a,p_item_id,p_revision,p->>'revision') returning id into outid;
 return outid;
end;$$;

create function public.pyclass_agent_lab_revoke_reference(p_content_id uuid,p_approval_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid();
begin
 if a is null then raise sqlstate 'PT401' using message='no_session'; end if;
 update pyclass_ai_private.agent_lab_source_approvals set revoked_at=clock_timestamp()
   where id=p_approval_id and content_id=p_content_id and owner_id=a and revoked_at is null;
 return found;
end;$$;

create function public.pyclass_agent_lab_read_reference(p_content_id uuid,p_approval_id uuid,p_revision text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); ctx jsonb;
begin
 if a is null then raise sqlstate 'PT401' using message='no_session'; end if;
 perform pyclass_ai_private.check_agent_lab_write_enabled();
 ctx:=pyclass_ai_private.agent_lab_material_context(p_content_id,a,true);
 if p_revision is distinct from ctx->>'revision' then raise sqlstate 'PT409' using message='material_changed'; end if;
 return pyclass_ai_private.agent_lab_assert_source(p_content_id,a,p_approval_id,p_revision);
end;$$;

revoke all on function public.pyclass_agent_lab_reference_options(uuid),
 public.pyclass_agent_lab_approve_reference(uuid,uuid,text,boolean),
 public.pyclass_agent_lab_revoke_reference(uuid,uuid),
 public.pyclass_agent_lab_read_reference(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.pyclass_agent_lab_reference_options(uuid),
 public.pyclass_agent_lab_approve_reference(uuid,uuid,text,boolean),
 public.pyclass_agent_lab_revoke_reference(uuid,uuid),
 public.pyclass_agent_lab_read_reference(uuid,uuid,text) to authenticated;

-- Explicit bounded maintenance only; no cron/job is enabled by this migration.
create function public.pyclass_agent_lab_prune_expired_references(p_limit integer default 100)
returns integer language plpgsql security definer set search_path='' as $$
declare deleted integer;
begin
 if p_limit is null or p_limit not between 1 and 250 then raise sqlstate 'PT422' using message='batch_size'; end if;
 with batch as (
   select id from pyclass_ai_private.agent_lab_source_approvals
     where expires_at<=clock_timestamp() order by expires_at,id limit p_limit for update skip locked
 )
 delete from pyclass_ai_private.agent_lab_source_approvals a using batch b where a.id=b.id;
 get diagnostics deleted=row_count;
 return deleted;
end;
$$;
revoke all on function public.pyclass_agent_lab_prune_expired_references(integer) from public,anon,authenticated,service_role;
grant execute on function public.pyclass_agent_lab_prune_expired_references(integer) to service_role;
commit;
