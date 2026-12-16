# PyClass: video history rehearsal (not deployed)

## Audit and design

- The existing native player reports its current local playback using the browser's played intervals. Active-time segments measure attention separately; they don't identify which positions were seen.
- Existing `activity_item_progress.metadata` is replaced on non-empty updates and belongs to the current completion workflow. Progressive video intervals cannot safely share that field; this rehearsal does not modify it.
- Store one union of discrete validated intervals per activity, learner, canonical snapshot item and verified asset revision. This is self-reported playback coverage, **not evidence of attention or assessment**. No individual event log, raw URL, local position, email, or notes are stored. PostgreSQL performs atomic multirange unions; resending or overlapping samples do not inflate coverage.
- Accept only the student's current assigned activity. The caller supplies no learner ID. The canonical assignment item and its media contract come from the database. An unsupported or old video, stale revision, incomplete read, or invalid duration does not turn into 0%. An explicit valid empty readout is the only way to record zero.
- Keep the table in a non-exposed lab schema, with RLS enabled and direct permissions removed. Only the student's scoped function is permitted in the rehearsal. Teacher reads are not yet implemented. Exposing the lab schema via PostgREST is a **test harness only**.
- 90 days is a **rehearsal value**, not a production policy. The lab suppresses expired records, and the operator-only purge demonstrates physical deletion. No scheduled cleanup, live collection, or cloud jobs are enabled.
- Relevant references: [PostgreSQL range/multirange operators](https://www.postgresql.org/docs/17/functions-range.html) and [Supabase function privileges](https://supabase.com/docs/guides/database/functions).

## Running the checks

- Pure adapter: `node --test qa/video-history/session-coverage.test.mjs`.
- Database rehearsal: use a fresh local PostgreSQL 17 cluster on loopback only (embedded-postgres 17.12, node pg), GoTrue v2.176.0 (binary named `gotrue-bin`), and PostgREST v12.2.3 (binary named `postgrest-bin`). Initialize the lab cluster with a random local password in `pg-pass` and a `pgdata` subdirectory. Copy `test-persistence.mjs` into that temp directory, run `node test-persistence.mjs /absolute/path/to/repo`, and remove the temporary directory afterward. The runner starts its own loopback processes, runs legacy migrations with documented test bootstrapping for local dependencies, creates fictitious accounts without SMTP, tests the database with real JWTs and drops its random database. The SQL itself rejects non-rehearsal databases and is intentionally outside `supabase/migrations`.
- Checks include replay and overlapping/concurrent sessions, skip intervals, a new media revision, old request rejection, malformed and capped inputs, observable 0 vs missing, assignment revocation, cross-course/read authorization, removal of expired storage, and no changes to existing item-progress metadata. The browser-side helper tests in-memory retry only; actual playback/offline integration remains unimplemented.

## Before any release

1. Issue immutable media revision and a validated duration in the authoring/assignment pipeline. The prototype's explicit frozen fields `coverageRevision` and `coverageDurationMs` currently exist only in fictitious samples. A mutable third-party URL or a duration inferred only from an untrusted client is not a substitute.
2. Audit the real production capture, permission, authorized staff read path, visibility, deletion scope, privacy and retention rules for minors. Validate performance under classroom load with fictitious data and document rollback. No existing video coverage or attention history may be backfilled from completion status.
3. Start with an opt-in pilot and independent switch; off means no telemetry writes. Only enable authorized, verified media. Do not expose raw intervals to staff or AI. If retention is approved, operate the purge through approved mechanisms and verify deletion from production storage and applicable backups.
4. Preserve playback and established completion if the new path is off or unavailable. Verify partial data and offline reconnect in the real player. A successful lab check is not deployment approval, and this branch must not merge wholesale.
