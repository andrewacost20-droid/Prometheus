#!/usr/bin/env bash
# Refresh the sim's snapshot of the app's db layer.
#
# This used to be a hand-maintained file list in run_all.sh. It drifted badly:
# the migration bundle stopped at m0006 while the app reached m0011, swap.ts was
# never refreshed at all, and every simulated user errored on a missing column
# while sim_run still exited 0. Nobody noticed for weeks.
#
# So: copy EVERYTHING, then re-apply the two harness-specific patches. Both are
# reapplied rather than preserved, so this stays correct even if the app's
# versions change.
set -eu
cd "$(dirname "$0")"

mkdir -p app/db
cp -r ../../db/. app/db/

# 1. sql.js client instead of expo-sqlite (in-memory, resettable)
cp client.override.ts app/db/client.ts

# 2. The seeder uses require() for a JSON asset because Metro resolves it that
#    way. Node's ESM loader rejects require() alongside top-level await, so
#    rewrite it to createRequire.
python3 - <<'PY'
p = 'app/db/seed/seeder.ts'
s = open(p, encoding='utf-8').read()
old = 'const freeExerciseDB = require("../../assets/data/free-exercise-db.json");'
new = ('import { createRequire } from "node:module";\n'
       'const freeExerciseDB = createRequire(import.meta.url)'
       '("../../assets/data/free-exercise-db.json");')
if old in s:
    open(p, 'w', encoding='utf-8').write(s.replace(old, new))
PY

echo "synced app/db from ../../db (client + seeder patched for Node)"
