-- Narrow test-only mirror of the academic tables touched by class-link RPCs.
-- Never apply to staging or production. The executable grant/link functions
-- still come from the real versioned migrations.
create table public.learning_contents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null, description text,
  visibility text not null default 'private', status text not null default 'draft',
  preparation_status text not null default 'draft',
  language_code text, recommended_age_min integer, recommended_age_max integer,
  estimated_minutes integer, difficulty text, learning_objectives jsonb
);
create table public.content_units (
  id uuid primary key default gen_random_uuid(),
  content_id uuid not null references public.learning_contents(id) on delete cascade,
  title text not null, position integer not null default 0
);
create table public.content_lessons (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.content_units(id) on delete cascade,
  title text not null, description text, document_json jsonb,
  position integer not null default 0
);
create table public.content_items (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.content_lessons(id) on delete cascade,
  type text not null, title text not null,
  position integer not null default 0,
  content jsonb not null default '{}', config jsonb not null default '{}'
);
create table public.activities (id uuid primary key default gen_random_uuid());
alter table public.learning_contents enable row level security;
alter table public.content_units enable row level security;
alter table public.content_lessons enable row level security;
alter table public.content_items enable row level security;
