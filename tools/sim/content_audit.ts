/**
 * Content coverage audit — does EVERY exercise a user can encounter have
 * instructions? Images? A sane video search? Run after setup.sh.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildVariationsFromFreeExerciseDB } from './app/db/seed/import-free-exercise-db';
import { SUPPLEMENT_VARIATIONS } from './app/db/seed/variations';
import { videoSearchQuery } from './app/db/exerciseInfo';

const __dir = dirname(fileURLToPath(import.meta.url));
const raw = JSON.parse(readFileSync(join(__dir, 'app/assets/data/free-exercise-db.json'), 'utf8'));
const byId = new Map<string, any>(raw.map((e: any) => [`fe_${e.id}`, e]));

// Which supplement ids have hand-written info? (parse the keys out of the module)
const infoSrc = readFileSync(join(__dir, 'app/db/exerciseInfo.ts'), 'utf8');
const supplementInfoIds = new Set([...infoSrc.matchAll(/^\s{2}(v_[a-z_0-9]+):\s*\{/gm)].map(m => m[1]));

const seeded = [...buildVariationsFromFreeExerciseDB(raw), ...SUPPLEMENT_VARIATIONS];

let total = 0, noInstructions = 0, noImages = 0, shortQuery = 0;
const missingInstr: string[] = [];
const missingImg: string[] = [];

for (const v of seeded) {
  total++;
  if (v.id.startsWith('fe_')) {
    const e = byId.get(v.id);
    if (!e || !(e.instructions?.length > 0)) { noInstructions++; missingInstr.push(v.name); }
    if (!e || !(e.images?.length > 0))       { noImages++; missingImg.push(v.name); }
  } else {
    if (!supplementInfoIds.has(v.id)) { noInstructions++; missingInstr.push(`${v.name} (${v.id})`); }
    noImages++; // supplements ship without photos by design — YouTube covers it
  }
  if (videoSearchQuery(v.name).length < 20) { shortQuery++; }
}

console.log(JSON.stringify({
  totalExercises: total,
  withInstructions: total - noInstructions,
  missingInstructions: missingInstr.slice(0, 20),
  withPhotos: total - noImages,
  photolessSupplements: SUPPLEMENT_VARIATIONS.length,
  badVideoQueries: shortQuery,
}, null, 1));
