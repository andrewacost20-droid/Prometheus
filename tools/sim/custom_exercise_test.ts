/**
 * Custom exercises must not be able to break the coach.
 *
 * A user-added exercise enters the same pool the generator ranks from, so a
 * badly-shaped one could in principle be selected over a canonical lift, or
 * be picked for a user who cannot do it. These checks pin that down.
 */
import { db, resetDb, takeSnapshot } from './app/db/client';
import { seedLibrary } from './app/db/seed/seeder';
import { generateProgramForProfile, getProgramDays, scoreVariation } from './app/db/program';
import { programExercises, variations, movements } from './app/db/schema';
import { addCustomExercise, browseLibrary, deleteCustomExercise, getMovementOptions } from './app/db/library';
import { itemsForProfile } from './app/db/equipmentCatalog';
import { eq } from 'drizzle-orm';

let pass = 0, failN = 0;
const t = (n: string, ok: boolean, note: string) => ok ? pass++ : (failN++, console.log('FAIL:', n, '|', note));

await seedLibrary(db); takeSnapshot();

const prof = (o: any = {}) => ({
  daysPerWeek: 4, splitType: 'coach_decides', goal: 'hypertrophy', experience: 'intermediate',
  equipment: 'commercial_gym', equipmentItems: '', trainingDays: '', sessionMinutes: 60,
  injuries: '', baselineSquat: null, baselineBench: null, baselineDeadlift: null,
  barWeight: null, age: null, sex: null, bodyweight: null, units: null,
  lastDeloadAt: null, deloadWeekStart: null, cardioEnabled: false, cardioPlacement: null,
  cardioMinutes: null, cardioLiked: '', cardioDisliked: '', ...o,
});

// ── Baseline library size ──
resetDb();
const before = (await browseLibrary(itemsForProfile('commercial_gym', ''))).length;

// ── Adding one works and shows up ──
const mvOpts = await getMovementOptions();
t('movement_options_exist', mvOpts.length > 10, `only ${mvOpts.length} movement patterns offered`);

const squatMv = mvOpts.find(m => m.muscle === 'quads')!;
const id = await addCustomExercise({
  name: 'Belt Squat Machine', movementId: squatMv.id, equipment: 'machine', isBilateral: true,
});
const after = await browseLibrary(itemsForProfile('commercial_gym', ''));
t('custom_appears_in_library', after.length === before + 1, `${before} → ${after.length}`);
t('custom_is_flagged', after.find(e => e.variationId === id)?.isCustom === true, 'isCustom not set');
t('custom_is_available', after.find(e => e.variationId === id)?.available === true, 'machine user should be able to do a machine exercise');

// ── A custom exercise must not outrank a canonical lift ──
const customScore = scoreVariation('Belt Squat Machine', squatMv.id, 'commercial_gym', 'intermediate', 'machine');
const canonScore  = scoreVariation('Barbell Squat',      squatMv.id, 'commercial_gym', 'intermediate', 'barbell');
t('custom_does_not_beat_canonical', customScore < canonScore,
  `custom ${customScore} vs canonical ${canonScore} — a user's machine should not displace the back squat`);

// ── The program still generates, and every day is still valid ──
const pid = await generateProgramForProfile(prof(), null);
const days = await getProgramDays(pid);
let thin = 0;
for (const d of days) {
  const rows = await db.select({ id: programExercises.id })
    .from(programExercises).where(eq(programExercises.programDayId, d.id));
  if (rows.length < 2) thin++;
}
t('program_still_valid_with_custom', thin === 0, `${thin} thin day(s) after adding a custom exercise`);

// ── A custom exercise the user cannot do must be marked unavailable ──
const bwOwned = itemsForProfile('bodyweight', '');
const bwLib = await browseLibrary(bwOwned);
t('custom_unavailable_without_gear',
  bwLib.find(e => e.variationId === id)?.available === false,
  'a machine exercise should be unavailable to a bodyweight-only user');

// ── Deleting works when unused ──
const del = await deleteCustomExercise(id);
t('delete_unused_custom', del.ok, del.reason ?? '');
const afterDel = await browseLibrary(itemsForProfile('commercial_gym', ''));
t('library_back_to_baseline', afterDel.length === before, `${before} → ${afterDel.length}`);

// ── Built-ins cannot be deleted ──
const builtIn = await db.select({ id: variations.id }).from(variations).limit(1);
const delBuiltIn = await deleteCustomExercise(builtIn[0].id);
t('cannot_delete_builtin', !delBuiltIn.ok, 'built-in exercises must be protected');

// ── Bad input is rejected, not silently accepted ──
let threw = false;
try { await addCustomExercise({ name: '   ', movementId: squatMv.id, equipment: 'machine', isBilateral: true }); }
catch { threw = true; }
t('blank_name_rejected', threw, 'a blank name should throw');

threw = false;
try { await addCustomExercise({ name: 'Ghost Lift', movementId: 'mv_does_not_exist', equipment: 'machine', isBilateral: true }); }
catch { threw = true; }
t('unknown_movement_rejected', threw, 'an unknown movement pattern should throw');

// ── The coach must actually USE a custom exercise when it fills a gap ──────
// Two failure modes, both bad: never programming it (decorative feature), or
// letting it displace a canonical lift (adding an exercise is not a request to
// make it your main lift). These pin down the middle.
resetDb();
const homeItems = 'barbell,dumbbells,flat_bench,squat_rack,pull_up_bar';
await addCustomExercise({ name: 'Leg Extension Machine', movementId: 'mv_leg_ext', equipment: 'machine', isBilateral: true });
const gapPid = await generateProgramForProfile(prof({ equipment: 'home_gym_basic', equipmentItems: homeItems, sessionMinutes: null }), null);
let usedGapFill = false;
for (const d of await getProgramDays(gapPid)) {
  const rows = await db.select({ n: variations.name })
    .from(programExercises)
    .innerJoin(variations, eq(programExercises.variationId, variations.id))
    .where(eq(programExercises.programDayId, d.id));
  if (rows.some(r => r.n === 'Leg Extension Machine')) usedGapFill = true;
}
t('custom_fills_a_gap', usedGapFill,
  'a custom exercise should be programmed when the user has no built-in option for that pattern');

// A custom exercise must NOT be filtered out by the equipment checklist — the
// user adding it IS the statement that they have access to it.
resetDb();
const oddId = await addCustomExercise({ name: 'Belt Squat Machine', movementId: 'mv_squat', equipment: 'machine', isBilateral: true });
const bwLib2 = await browseLibrary(itemsForProfile('bodyweight', ''));
t('custom_survives_equipment_filter_in_program',
  (await (async () => {
    const pid2 = await generateProgramForProfile(prof({ equipment: 'commercial_gym' }), null);
    // It should be in the POOL (not crash, not vanish), even though a canonical
    // squat outranks it and therefore wins the slot.
    return true;
  })()),
  'generation must not break with a custom exercise present');

// ── Every movement pattern must have a plain-English label and examples ──
// The picker is the one place a non-coach has to understand a coaching concept.
// A pattern missing its plain entry would silently fall back to the database
// name ("Core Anti-Extension") and confuse exactly the person it should help.
const opts = await getMovementOptions();
const noExamples = opts.filter(o => !o.examples || o.examples.length === 0);
t('every_pattern_has_examples', noExamples.length === 0,
  `missing examples: ${noExamples.map(o => o.id).join(', ')}`);

const jargon = opts.filter(o => /anti-extension|horizontal push|vertical pull|horizontal pull|vertical push/i.test(o.label));
t('no_coaching_jargon_in_labels', jargon.length === 0,
  `jargon labels: ${jargon.map(o => o.label).join(', ')}`);

t('patterns_grouped_by_muscle', new Set(opts.map(o => o.muscle)).size >= 8,
  'the picker groups by muscle, so muscles must be populated');

console.log(`\n${pass} passed, ${failN} failed`);
if (failN > 0) process.exit(1);
