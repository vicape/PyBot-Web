#!/bin/sh
set -eu
node --test test/pyclassAiDrafts.test.mjs test/pyclassAiMcp.test.mjs test/pyclassAiContentLink.test.mjs test/pyclassAiPaste.test.mjs
qa="$(mktemp -d)"
trap 'rm -rf "$qa"' EXIT
npm install --prefix "$qa" --ignore-scripts --no-audit --no-fund --no-save @electric-sql/pglite@0.6.3
PGLITE_MODULE="$qa/node_modules/@electric-sql/pglite/dist/index.js" PYCLASS_BASELINE_MIGRATIONS="${PYCLASS_BASELINE_MIGRATIONS:-$PWD/test/fixtures/pyclass-context-schema}" node test/manual/pyclass-ai-content-links-db.mjs
VITE_PYCLASS_AI_CLASS_LINKS=true npm run build
