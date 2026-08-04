/**
 * EXERCISE LIBRARY CLASSIFICATION AUDIT
 *
 * EVIDENCE.md has always carried a limitation reading "the library derives from
 * free-exercise-db; residual classification errors are likely". That has now
 * been proven twice — flyes filed as compound presses, shrugs and pullovers on
 * compound movements — and both times it was found by accident while chasing
 * something else. This is the audit that should have found them.
 *
 * The library is imported by mapping fields, and every mapping has a fallback:
 *
 *   movementId  ← primary muscle    (so every chest-primary lift became a press)
 *   equipment   ← equipment string, defaulting to 'bodyweight' when unrecognised
 *
 * That equipment fallback swallows 259 of the raw dataset's rows — "other",
 * null, bands, medicine ball, exercise ball, foam roll all land on 'bodyweight'.
 * Most are caught downstream by requiredItems(), which re-derives gear from the
 * NAME and does not trust the equipment column. This audit tests the gap
 * between those two: exercises the app believes need nothing, whose names say
 * otherwise.
 *
 * Three checks, each a different failure mode:
 *
 *   1. EQUIPMENT   — would we hand this to someone who owns nothing, when the
 *                    name says it needs gear? Highest severity: the user
 *                    physically cannot perform the prescription.
 *   2. MOVEMENT    — does the assigned movement contradict the name? This is
 *                    the flyes-as-bench-press class.
 *   3. UNILATERAL  — is a single-limb exercise flagged bilateral? Rep targets
 *                    and progression are wrong if so.
 *
 * Run: npx tsx library_audit.ts
 */
import { db } from './app/db/client';
import { seedLibrary } from './app/db/seed/seeder';
import { variations, movements } from './app/db/schema';
import { fitsOwnedItems } from './app/db/equipmentCatalog';
import { eq } from 'drizzle-orm';

/**
 * Name fragments that mean the exercise needs a physical object, paired with
 * what it needs. If one of these matches and the app still considers the
 * exercise doable with nothing, the app is wrong.
 */
const GEAR_SIGNATURES: Array<{ re: RegExp; needs: string }> = [
  { re: /\bmedicine ball|\bmed ball/i,                     needs: 'medicine ball' },
  { re: /exercise ball|stability ball|swiss ball|physio ball/i, needs: 'stability ball' },
  { re: /balance board|bosu|wobble board/i,                needs: 'balance board' },
  { re: /battling rope|battle rope/i,                      needs: 'battle ropes' },
  { re: /\bchain\b|\bchains\b/i,                           needs: 'chains' },
  { re: /\bsled\b|prowler/i,                               needs: 'a sled' },
  { re: /\bplate\b/i,                                      needs: 'a weight plate' },
  { re: /\bchins?\b|muscle[- ]up|\bpull[- ]?ups?\b/i,      needs: 'a pull-up bar' },
  { re: /\bdips?\b/i,                                      needs: 'a dip station or bench' },
  { re: /barbell|\bbar\b(?! ?hang)/i,                      needs: 'a barbell' },
  { re: /dumbbell|kettlebell/i,                            needs: 'dumbbells or kettlebells' },
  { re: /\bcable\b|pulldown|lat pull/i,                    needs: 'a cable machine' },
  { re: /\bmachine\b|smith|leg press|hack squat|pec deck/i, needs: 'a machine' },
  { re: /\bband\b|\bbands\b/i,                             needs: 'resistance bands' },
  { re: /\bbench\b/i,                                      needs: 'a bench' },
  { re: /\bghd\b|glute ham raise|reverse hyper/i,          needs: 'a GHD/back-extension bench' },
  { re: /landmine/i,                                       needs: 'a landmine attachment' },
  { re: /\bsuspension\b|\btrx\b|\bstraps?\b|\brings?\b/i,  needs: 'suspension straps or rings' },
  { re: /\bweighted\b/i,                                   needs: 'added load' },
];

/**
 * Names that contradict the movement they were filed under. Each entry lists
 * the movement and the name fragments that cannot belong to it.
 *
 * Deliberately conservative: only fragments that are unambiguous. "Row" under a
 * pressing movement is a genuine error; "close-grip" under bench press is not.
 */
const MOVEMENT_CONFLICTS: Record<string, RegExp> = {
  mv_horiz_push:    /\bfly|flye|crossover|pullover|shrug|\bcurl\b|\brow\b|pulldown|extension|raise/i,
  mv_incline_push:  /\bfly|flye|crossover|pullover|shrug|\bcurl\b|\brow\b|pulldown/i,
  mv_vert_push:     /\bfly|flye|\bcurl\b|\brow\b|pulldown|pushdown|shrug/i,
  mv_horiz_pull:    /\bpress\b|push[- ]?up|\bfly|flye|\bcurl\b|pushdown|shrug|pullover/i,
  mv_vert_pull:     /\bpress\b|push[- ]?up|\bcurl\b|pushdown|shrug|\bfly|flye/i,
  mv_squat:         /\bcurl\b|\bfly|flye|raise|adduction|abduction|\bpress\b(?! ?ing)|deadlift|extension/i,
  mv_hip_hinge:     /\bcurl\b|\bfly|flye|\bsquat\b|adduction|abduction|calf/i,
  mv_hip_thrust:    /\bcurl\b|\bfly|flye|kickback|\brow\b|\bpress\b/i,
  mv_lunge:         /\bcurl\b|\bfly|flye|\bpress\b|\brow\b|deadlift/i,
  mv_biceps_curl:   /\bleg curl\b|\bpress\b|\bsquat\b|calf|lateral raise/i,
  mv_triceps_ext:   /\bleg extension\b|\bcurl\b(?! ?bar)|\bsquat\b|\brow\b/i,
  mv_lateral_raise: /\bpress\b|\brow\b|\bcurl\b|\bsquat\b|calf/i,
  mv_rear_delt:     /\bpress\b|\bsquat\b|\bcurl\b|calf/i,
  mv_chest_fly:     /\bpress\b|\brow\b|\bsquat\b|\bcurl\b|pulldown/i,
  mv_calf_raise:    /\bpress\b(?! ?calf)|\bcurl\b|\brow\b|\bsquat\b(?! ?calf)/i,
  mv_leg_curl:      /\bpress\b|\brow\b|biceps|lateral/i,
  mv_leg_ext:       /\bpress\b|\brow\b|triceps|lateral/i,
  mv_core_anti_ext: /\bpress\b|\brow\b|\bsquat\b|\bcurl\b/i,
  mv_core_flex:     /\bpress\b|\brow\b|\bsquat\b|\bcurl\b/i,
};

/**
 * Names this audit was wrong about, with the reason. Kept explicit rather than
 * loosening the patterns, so the audit stays sharp and the reasoning is on the
 * record.
 *
 * Every entry here is a case where the FIRST run of this audit reported a
 * problem and closer reading showed the app was right. That ratio matters: a
 * pattern-matching audit will always produce some of these, and quietly
 * widening the patterns to silence them is how an audit stops finding real bugs.
 */
const EXEMPT: Array<{ re: RegExp; why: string }> = [
  { re: /no hyperextension bench/i,
    why: 'the name says it needs NO bench — equipmentCatalog exempts it explicitly' },
  { re: /natural glute ham raise/i,
    why: 'the "natural" variant is floor-based; equipmentCatalog exempts it explicitly' },
  { re: /leg press/i,
    why: 'a leg press is a squat pattern; the word "press" is not a pressing movement here' },
  { re: /pallof press/i,
    why: 'the Pallof press IS the canonical anti-rotation core exercise' },
  { re: /press sit-?up/i,
    why: 'a sit-up variant; core flexion is correct' },
  { re: /bent press|low pulley row to neck|upright .*row/i,
    why: 'shoulder-girdle movements with no single uncontested pattern; kept where the dataset put them' },
  { re: /kickback/i,
    why: 'glute isolation with no isolation-only home; hip thrust is the right family, and '
       + 'MISFILED_ACCESSORIES already scores it out of compound slots so it cannot become a main lift' },
  { re: /^calf press/i,
    why: 'a calf press is a calf raise performed on a machine' },
  { re: /kneeling squat/i,
    why: 'kneeling squat is hip-hinge dominant; filed correctly' },
  { re: /cuban press/i,
    why: 'a high-pull-plus-external-rotation shoulder movement; rear delt is the closest honest home' },
  { re: /front raise and pullover/i,
    why: 'a combination movement with no single correct pattern' },
];

/** Single-limb wording the importer's bilateral check does not cover. */
/**
 * "Alternating" is deliberately NOT here. For a one-arm row, reps are
 * unambiguously per side. For an alternating dumbbell press the convention is
 * total reps across both arms, which is what isBilateral = true already means —
 * so flagging them would push the app toward the wrong answer, and these
 * exercises carry a selection penalty that keeps them out of programs anyway.
 */
const UNILATERAL_RE = /\bone[- ]arm|\bone[- ]legged?|\bsingle[- ]arm|\bsingle[- ]legged?|unilateral|\beach (?:arm|leg|side)\b|\bsuitcase\b/i;

interface Finding { kind: string; name: string; detail: string }
const findings: Finding[] = [];

(async () => {
  await seedLibrary(db);

  const rows = await db.select({
    id: variations.id, name: variations.name, equip: variations.equipment,
    bilat: variations.isBilateral, custom: variations.isCustom,
    mv: variations.movementId, mvName: movements.name,
  }).from(variations).innerJoin(movements, eq(variations.movementId, movements.id));

  const seeded = (rows as any[]).filter(r => !r.custom);
  const NOTHING = new Set<string>();   // a user who owns literally nothing

  let exempted = 0;

  for (const r of seeded) {
    const ex = EXEMPT.find(e => e.re.test(r.name));
    if (ex) { exempted++; continue; }

    // ── 1. EQUIPMENT ────────────────────────────────────────────────────────
    // Ask the app the same question the generator asks. If it says yes for a
    // user with no equipment, the name had better not mention any.
    if (fitsOwnedItems(r.name, r.equip, NOTHING)) {
      const sig = GEAR_SIGNATURES.find(g => g.re.test(r.name));
      if (sig) {
        findings.push({
          kind: 'EQUIPMENT', name: r.name,
          detail: `offered to a user who owns nothing, but needs ${sig.needs} (equipment column says "${r.equip}")`,
        });
      }
    }

    // ── 2. MOVEMENT ─────────────────────────────────────────────────────────
    const conflict = MOVEMENT_CONFLICTS[r.mv];
    if (conflict) {
      const m = r.name.match(conflict);
      if (m) {
        findings.push({
          kind: 'MOVEMENT', name: r.name,
          detail: `filed as "${r.mvName}" but the name says "${m[0].trim()}"`,
        });
      }
    }

    // ── 3. UNILATERAL ───────────────────────────────────────────────────────
    if (r.bilat && UNILATERAL_RE.test(r.name)) {
      const m = r.name.match(UNILATERAL_RE);
      findings.push({
        kind: 'UNILATERAL', name: r.name,
        detail: `marked bilateral but the name says "${m?.[0].trim()}" — reps count per side`,
      });
    }
  }

  console.log(`Checked ${seeded.length} seeded exercises (${exempted} known-correct, exempted).\n`);

  const byKind = new Map<string, Finding[]>();
  for (const f of findings) {
    (byKind.get(f.kind) ?? byKind.set(f.kind, []).get(f.kind)!).push(f);
  }

  for (const kind of ['EQUIPMENT', 'MOVEMENT', 'UNILATERAL']) {
    const list = byKind.get(kind) ?? [];
    console.log(`── ${kind}: ${list.length} ──`);
    for (const f of list.slice(0, 18)) {
      console.log(`   ${f.name.padEnd(38).slice(0, 38)} ${f.detail}`);
    }
    if (list.length > 18) console.log(`   ...and ${list.length - 18} more`);
    console.log();
  }

  if (findings.length === 0) {
    console.log('PASS — no classification problems found.');
    process.exit(0);
  }
  console.log(`${findings.length} classification problem(s).`);
  process.exit(1);
})();
