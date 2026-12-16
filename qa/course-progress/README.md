# PyClass course progress experiment (not wired to production)

Goal: answer two different questions with the same eligible evidence: learned items out of the currently assigned/enabled set, and learned items out of the approved curriculum. This isolated reducer is **not an authorization layer**.

At baseline #41, the curriculum search did not identify a versioned course program. `content_course_access` grants read access to shared library materials, not membership in a course plan. `activities.content_snapshot` freezes the material actually assigned. In `src/platform/contentAssignApi.js` the snapshot item ID is the source UUID; that UUID alone does not identify a revision. Therefore the current data cannot be turned into either reliable cumulative item totals or a reliable full-course denominator without an authoritative loader.

An eventual server contract must:
- Validate the viewer and learner scope for one course, then provide a complete dataset and explicit audience/lifecycle flags. Never send unassigned material or another learner's records to the learner. A permission error or partial result is not an empty list.
- Establish a teacher-approved, immutable versioned curriculum and a policy for optional extras, changed versions, active periods and audience. A globally shared document is not that curriculum.
- Use the same immutable instructional identity when assigning and linking a curriculum item. Record a distinct revision on an intentional change; define a migration for legacy snapshots (unverified items remain unavailable). Do not hash expiring URLs as content identifiers. Do not merge historical completions across versions.
- Reuse, rather than redefine, existing authoritative completion facts. Not applicable and not available are separate from 0%. Share only authorized aggregate totals in student UI.
- Validate with local accounts before wiring anywhere. No migration or runtime import ships with this branch. No grading, evaluation, or Classroom behavior is changed.

Run `node --test qa/course-progress/course-progress.test.mjs` on six groups of synthetic cases.

