# PyClass course program — UI rehearsal

Local fixture only. There are no credentials, real course records, application routes or hosted endpoints. In-memory roles simulate the view. The separate atomic-reading harness tests real permissions; this prototype does not make any claims about real access control or deployment.

The teacher can select owned plain-text readings, review the exact subset, confirm publication as its own action, and then select an item and recipients for a separate confirmation. A conflicting version asks the teacher to refresh and review again; it does not automatically retry publication. The learner view receives counts and assigned titles only from the fixture. Missing plans are unavailable rather than 0%. No changes to grading or completion.

To use a local read-only web server, run `python3 -m http.server 8080 --bind 127.0.0.1 --directory qa/course-plan-ui` and open it from the same computer. Scenarios: no query for teacher, `?scenario=conflict` for stale publication, `?scenario=student`, `?scenario=student-no-plan`, and `?scenario=denied`. All changes are discarded on reload.

To rerun the browser checks, use `node qa/course-plan-ui/check-browser.mjs /path/to/puppeteer-core /path/to/testing-chromium`. It verifies both mobile (390px) and desktop (1440px), explicit publication and assignment, focus after review, conflict handling, denied and student views, missing data, and no viewport overflow. This isolated runner uses the managed sandbox and a disposable browser profile; do not attach to a signed-in browser.

Next: wire the preview to a strictly local authenticated server using the transaction-backed lab, only then assess a feature-flagged deployment, migration rollback, immutable snapshots across legacy writes, retries/idempotency and format coverage. Do not ship this fixture to production.
