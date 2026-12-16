-- Local QA only, loaded in the disposable database before opening PostgREST.
begin;

create function plan_lab.normalize_reading_doc(p_doc jsonb,p_depth integer,p_remaining integer)
returns table(normalized jsonb, remaining integer)
language plpgsql immutable set search_path='' as $$
declare
 b jsonb; n jsonb; props jsonb; styles jsonb; kids jsonb; runs jsonb; node_kind text; prop_level text;
 sub record; useful boolean;
begin
 if jsonb_typeof(p_doc) is distinct from 'array' then
   raise exception 'Reading document expected' using errcode='22023';
 end if;
 if p_depth>6 then
   raise exception 'Reading nesting unsupported' using errcode='22023';
 end if;
 normalized:='[]'::jsonb; remaining:=p_remaining;
 for b in select value from jsonb_array_elements(p_doc) loop
  remaining:=remaining-1;
  if remaining<0 or jsonb_typeof(b) is distinct from 'object'
     or (b-'id'-'type'-'props'-'children'-'content')<>'{}'::jsonb
     or (b ? 'id' and jsonb_typeof(b->'id') is distinct from 'string') then
    raise exception 'Unsupported reading block' using errcode='22023';
  end if;
  node_kind:=b->>'type';
  if node_kind is null or node_kind not in ('heading','paragraph','bulletListItem','numberedListItem','quote') then
    raise exception 'Unsupported reading block type' using errcode='22023';
  end if;
  props:=coalesce(b->'props','{}');
  prop_level:=coalesce(props->>'level','1');
  if jsonb_typeof(props) is distinct from 'object'
     or (props-'level'-'textAlignment'-'textColor'-'backgroundColor')<>'{}'::jsonb
     or (props ? 'level' and (node_kind<>'heading' or jsonb_typeof(props->'level') is distinct from 'number'
        or prop_level not in ('1','2','3')))
     or coalesce(props->>'textAlignment','left')<>'left'
     or coalesce(props->>'textColor','default')<>'default'
     or coalesce(props->>'backgroundColor','default')<>'default' then
    raise exception 'Unsupported reading formatting' using errcode='22023';
  end if;
  if jsonb_typeof(b->'content') is distinct from 'array' then
    raise exception 'Reading text runs expected' using errcode='22023';
  end if;
  runs:='[]'; useful:=false;
  for n in select value from jsonb_array_elements(b->'content') loop
    remaining:=remaining-1;
    if remaining<0 or jsonb_typeof(n) is distinct from 'object'
      or (n-'type'-'text'-'styles')<>'{}'::jsonb
      or n->>'type' is distinct from 'text' or jsonb_typeof(n->'text') is distinct from 'string' then
       raise exception 'Unsupported inline reading content' using errcode='22023';
    end if;
    styles:=coalesce(n->'styles','{}');
    if jsonb_typeof(styles) is distinct from 'object'
      or (styles-'bold'-'italic'-'underline')<>'{}'::jsonb
      or exists(select 1 from jsonb_each(styles) s where jsonb_typeof(s.value)<>'boolean') then
       raise exception 'Unsupported inline reading style' using errcode='22023';
    end if;
    if (n->>'text')='' then continue; end if;
    useful:=useful or (n->>'text') ~ '[^[:space:]]';
    runs:=runs||jsonb_build_array(jsonb_build_object('type','text','text',n->>'text','styles',
        jsonb_build_object('bold',coalesce((styles->>'bold')::boolean,false),'italic',coalesce((styles->>'italic')::boolean,false),
           'underline',coalesce((styles->>'underline')::boolean,false))));
  end loop;
  select * into sub from plan_lab.normalize_reading_doc(coalesce(b->'children','[]'::jsonb),p_depth+1,remaining);
  kids:=sub.normalized; remaining:=sub.remaining;
  if not useful and jsonb_array_length(kids)=0 then
    -- Only empty paragraphs are the editor's cosmetic trailing block.
    if node_kind='paragraph' and runs='[]'::jsonb then continue; end if;
    raise exception 'Ambiguous empty reading block' using errcode='22023';
  end if;
  normalized:=normalized||jsonb_build_array(jsonb_build_object('type',node_kind,
    'props',case when node_kind='heading' then jsonb_build_object('level',prop_level::int) else '{}'::jsonb end,
    'content',runs,'children',kids));
 end loop;
 return next;
end;
$$;

create or replace function plan_lab.capture_reading(p_item uuid,p_actor uuid)
returns table(item_id uuid,lesson_id uuid,unit_id uuid,content_id uuid,title text,payload jsonb,revision text)
language plpgsql set search_path='' as $$
declare r record; projected jsonb; req boolean;
begin
 select i.id,i.lesson_id,u.id as unit_id,c.id as content_id,i.title,i.type,i.content,i.config into r
 from public.content_items i join public.content_lessons l on l.id=i.lesson_id
 join public.content_units u on u.id=l.unit_id join public.learning_contents c on c.id=u.content_id
 where i.id=p_item and c.owner_id=p_actor
 for share of i,l,u,c;
 if not found then raise exception 'Owned reading required' using errcode='42501'; end if;
 if r.type not in ('material','example') or octet_length(r.content::text)>30000
      or jsonb_typeof(r.content) is distinct from 'object'
      or jsonb_typeof(r.config) is distinct from 'object'
      or (r.config-'required'-'completion_rule') <> '{}'::jsonb
      or ((r.config ? 'required') and jsonb_typeof(r.config->'required') is distinct from 'boolean')
      or ((r.config ? 'completion_rule') and coalesce(r.config->>'completion_rule','') not in ('none','marked_complete'))
 then raise exception 'Unverified reading format' using errcode='22023'; end if;
 item_id:=r.id; lesson_id:=r.lesson_id; unit_id:=r.unit_id; content_id:=r.content_id; title:=r.title;
 req:=coalesce((r.config->>'required')::boolean,true);
 if r.content ? 'document_json' then
   if (r.content-'document_json'-'document_version')<>'{}'::jsonb
      or ((r.content ? 'document_version') and jsonb_typeof(r.content->'document_version') is distinct from 'number') then
     raise exception 'Mixed or unsupported reading document' using errcode='22023';
   end if;
   select n.normalized into projected from plan_lab.normalize_reading_doc(r.content->'document_json',0,240) n;
   if projected='[]'::jsonb then raise exception 'Empty reading document' using errcode='22023'; end if;
   payload:=jsonb_build_object('kind','rich_reading_v1','content',r.content_id,'lesson',r.lesson_id,
    'type',r.type,'title',r.title,'document',projected,'required',req);
 else
   if r.type<>'material' or (r.content-'body')<>'{}'::jsonb
      or jsonb_typeof(r.content->'body') is distinct from 'string'
      or length(btrim(r.content->>'body'))=0
      or concat(r.title,' ',r.content->>'body') ~* '(https?:|data:|blob:|www[.]|//|attachment:|embed:|iframe:)'
      or translate(concat(r.title,' ',r.content->>'body'),'<>{}[]'||chr(92),'')<>concat(r.title,' ',r.content->>'body')
    then raise exception 'Unverified reading format' using errcode='22023'; end if;
   -- Retain the original plain-reading digest.
   payload:=jsonb_build_object('kind','plain_reading_v1','content',r.content_id,'lesson',r.lesson_id,
    'type','material','title',r.title,'body',r.content->>'body','required',req);
 end if;
 revision:=encode(sha256(convert_to(payload::text,'UTF8')),'hex');
 return next;
end;
$$;


create or replace function public.qa_assign_owned_reading(p_course uuid,p_expected integer,p_item uuid,p_students uuid[])
returns uuid language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); r record; student uuid; activity uuid; current_version integer; snap jsonb;
begin
  perform plan_lab.require_course_teacher(p_course,who);
  if p_expected is null or p_expected<1 or p_students is null or cardinality(p_students) not between 1 and 150
      or array_position(p_students,null) is not null then
    raise exception 'Invalid audience' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('qa-course-plan:'||p_course::text,0));
  select max(version) into current_version from plan_lab.versions where course_id=p_course;
  if current_version is distinct from p_expected then raise exception 'Publication version changed' using errcode='PT409'; end if;
  for student in select distinct unnest(p_students) order by 1 loop
    perform 1 from public.course_members cm
      where cm.course_id=p_course and cm.user_id=student and cm.role='student' for share;
    if not found then raise exception 'Audience is outside the course' using errcode='42501'; end if;
  end loop;
  select * into r from plan_lab.capture_reading(p_item,who);
  if not exists(select 1 from plan_lab.items pi where pi.course_id=p_course and pi.version=current_version
    and pi.item_id=r.item_id and pi.revision=r.revision) then
    raise exception 'Reading revision not in approved plan' using errcode='PT409';
  end if;
  snap:=jsonb_build_object('schemaVersion',3,'sourceType','lesson','sourceId',r.lesson_id,'contentId',r.content_id,
    'unitId',r.unit_id,'mediaOwnerId',who,'title',r.title,'itemType','lesson','document_json','[]'::jsonb,
    'items',jsonb_build_array(jsonb_build_object('snapshotItemId',r.item_id,'sourceItemId',r.item_id,
       'type',r.payload->>'type','title',r.title,'position',0,'content',
       case when r.payload->>'kind'='rich_reading_v1' then jsonb_build_object('document_json',r.payload->'document')
       else jsonb_build_object('body',r.payload->>'body') end,
       'config',jsonb_build_object('required',r.payload->'required'))));
  insert into public.activities(course_id,title,created_by,origin,activity_kind,content_source_type,content_source_id,content_lesson_id,content_snapshot,max_points)
    values(p_course,r.title,who,'pybot','material','lesson',r.lesson_id,r.lesson_id,snap,null)
    returning id into activity;
  insert into public.activity_assignees(activity_id,user_id) select activity,student_id from (select distinct unnest(p_students) student_id) ids;
  insert into plan_lab.frozen(activity_id,snapshot_item_id,course_id,item_id,revision)
    values(activity,r.item_id::text,p_course,r.item_id,r.revision);
  return activity;
end;
$$;


commit;
