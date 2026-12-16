# Agent Lab inside a PyClass material: rollout candidate

The proposed control is only in the existing «IA para este material» panel for an owned private draft. It is not the old public Agent Lab playground, an integration for the student tutor, or a new publication route.

## What was verified

With the new migration in normal timestamp order (72 total), disposable PostgreSQL + GoTrue/PostgREST, and fictitious teacher, other teacher and learner accounts:
- existing proposals survived the upgrade and the old paste flow still worked with Agent Lab disabled;
- no quota configuration or cron task was installed by the migration;
- a selected native reference was opt-in, bounded and revocable; stale references did not save;
- existing first-party and external proposal creation respected the same cap when Agent Lab was enabled;
- pause and expired preview/reference cleanup did not delete saved proposals;
- current editor and proposal workflow worked in Chromium at 390/1440 with a simulated model;
- the known factual error is rejected with a curated source, without claiming a general accuracy guarantee.
Fast suite: 705; build passed. Includes production releases #47/#48. No hosted migration, active endpoint, model call, or billing change was made for this package.

## Before activation

1. Review the schema and cost impact; do not treat the local database as authorization to create or modify hosted data. Confirm isolated Vercel Preview and matching disposable nonproduction Supabase projects by deployment scope and project identifiers, not by display name. Never change the default production Supabase identifiers in Preview to test this feature.
2. Within that isolation, test a fictitious owned course using the planned Groq Free credential, a short-dated attestation bound to its fingerprint and pinned model, and low durable limits. Confirm the provider call, structured response, private proposal, no automatic application, source revocation, and stop on exhausted quota. Preserve existing explicit external sharing flow.
3. Keep both server and Vite flags OFF until a separate rollout check. Establish preview and reference pruning cadence and guard database capacity. Keep billing unchanged. The old Groq Preview credential is not assumed to be configured on this branch.
4. If release prerequisites are met, promote the minimum change and confirm actual preview/deployment artifacts. Off switch: turn off the DB budget gate and server flag; hide the frontend feature on the next deploy. Do not drop newly stored proposals or shared legacy tables as rollback.

Do not create a paid fallback, reveal credentials, use student records in generation or test with a real learner. Agent Lab may give an unverified draft when no approved text is available; it is not a source of official academic decisions.
