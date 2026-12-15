begin;
alter table pyclass_ai_private.content_link_proposals
  alter column grant_id drop not null,
  add column paste_key uuid,
  add constraint content_link_proposal_single_source
    check ((grant_id is null) <> (paste_key is null));
create unique index pyclass_ai_content_paste_requests
  on pyclass_ai_private.content_link_proposals(content_id,owner_id,paste_key)
  where paste_key is not null;

-- First-party clipboard import. The signed-in user, not their model, calls this.
create function public.pyclass_ai_content_proposal_paste(p_content_id uuid,p_request_key uuid,p_proposal jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); current_proposal pyclass_ai_private.content_link_proposals%rowtype;
begin
  if uid is null then raise sqlstate 'PT401' using message='no_session'; end if;
  if p_request_key is null then raise sqlstate 'PT422' using message='paste_key'; end if;
  perform 1 from public.learning_contents c where c.id=p_content_id and c.owner_id=uid for update;
  if not found then raise sqlstate 'PT404' using message='not_found'; end if;
  perform pyclass_ai_private.validate_context_proposal(p_proposal);
  if exists (select 1 from jsonb_array_elements(coalesce(p_proposal->'add_to_lessons','[]'::jsonb)) j
    where not exists (select 1 from public.content_lessons l join public.content_units u on u.id=l.unit_id
      where l.id=(j->>'lesson_ref')::uuid and u.content_id=p_content_id)) then
    raise sqlstate 'PT404' using message='lesson_not_found';
  end if;
  select * into current_proposal from pyclass_ai_private.content_link_proposals d
    where d.content_id=p_content_id and d.owner_id=uid and d.paste_key=p_request_key;
  if found then
    if current_proposal.payload is distinct from p_proposal then
      raise sqlstate 'PT409' using message='paste_conflict';
    end if;
    return jsonb_build_object('proposal_id',current_proposal.id,'replayed',true);
  end if;
  if (select count(*) from pyclass_ai_private.content_link_proposals d where d.content_id=p_content_id
       and d.owner_id=uid and d.applied_at is null and d.discarded_at is null) >= 15 then
    raise sqlstate 'PT429' using message='proposal_quota';
  end if;
  insert into pyclass_ai_private.content_link_proposals(grant_id,paste_key,content_id,owner_id,payload)
  values(null,p_request_key,p_content_id,uid,p_proposal) returning * into current_proposal;
  return jsonb_build_object('proposal_id',current_proposal.id,'replayed',false);
end;
$$;
revoke all on function public.pyclass_ai_content_proposal_paste(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.pyclass_ai_content_proposal_paste(uuid,uuid,jsonb) to authenticated;
commit;
