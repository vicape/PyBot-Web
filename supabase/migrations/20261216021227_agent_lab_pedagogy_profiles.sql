-- Agent Lab profile library, isolated while the feature is in preview.
create table public.agent_lab_profile_editors (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create table public.agent_lab_profile_versions (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('common','lesson','activity','assessment','guide','rubric','project','other')),
  instructions text not null check (char_length(trim(instructions)) between 10 and 1300),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (scope,id)
);
create table public.agent_lab_profile_active (
  scope text primary key,
  revision_id uuid not null,
  published_by uuid default auth.uid() references auth.users(id) on delete set null,
  published_at timestamptz not null default now(),
  constraint agent_lab_profile_active_revision_fkey foreign key (scope,revision_id)
    references public.agent_lab_profile_versions(scope,id)
);
create index agent_lab_profile_created_idx on public.agent_lab_profile_versions(scope,created_at desc);
alter table public.agent_lab_profile_editors enable row level security;
alter table public.agent_lab_profile_versions enable row level security;
alter table public.agent_lab_profile_active enable row level security;
revoke all on public.agent_lab_profile_editors,public.agent_lab_profile_versions,public.agent_lab_profile_active from anon,authenticated;
grant select on public.agent_lab_profile_editors,public.agent_lab_profile_versions,public.agent_lab_profile_active to authenticated;
grant insert(scope,instructions) on public.agent_lab_profile_versions to authenticated;
grant insert(scope,revision_id) on public.agent_lab_profile_active to authenticated;
grant update(revision_id,published_by,published_at) on public.agent_lab_profile_active to authenticated;

create policy "read own pilot editor role" on public.agent_lab_profile_editors for select to authenticated
using (user_id=(select auth.uid()));
create policy "read active pedagogy pointers" on public.agent_lab_profile_active for select to authenticated
using ((select auth.uid()) is not null and not coalesce((auth.jwt()->>'is_anonymous')::boolean,false));
create policy "read active or authorized pedagogy versions" on public.agent_lab_profile_versions for select to authenticated
using ((select auth.uid()) is not null and not coalesce((auth.jwt()->>'is_anonymous')::boolean,false) and (
  exists(select 1 from public.agent_lab_profile_active p where p.revision_id=id and p.scope=agent_lab_profile_versions.scope)
  or (select public.is_super_admin())
  or exists(select 1 from public.agent_lab_profile_editors)
));
create policy "authorized authors append pedagogy versions" on public.agent_lab_profile_versions for insert to authenticated
with check (created_by=(select auth.uid()) and (
  (select public.is_super_admin()) or exists(select 1 from public.agent_lab_profile_editors)
));
create policy "authorized authors publish pedagogy" on public.agent_lab_profile_active for insert to authenticated
with check (published_by=(select auth.uid()) and (
  (select public.is_super_admin()) or exists(select 1 from public.agent_lab_profile_editors)
));
create policy "authorized authors change the current revision" on public.agent_lab_profile_active for update to authenticated
using ((select public.is_super_admin()) or exists(select 1 from public.agent_lab_profile_editors))
with check (published_by=(select auth.uid()) and (
  (select public.is_super_admin()) or exists(select 1 from public.agent_lab_profile_editors)
));
-- Version rows are immutable for application roles. Reverting means activating an older revision.
with versions as (
  insert into public.agent_lab_profile_versions(scope,instructions) values
  ('common','Definí un resultado observable. Alineá la tarea y la forma de comprobarla. No supongas conocimientos ni uses datos identificatorios de alumnos.'),
  ('lesson','Incluí un ejemplo concreto, práctica guiada y un cierre que compruebe el objetivo. Ajustá las actividades al tiempo disponible.'),
  ('assessment','Medí solo lo enseñado. Si se pide un único trabajo, hacé que las consignas se encadenen. Separá el examen de la pauta docente.'),
  ('guide','Organizá el contenido en una secuencia que se pueda seguir. Recordá diferenciar explicación, práctica y comprobación del resultado.'),
  ('rubric','Describí qué se observa en cada nivel para cada criterio, evitando etiquetas genéricas y criterios que no aparecen en la consigna.')
  returning scope,id
) insert into public.agent_lab_profile_active(scope,revision_id)
select scope,id from versions;
