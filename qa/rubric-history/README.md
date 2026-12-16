# Evaluation rubric history: isolated audit

## Existing sources and boundaries

- One formal submission row per activity, learner, and version. Reopening permits another submission and marks the previous version returned. It does not move or delete the previous version's published scores. Staff still see those saved scores; the current student policy permits only graded/closed rows so the previous rubric detail disappears for the learner after reopening.
- P9's published score table is keyed by submission and criterion. It saves points, comment, and the level name and descriptor at publication. Drafts are stored separately and protected by staff-only RLS. Published scores are readable by the relevant staff and by the learner on their own graded/closed submission.
- A quantitative grade derives official points from chosen frozen levels. A qualitative result preserves its evaluation and feedback while leaving the numeric grade null. The supported activity-rubric authoring flows prevent replacing a rubric after scores exist. Editing a template does not mean editing the associated activity rubric.
- **Historical criterion names/descriptions and a per-publication rubric revision are not stored in the score record.** The existing staff edit capability can update an activity criterion's headline/description, and the released level_name and level_descriptor don't certify a criterion's original text, competency key, maximum, or rubric identity at publication. The current corresponding row is not substitute history. Regrading a submitted version can also replace its score rows; this is not an append-only history of publications.

No rubric-by-criterion history was enabled. The already-released course History continues to show formal versions and general released feedback. The numeric and qualitative proof below does not certify historical competency equivalence or Classroom round trips.

## Evidence

Run check-existing-rubric-history.mjs inside a fresh local rehearsal runner initialized for PostgreSQL 17, with temporary pg-pass and pgdata, pinned GoTrue v2.176.0 and PostgREST v12.2.3 binaries named gotrue-bin and postgrest-bin, and the pg module. Pass the repo root. The runner listens only on loopback, applies repository migrations in a random test database with the legacy-bootstrap fixture, uses only synthetic accounts, never sends mail, and cleans up the database. No hosted project or course is needed.

The check exercises points, qualitative outcomes, private drafts, released scores, cross-learner/course authorization, reopening with a fresh version, staff access to saved prior scores, and the actual student visibility change from graded/closed to returned. It also checks the columns actually captured, rather than assuming that a criterion ID gives an immutable historical description.

## Safe implementation path

1. For **future publications**, capture immutable criterion ID, label, descriptor, maximum, scoring mode, optional explicit competency version, rubric fingerprint, submission version, and publication time as part of the same successful server transaction. Roll back this capture on a failed grade; do not take snapshots on draft saves or visits. Keep it separate from the official grade so the feature can be rolled back without altering notes.
2. Give each successful regrade its own publication record rather than treating the mutable current published score as append-only. Read through existing activity, attempt and role checks, using a minimized projection. Do not compare unless frozen criteria/levels/scoring and competency identifiers are equivalent.
3. Legacy releases with no independently verifiable snapshot should explicitly say the historical criterion text is unavailable. Don't retroactively copy current catalog names over them. A partial display of captured level data is not a complete historical-rubric view.

## Publication archive prototype (lab only)

Run the same local test runner with the additional --archive flag. It installs the prototype in a private schema in the disposable database, exposes that schema only to the local PostgREST harness, and uses real synthetic JWTs.

- The experimental wrapper calls the existing official grade function in the same database transaction as archival insert. It does not replace the existing public RPC or edit the application. Only a course teacher may call the wrapper. A failed grade or a forced failure in the archive leaves the existing grade, feedback and score rows unchanged.
- Each verified revision-2 publication stores the attempt version, frozen criterion/level definitions and authorized scores, captured on the server. A deterministic signature is deliberately conservative: matching shape means candidates for comparison under the same rubric, not proof that two competencies are pedagogically identical. Renames or changed definitions produce different signatures; earlier versions remain unchanged.
- Owners and the authorized course teacher may read the saved event; the result contains no email, source submission code, or draft. A learner may still read their exact archived publication if that attempt is reopened, subject to the current activity visibility check. Other courses and other learners cannot read it; raw timeline storage has no authenticated grants.
- Legacy grades produce no archive record; they are not rebuilt from mutable catalog rows. Current scores, grades, roles and finalization rules are unchanged outside this disposable prototype.
- Before any rollout: peer review and load/concurrency QA on rubric publication; choose a production migration and retention/deletion process; review access to earlier feedback after reopening; decide how to bind retries/idempotency to a publication ID; show missing historic data explicitly in the UI. Do not change the official grading path until the enrollment/grade/history checks work in an approved setting. There is no hosted migration or released UI in this branch.
