#!/usr/bin/env bash
# Rebuilds the sim's copy of the app code from ../../db and patches the two
# files that must differ under Node (sqlite driver + JSON loading).
set -euo pipefail
cd "$(dirname "$0")"

rm -rf app
mkdir -p app/assets/data
cp -r ../../db app/db
cp ../../assets/data/free-exercise-db.json app/assets/data/

# 1. Swap the expo-sqlite client for the sql.js one
cp client.override.ts app/db/client.ts

# 2. Seeder: require(json) -> fs.readFileSync (ESM-compatible)
python3 - <<'EOF'
p = 'app/db/seed/seeder.ts'
s = open(p).read()
s = s.replace(
  'const freeExerciseDB = require("../../assets/data/free-exercise-db.json");',
  'import { readFileSync } from "node:fs";\n'
  'import { fileURLToPath } from "node:url";\n'
  'import { dirname, join } from "node:path";\n'
  'const __dir = dirname(fileURLToPath(import.meta.url));\n'
  'const freeExerciseDB = JSON.parse(readFileSync(join(__dir, "../../assets/data/free-exercise-db.json"), "utf8"));'
)
open(p, 'w').write(s)
EOF

# 3. Deps
if [ ! -d node_modules/sql.js ]; then
  npm init -y >/dev/null 2>&1 || true
  node -e "const p=require('./package.json');p.type='module';require('fs').writeFileSync('package.json',JSON.stringify(p,null,2))"
  npm install sql.js tsx >/dev/null 2>&1
fi
mkdir -p node_modules/expo-crypto
printf '{"name":"expo-crypto","version":"1.0.0","type":"module","main":"index.js"}' > node_modules/expo-crypto/package.json
printf "export { randomUUID } from 'node:crypto';\n" > node_modules/expo-crypto/index.js
ln -sfn "$(cd ../../node_modules/drizzle-orm && pwd)" node_modules/drizzle-orm

echo "sim ready — run: USERS=450 WEEKS=4 npx tsx sim.ts"
