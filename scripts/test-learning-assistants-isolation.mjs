// PGlite loaded from a disposable scratch directory; never supply hosted project credentials.
import { PGlite } from "@electric-sql/pglite";
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
const root = resolve(process.argv[2] || ".");
const db = new PGlite();
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create schema storage;
    create table auth.users (id uuid primary key default gen_random_uuid(), aud text, role text, email text, email_confirmed_at timestamptz, raw_app_meta_data jsonb not null default '{}', raw_user_meta_data jsonb not null default '{}');
    create function auth.uid() returns uuid language sql stable as $$
      select (nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid
    $$;
    create function auth.jwt() returns jsonb language sql stable as $$
      select nullif(current_setting('request.jwt.claims',true),'')::jsonb
    $$;
    create function auth.role() returns text language sql stable as $$
      select nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role'
    $$;
    create table storage.buckets (id text primary key, name text not null, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), name text not null, bucket_id text not null references storage.buckets(id));
    create function storage.foldername(p text) returns text[] language sql immutable as $$
      select (string_to_array(p,'/'))[1:array_length(string_to_array(p,'/'),1)-1]
    $$;
    alter table storage.objects enable row level security;
    grant usage on schema auth, storage, public to anon, authenticated, service_role;
    grant select, insert, update, delete on storage.objects to anon, authenticated;
    alter default privileges in schema public grant select, insert, update, delete on tables to anon, authenticated, service_role;
  `);
  const folder = resolve(root, "supabase/migrations");
  const files = (await readdir(folder)).filter((x) => x.endsWith(".sql")).sort();

  for (const f of files) {
    if (f.includes("maxplay_point5_qa_fixture")) continue; // No hosted QA data in an isolated database.
    try {
      let sql = await readFile(resolve(folder, f), "utf8");
      // The historical bootstrap declares a policy just before creating its
      // referenced table. Reorder only that statement in the isolated fixture.
      if (f.includes("init_platform")) {
        const policy = sql.match(/create policy org_select_member[\s\S]*?\n  \);/)[0];
        sql = sql.replace(policy, "") + "\n" + policy;
      }
      if (f.includes("fix_profiles_policy")) sql = sql.replace("create policy if not exists profiles_select_own", "drop policy if exists profiles_select_own on public.profiles;\ncreate policy profiles_select_own");
      await db.exec(sql);
    }
    catch (e) { console.error("Failed repository migration", f, e.code, e.message); throw e; }
  }
  console.log("Applied baseline schema:", files.length, "repository migrations");

  await db.exec(await readFile(resolve(root, "supabase/tests/learning_assistants_isolation.sql"), "utf8"));
  console.log("PASS: isolated PostgreSQL role and row-security assertions");
} catch (e) { console.error(e.code, e.message, e.where || ""); process.exitCode=1; } finally { await db.close(); }
