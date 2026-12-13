begin;

create table public.admin_academic_edit_audit (
  id bigint generated always as identity primary key,
  actor_id uuid not null,
  target_kind text not null,
  target_id uuid not null,
  edited_fields text[] not null,
  edited_at timestamptz not null default now()
);
alter table public.admin_academic_edit_audit enable row level security;
revoke all on public.admin_academic_edit_audit from public, anon, authenticated;

-- A single narrow write path for existing resources. This does not grant
-- UPDATE on tables to users or change any owner, ACL, publication, grade or role.
create function public.admin_edit_academic_record(
  p_kind text,
  p_id uuid,
  p_expected jsonb,
  p_patch jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_fields text[];
  v_current jsonb;
  v_updated jsonb;
  v_key text;
  v_value jsonb;
begin
  if v_actor is null or not coalesce(public.is_super_admin(), false) then
    raise exception using errcode = '42501', message = 'Edición reservada a SuperAdmin';
  end if;

  if p_id is null or jsonb_typeof(p_patch) is distinct from 'object'
     or p_patch = '{}'::jsonb or jsonb_typeof(p_expected) is distinct from 'object'
     or octet_length(p_patch::text) > 1048576 or octet_length(p_expected::text) > 1048576
  then
    raise exception using errcode = '22023', message = 'Cambios inválidos';
  end if;

  v_fields := case p_kind
    when 'content' then array['title', 'description']
    when 'unit' then array['title', 'description']
    when 'lesson' then array['title', 'description', 'document']
    when 'item' then array['title', 'body', 'document']
    when 'block' then array['title', 'body', 'starterCode']
    when 'rubric' then array['title', 'description']
    when 'templateCriterion' then array['title', 'description']
    when 'templateLevel' then array['title', 'description']
    when 'activityCriterion' then array['title', 'description']
    when 'activityLevel' then array['title', 'description']
    else null end;
  if v_fields is null then
    raise exception using errcode = '22023', message = 'Tipo de recurso inválido';
  end if;

  for v_key, v_value in select * from jsonb_each(p_patch) loop
    if not v_key = any(v_fields) then
      raise exception using errcode = '22023', message = 'Ese campo no se puede cambiar';
    elsif v_key = 'document' then
      if jsonb_typeof(v_value) <> 'array' then
        raise exception using errcode = '22023', message = 'El documento debe tener bloques';
      end if;
    elsif jsonb_typeof(v_value) <> 'string' or
          (v_key = 'title' and (length(btrim(v_value #>> '{}')) not between 1 and 180)) or
          (v_key <> 'title' and length(v_value #>> '{}') > 32000)
    then
      raise exception using errcode = '22023', message = 'El texto no es válido o es demasiado largo';
    end if;
  end loop;

  case p_kind
    when 'content' then
      select jsonb_build_object('title', title, 'description', description) into v_current
      from public.learning_contents where id = p_id for update;
    when 'unit' then
      select jsonb_build_object('title', title, 'description', description) into v_current
      from public.content_units where id = p_id for update;
    when 'lesson' then
      select jsonb_build_object('title', title, 'description', description, 'document', document_json) into v_current
      from public.content_lessons where id = p_id for update;
    when 'item' then
      select jsonb_build_object('title', title, 'body', content->'body', 'document', content->'document_json') into v_current
      from public.content_items where id = p_id for update;
    when 'block' then
      select jsonb_build_object('title', title, 'body', content, 'starterCode', starter_code) into v_current
      from public.lesson_blocks where id = p_id for update;
    when 'rubric' then
      select jsonb_build_object('title', name, 'description', description) into v_current
      from public.rubric_templates where id = p_id for update;
    when 'templateCriterion' then
      select jsonb_build_object('title', name, 'description', description) into v_current
      from public.rubric_template_criteria where id = p_id for update;
    when 'templateLevel' then
      select jsonb_build_object('title', name, 'description', descriptor) into v_current
      from public.rubric_template_levels where id = p_id for update;
    when 'activityCriterion' then
      select jsonb_build_object('title', name, 'description', description) into v_current
      from public.activity_rubric_criteria where id = p_id for update;
    when 'activityLevel' then
      select jsonb_build_object('title', name, 'description', descriptor) into v_current
      from public.activity_rubric_levels where id = p_id for update;
  end case;

  if v_current is null then
    raise exception using errcode = 'P0002', message = 'No se encontró el recurso';
  end if;
  if v_current is distinct from p_expected then
    raise exception using errcode = '40001', message = 'El recurso cambió. Volvé a abrirlo antes de guardar';
  end if;

  case p_kind
    when 'content' then
      update public.learning_contents set
      title = case when p_patch ? 'title' then btrim(p_patch->>'title') else title end,
      description = case when p_patch ? 'description' then p_patch->>'description' else description end,
      updated_at = now()
      where id = p_id returning jsonb_build_object('title', title, 'description', description) into v_updated;
    when 'unit' then
      update public.content_units set
      title = case when p_patch ? 'title' then btrim(p_patch->>'title') else title end,
      description = case when p_patch ? 'description' then p_patch->>'description' else description end,
      updated_at = now()
      where id = p_id returning jsonb_build_object('title', title, 'description', description) into v_updated;
    when 'lesson' then
      update public.content_lessons set
      title = case when p_patch ? 'title' then btrim(p_patch->>'title') else title end,
      description = case when p_patch ? 'description' then p_patch->>'description' else description end,
      document_json = case when p_patch ? 'document' then p_patch->'document' else document_json end,
      document_version = document_version + case when p_patch ? 'document' then 1 else 0 end,
      updated_at = now()
      where id = p_id returning jsonb_build_object('title', title, 'description', description, 'document', document_json) into v_updated;
    when 'item' then
      update public.content_items set
      title = case when p_patch ? 'title' then btrim(p_patch->>'title') else title end,
      content = coalesce(content, '{}'::jsonb)
        || case when p_patch ? 'body' then jsonb_build_object('body', p_patch->'body') else '{}'::jsonb end
        || case when p_patch ? 'document' then jsonb_build_object('document_json', p_patch->'document', 'document_version', greatest(1, coalesce((content->>'document_version')::integer, 0)) + 1) else '{}'::jsonb end,
      updated_at = now()
      where id = p_id returning jsonb_build_object('title', title, 'body', content->'body', 'document', content->'document_json') into v_updated;
    when 'block' then
      update public.lesson_blocks set
      title = case when p_patch ? 'title' then btrim(p_patch->>'title') else title end,
      content = case when p_patch ? 'body' then p_patch->>'body' else content end,
      starter_code = case when p_patch ? 'starterCode' then p_patch->>'starterCode' else starter_code end,
      updated_at = now()
      where id = p_id returning jsonb_build_object('title', title, 'body', content, 'starterCode', starter_code) into v_updated;
    when 'rubric' then
      update public.rubric_templates set
      name = case when p_patch ? 'title' then btrim(p_patch->>'title') else name end,
      description = case when p_patch ? 'description' then p_patch->>'description' else description end,
      updated_at = now()
      where id = p_id returning jsonb_build_object('title', name, 'description', description) into v_updated;
    when 'templateCriterion' then
      update public.rubric_template_criteria set
      name = case when p_patch ? 'title' then btrim(p_patch->>'title') else name end,
      description = case when p_patch ? 'description' then p_patch->>'description' else description end
      where id = p_id returning jsonb_build_object('title', name, 'description', description) into v_updated;
    when 'templateLevel' then
      update public.rubric_template_levels set
      name = case when p_patch ? 'title' then btrim(p_patch->>'title') else name end,
      descriptor = case when p_patch ? 'description' then p_patch->>'description' else descriptor end
      where id = p_id returning jsonb_build_object('title', name, 'description', descriptor) into v_updated;
    when 'activityCriterion' then
      update public.activity_rubric_criteria set
      name = case when p_patch ? 'title' then btrim(p_patch->>'title') else name end,
      description = case when p_patch ? 'description' then p_patch->>'description' else description end
      where id = p_id returning jsonb_build_object('title', name, 'description', description) into v_updated;
    when 'activityLevel' then
      update public.activity_rubric_levels set
      name = case when p_patch ? 'title' then btrim(p_patch->>'title') else name end,
      descriptor = case when p_patch ? 'description' then p_patch->>'description' else descriptor end
      where id = p_id returning jsonb_build_object('title', name, 'description', descriptor) into v_updated;
  end case;

  insert into public.admin_academic_edit_audit(actor_id, target_kind, target_id, edited_fields)
  values (v_actor, p_kind, p_id, array(select jsonb_object_keys(p_patch) order by 1));

  return v_updated;
end;
$$;
revoke all on function public.admin_edit_academic_record(text,uuid,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.admin_edit_academic_record(text,uuid,jsonb,jsonb) to authenticated;

commit;
