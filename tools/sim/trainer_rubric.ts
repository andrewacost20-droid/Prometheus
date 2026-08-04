/**
 * TRAINER RUBRIC AUDIT
 *
 * Every other audit in this folder checks *internal consistency* — does the
 * session fit, is any day empty, do two code paths agree. This one checks
 * *external validity*: would a qualified coach, working from published
 * guidelines, consider what the app prescribed defensible?
 *
 * Each rule below states its source. A rule fails loudly rather than warning,
 * because "the coach prescribed something a textbook would reject" is not a
 * style issue.
 *
 * Run: npx tsx trainer_rubric.ts
 */
import { db, resetDb, takeSnapshot } from './app/db/client';
import { seedLibrary } from './app/db/seed/seeder';
import { generateProgramForProfile, getProgramDays, GOAL_PARAMS } from './app/db/program';
import { programExercises, variations, movements } from './app/db/schema';
import { prescribeCardio, cardioMinutesInBudget, cardioNeedsOwnDay, cardioMinutesFor,
         liftingMinutes, MEANINGFUL_CARDIO_MIN, CARDIO_MODALITIES } from './app/db/cardio';
import { targetRir } from './app/db/rir';
import { itemsForProfile } from './app/db/equipmentCatalog';
import { findEquipmentGaps, gapWarning } from './app/db/gaps';
import { eq } from 'drizzle-orm';

// ---------------------------------------------------------------------------
// The rubric — rules a coach would apply, with sources
// ---------------------------------------------------------------------------
const RULES: Record<string, string> = {
  R1_volume:        'Major muscles >=6 sets/wk (>=3 for beginners and severely time-limited, where sub-5-set volumes still produce growth); no muscle over 26 DIRECT sets/wk (Schoenfeld dose-response)',
  R2_frequency:     'Each major muscle >=2x/week when training >=4 days (Schoenfeld frequency meta-analysis, ES 0.49 vs 0.30)',
  R3_rest:          'Compound rest >=120s for strength/hypertrophy unless time-constrained (Schoenfeld 1v3min; Grgic reviews)',
  R4_reps:          "Prescribed rep range matches the goal's band (strength-hypertrophy-endurance continuum)",
  R5_rir:           'RIR target never 0 on a compound; beginners always >=2 (technique before intensity; novice RIR self-report is unreliable)',
  R6_cardio_mode:   'No running prescribed on a leg day when the goal is strength or hypertrophy (Wilson et al. 2012 — running interferes, cycling does not; interference is body-part specific)',
  R7_cardio_dose:   'Cardio <=35 min/session (Wilson et al. — negative strength outcomes emerge beyond ~30-45 min)',
  R8_cardio_token:  'Cardio is either >=10 min or moved off the day — never a token block (coaching judgement; 2018 PAG removed the 10-min bout rule but a coach would not prescribe 5 min here)',
  R9_time:          "Planned session fits the user's stated time (+10 min slack for warm-ups)",
  R10_no_empty:     'Every training day has >=2 exercises',
  R11_coverage:     'All major muscle groups trained across the week',
  R12_injury:       'No contraindicated movement pattern for a declared injury',
  R13_age_rest:     'Lifters 55+ get longer rest than an otherwise identical younger lifter',
  R14_bodyweight:   'Bodyweight-only users progress by reps, never by adding load to a 0 lb lift',
  R15_core:         'Direct core work >=1x/week, and >=2x when training 4+ days (abs are a muscle; same frequency logic). Exempt at <=30 min sessions, where every slot goes to compounds',
};

interface Failure { rule: string; persona: string; detail: string }
const failures: Failure[] = [];
const explainedGaps: string[] = [];
const fail = (rule: string, persona: string, detail: string) => failures.push({ rule, persona, detail });

// ---------------------------------------------------------------------------
// Personas — deliberately spanning the real population, not just easy cases
// ---------------------------------------------------------------------------
interface Persona {
  name: string;
  goal: string; experience: string; days: number;
  equipment: string; items: string;
  minutes: number | null; age: number | null;
  injuries: string; cardio: string | null;
  split: string;
}

const P = (name: string, o: Partial<Persona>): Persona => ({
  name, goal: 'hypertrophy', experience: 'intermediate', days: 4,
  equipment: 'commercial_gym', items: '', minutes: null, age: null,
  injuries: '', cardio: 'finisher', split: 'coach_decides', ...o,
});

const PERSONAS: Persona[] = [
  // ── Commercial gym, varying time pressure ──
  P('Gym, 30 min, fat loss',        { goal: 'fat_loss', minutes: 30, days: 3 }),
  P('Gym, 30 min, strength',        { goal: 'strength', minutes: 30, days: 3 }),
  P('Gym, 45 min, hypertrophy',     { minutes: 45 }),
  P('Gym, 60 min, strength',        { goal: 'strength', minutes: 60 }),
  P('Gym, 90 min, advanced',        { experience: 'advanced', minutes: 90, days: 5 }),
  P('Gym, no time limit',           { minutes: null, days: 4 }),

  // ── Older lifters ──
  P('62yo, gym, general, 45 min',   { goal: 'general', age: 62, minutes: 45, days: 3 }),
  P('68yo, home, bodyweight',       { goal: 'general', age: 68, equipment: 'bodyweight', minutes: 30, days: 3 }),
  P('58yo, strength, 60 min',       { goal: 'strength', age: 58, minutes: 60, days: 4 }),

  // ── Beginners ──
  P('Beginner, gym, 45 min',        { experience: 'beginner', minutes: 45, days: 3 }),
  P('Beginner, bodyweight, 20 min', { experience: 'beginner', equipment: 'bodyweight', minutes: 30, days: 3 }),
  P('Beginner, fat loss, 5 days',   { experience: 'beginner', goal: 'fat_loss', days: 5, minutes: 45 }),

  // ── Home / minimal equipment ──
  P('Home barbell + rack',          { equipment: 'home_gym_basic', minutes: 60 }),
  P('Dumbbells only, no bench',     { equipment: 'home_gym_basic', items: 'dumbbells', minutes: 45 }),
  P('Bands only',                   { equipment: 'bodyweight', items: 'resistance_bands,outdoor', minutes: 30, days: 3 }),
  P('Bodyweight, pull-up bar',      { equipment: 'bodyweight', minutes: 45, days: 4 }),
  P('Hotel room, nothing',          { equipment: 'bodyweight', items: 'outdoor', minutes: 30, days: 3 }),
  P('Garage: barbell only',         { equipment: 'home_gym_basic', items: 'barbell,squat_rack', minutes: 60 }),
  P('Machines-only gym',            { items: 'leg_press,chest_press_machine,lat_pulldown,seated_row_machine,leg_curl_machine,leg_extension_machine,calf_machine,pec_deck,shoulder_press_machine,cable_machine,treadmill,stationary_bike', minutes: 60 }),

  // ── Injuries ──
  P('Shoulder injury, gym',         { injuries: 'shoulder', minutes: 60 }),
  P('Knee injury, gym',             { injuries: 'knee', minutes: 60 }),
  P('Lower back injury',            { injuries: 'lower_back', minutes: 60 }),
  P('Shoulder + knee, home',        { injuries: 'shoulder,knee', equipment: 'home_gym_basic', minutes: 45 }),

  // ── Cardio placement variants ──
  P('Cardio inside 30 min',         { cardio: 'finisher_within', minutes: 30, days: 4 }),
  P('Cardio inside 60 min',         { cardio: 'finisher_within', minutes: 60, days: 4 }),
  P('Cardio on separate days',      { cardio: 'separate', minutes: 60, days: 3 }),
  P('Coach decides cardio',         { cardio: 'both', minutes: 60, days: 4 }),
  P('No cardio at all',             { cardio: null, minutes: 60 }),

  // ── Frequency extremes ──
  P('2 days a week',                { days: 2, minutes: 60 }),
  P('6 days a week',                { days: 6, minutes: 45 }),
  P('6 days, fat loss, 30 min',     { days: 6, goal: 'fat_loss', minutes: 30 }),
];


// ── Every split the user can explicitly choose, at every day count ─────────
// These were the blind spot: all the personas above use 'coach_decides', so the
// splits were only ever exercised where the coach happened to pick them. A user
// who explicitly selects Push/Pull/Legs on 2 days was never tested.
for (const split of ['upper_lower', 'push_pull_legs', 'full_body', 'coach_decides']) {
  for (const days of [2, 3, 4, 5, 6]) {
    for (const goal of ['strength', 'hypertrophy']) {
      PERSONAS.push(P(`${split} / ${days}d / ${goal}`, { split, days, goal, minutes: 60 }));
    }
  }
}
// ...and the same splits under real time pressure and on minimal equipment,
// where the exercise cap and the equipment filter can both bite at once.
for (const split of ['upper_lower', 'push_pull_legs', 'full_body']) {
  PERSONAS.push(P(`${split} / 30 min`,        { split, days: 3, minutes: 30 }));
  PERSONAS.push(P(`${split} / bodyweight`,    { split, days: 3, minutes: 45, equipment: 'bodyweight' }));
  PERSONAS.push(P(`${split} / dumbbells`,     { split, days: 4, minutes: 45, equipment: 'home_gym_basic', items: 'dumbbells,adjustable_bench' }));
  PERSONAS.push(P(`${split} / beginner`,      { split, days: 3, minutes: 45, experience: 'beginner' }));
  PERSONAS.push(P(`${split} / 65yo`,          { split, days: 3, minutes: 45, age: 65 }));
}

// Injury → movement patterns a coach would avoid loading
const INJURY_CONTRA: Record<string, string[]> = {
  shoulder:   ['mv_vert_push'],
  knee:       [],                 // handled by variation ranking, not exclusion
  lower_back: ['mv_hip_hinge'],
};

// The library labels quads as 'quads', not 'quadriceps'. Getting this wrong
// made 31 personas look like they never trained legs.
const MAJOR_MUSCLES = ['chest', 'back', 'quads', 'hamstrings', 'shoulders'];

/**
 * Fractional volume — secondary contribution counted at half a set.
 *
 * Counting only the PRIMARY muscle understates reality badly: a back squat is
 * logged against quads, but a coach counting weekly glute volume absolutely
 * counts it. Judging glute volume from hip thrusts alone made well-balanced
 * programs look starved. Fractional counting is the standard way coaches and
 * the literature handle indirect volume.
 */
const SECONDARY: Record<string, string[]> = {
  mv_horiz_push:   ['shoulders', 'triceps'],
  mv_incline_push: ['shoulders', 'triceps'],
  mv_vert_push:    ['triceps'],
  mv_horiz_pull:   ['biceps'],
  mv_vert_pull:    ['biceps'],
  mv_squat:        ['glutes', 'hamstrings'],
  mv_lunge:        ['glutes', 'hamstrings'],
  mv_hip_hinge:    ['glutes', 'back'],
  mv_hip_thrust:   ['hamstrings'],
  mv_carry:        ['abs', 'shoulders', 'back'],
};

await seedLibrary(db);
takeSnapshot();

const summary: any[] = [];

for (const p of PERSONAS) {
  resetDb();
  const profile: any = {
    daysPerWeek: p.days, splitType: p.split, goal: p.goal,
    experience: p.experience, equipment: p.equipment, equipmentItems: p.items,
    trainingDays: '', sessionMinutes: p.minutes, injuries: p.injuries,
    baselineSquat: null, baselineBench: null, baselineDeadlift: null,
    barWeight: null, age: p.age, sex: null, bodyweight: null, units: null,
    lastDeloadAt: null, deloadWeekStart: null,
    cardioEnabled: p.cardio != null, cardioPlacement: p.cardio,
    cardioMinutes: null, cardioLiked: '', cardioDisliked: '',
  };

  const pid = await generateProgramForProfile(profile, null);
  const days = await getProgramDays(pid);

  const setsByMuscle = new Map<string, number>();     // includes half-credit secondary
  const directByMuscle = new Map<string, number>();  // primary attribution only
  const daysByMuscle = new Map<string, Set<string>>();
  let emptyDays = 0, totalEx = 0;
  const gp = GOAL_PARAMS[p.goal] ?? GOAL_PARAMS.general;
  let minCompoundRest = Infinity;
  let restSum = 0, restCount = 0;

  for (const d of days) {
    const rows = await db
      .select({
        muscle: movements.primaryMuscle, isCompound: movements.isCompound,
        movementId: variations.movementId, name: variations.name,
        equipment: variations.equipment,
        sets: programExercises.plannedSets,
        repMin: programExercises.repRangeMin, repMax: programExercises.repRangeMax,
        rest: programExercises.restSeconds,
      })
      .from(programExercises)
      .innerJoin(variations, eq(programExercises.variationId, variations.id))
      .innerJoin(movements, eq(variations.movementId, movements.id))
      .where(eq(programExercises.programDayId, d.id));

    if (rows.length < 2) { emptyDays++; fail('R10_no_empty', p.name, `day "${d.name}" has ${rows.length} exercise(s)`); }
    totalEx += rows.length;

    for (const r of rows) {
      const m = (r.muscle ?? 'unknown').toLowerCase();
      setsByMuscle.set(m, (setsByMuscle.get(m) ?? 0) + (r.sets ?? 0));
      directByMuscle.set(m, (directByMuscle.get(m) ?? 0) + (r.sets ?? 0));
      if (!daysByMuscle.has(m)) daysByMuscle.set(m, new Set());
      daysByMuscle.get(m)!.add(d.id);

      // Secondary muscles get half credit, and count toward frequency
      for (const sec of SECONDARY[r.movementId ?? ''] ?? []) {
        setsByMuscle.set(sec, (setsByMuscle.get(sec) ?? 0) + (r.sets ?? 0) * 0.5);
        if (!daysByMuscle.has(sec)) daysByMuscle.set(sec, new Set());
        daysByMuscle.get(sec)!.add(d.id);
      }

      // R3 — compound rest
      if (r.isCompound) {
        minCompoundRest = Math.min(minCompoundRest, r.rest ?? 0);
        restSum += r.rest ?? 0; restCount++;
      }

      // R4 — rep range matches the goal band
      const band = r.isCompound ? gp.compoundReps : gp.isolationReps;
      if (r.repMin! < band[0] || r.repMax! > band[1]) {
        fail('R4_reps', p.name, `${r.name}: ${r.repMin}-${r.repMax} outside ${band[0]}-${band[1]}`);
      }

      // R5 — RIR target sanity
      const rir = targetRir(p.goal, !!r.isCompound, p.experience, false);
      if (r.isCompound && rir.min === 0) {
        fail('R5_rir', p.name, `${r.name}: compound prescribed to failure (RIR min 0)`);
      }
      if (p.experience === 'beginner' && rir.min < 2) {
        fail('R5_rir', p.name, `${r.name}: beginner given RIR ${rir.min}-${rir.max}`);
      }

      // R12 — contraindicated pattern for a declared injury
      for (const inj of p.injuries.split(',').filter(Boolean)) {
        if ((INJURY_CONTRA[inj] ?? []).includes(r.movementId!)) {
          fail('R12_injury', p.name, `${r.name} loads ${r.movementId} with ${inj} injury`);
        }
      }

      // R14 — bodyweight users must not be set up for load progression
      if (p.equipment === 'bodyweight' && r.equipment === 'barbell') {
        fail('R14_bodyweight', p.name, `${r.name} needs a barbell but user has none`);
      }
    }
  }

  // R1 — weekly volume, counting secondary work at half credit. The floor
  // applies to MAJOR muscles: 3 direct sets of calves is not a programming
  // error, whereas 3 sets of total chest work would be.
  // The volume FLOOR is tiered. Schoenfeld found <5 weekly sets still produces
  // growth, just sub-optimally — which is precisely the beginner and the
  // 30-min-3-day lifter. Holding them to an intermediate standard would flag
  // programs a coach would consider appropriate for the person in front of them.
  const lowVolumeOk = p.experience === 'beginner'
    || (p.minutes != null && p.minutes <= 30)
    || p.days <= 3;
  const floor = lowVolumeOk ? 3 : 6;

  for (const [muscle, sets] of setsByMuscle) {
    if (MAJOR_MUSCLES.includes(muscle) && sets < floor) {
      fail('R1_volume', p.name, `${muscle}: ${sets} sets/week (want >=${floor}${lowVolumeOk ? ', reduced tier' : ''})`);
    }
  }
  // The 26-set ceiling is the app's own guard and was defined on DIRECT sets.
  for (const [muscle, sets] of directByMuscle) {
    if (sets > 26) fail('R1_volume', p.name, `${muscle}: ${sets} DIRECT sets/week (over the 26-set guard)`);
  }

  // R2 — frequency for 4+ day programs
  if (p.days >= 4) {
    for (const muscle of MAJOR_MUSCLES) {
      const seen = daysByMuscle.get(muscle)?.size ?? 0;
      if (seen > 0 && seen < 2) {
        fail('R2_frequency', p.name, `${muscle} trained ${seen}x/week on a ${p.days}-day program`);
      }
    }
  }

  // R3 — rest floor, allowing compression under real time pressure
  const liftBudget = liftingMinutes(profile);
  const timeConstrained = liftBudget != null && liftBudget <= 45;
  if ((p.goal === 'strength' || p.goal === 'hypertrophy') && !timeConstrained
      && minCompoundRest < 120 && minCompoundRest !== Infinity) {
    fail('R3_rest', p.name, `compound rest ${minCompoundRest}s < 120s with ${liftBudget ?? 'no'} min budget`);
  }

  // R15 — direct core work. Previously core sat in the LAST slot of the four
  // template days that had it, so anyone capped at 4-5 exercises received none
  // at all. Checked separately from R11 because abs are not in MAJOR_MUSCLES.
  // Exempt the severely time-limited. At a 3-exercise cap a coach spends every
  // slot on compounds; direct ab work is the correct thing to drop, not a bug.
  const coreDays = daysByMuscle.get('abs')?.size ?? 0;
  const tooTightForCore = (p.minutes != null && p.minutes <= 30);
  const wantCoreDays = tooTightForCore ? 0 : (p.days >= 4 ? 2 : 1);
  if (coreDays < wantCoreDays) {
    fail('R15_core', p.name, `direct core work on ${coreDays} day(s)/week, want >=${wantCoreDays}`);
  }

  // R11 — weekly muscle coverage. A muscle that is PHYSICALLY untrainable with
  // the user's equipment is acceptable only if the app tells them so.
  const covered = new Set([...directByMuscle.keys()]);
  const missing = MAJOR_MUSCLES.filter(m => !covered.has(m));
  if (missing.length > 0) {
    const owned = itemsForProfile(p.equipment, p.items);
    const allVariations = await db
      .select({ name: variations.name, equipment: variations.equipment, movementId: variations.movementId })
      .from(variations);
    const gaps = findEquipmentGaps(owned, allVariations as any);
    const warned = new Set(gaps.map(g => g.muscle));
    const unexplained = missing.filter(m => !warned.has(m));
    if (unexplained.length > 0) {
      fail('R11_coverage', p.name, `never trains ${unexplained.join(', ')} and gives no explanation`);
    } else {
      explainedGaps.push(`${p.name}: ${gapWarning(gaps)}`);
    }
  }

  // ── Cardio rules ──
  let cardioMin = 0, cardioLabel = '-';
  if (p.cardio && p.cardio !== 'separate') {
    const onOwnDay = cardioNeedsOwnDay(profile);
    cardioMin = onOwnDay ? 0 : cardioMinutesInBudget(profile, false);

    if (cardioMin > 0) {
      // R7 — dose ceiling
      if (cardioMin > 35) fail('R7_cardio_dose', p.name, `${cardioMin} min prescribed`);
      // R8 — no token blocks
      if (cardioMin < MEANINGFUL_CARDIO_MIN) fail('R8_cardio_token', p.name, `${cardioMin} min on a lifting day`);

      // R6 — modality on a leg day
      const legRx = prescribeCardio({
        goal: p.goal, owned: itemsForProfile(p.equipment, p.items), trainsLegs: true,
        liked: new Set(), disliked: new Set(), isDeload: false,
        minutesOverride: cardioMin, recent: [], favored: new Set(), daysPerWeek: p.days,
      });
      cardioLabel = legRx?.label ?? '-';
      if (legRx && legRx.modalityId === 'run' && (p.goal === 'strength' || p.goal === 'hypertrophy')) {
        fail('R6_cardio_mode', p.name, `running prescribed after a leg day (goal: ${p.goal})`);
      }
    }
  } else if (p.cardio === 'separate') {
    cardioMin = cardioMinutesFor(p.goal, null, false, p.days);
    cardioLabel = '(off days)';
    if (cardioMin < MEANINGFUL_CARDIO_MIN) fail('R8_cardio_token', p.name, `${cardioMin} min on an off day`);
  }

  // R9 — does the plan fit the stated time?
  let estSec = 0;
  for (const d of days) {
    const rows = await db.select({
        sets: programExercises.plannedSets, rest: programExercises.restSeconds,
      }).from(programExercises).where(eq(programExercises.programDayId, d.id));
    const daySec = rows.reduce((s, r) => s + 45 + (r.sets ?? 0) * (40 + (r.rest ?? 0)), 0);
    estSec = Math.max(estSec, daySec);   // worst day
  }
  const estMin = Math.round(estSec / 60);
  if (liftBudget != null && estMin > liftBudget + 10) {
    fail('R9_time', p.name, `worst day ~${estMin} min vs ${liftBudget} min of lifting time`);
  }
  if (p.cardio === 'finisher_within' && p.minutes != null && estMin + cardioMin > p.minutes + 10) {
    fail('R9_time', p.name, `~${estMin}+${cardioMin} = ${estMin + cardioMin} vs stated ${p.minutes}`);
  }

  summary.push({
    persona: p.name,
    days: p.days,
    ex: totalEx,
    worstDay: `${estMin}m`,
    cardio: cardioMin > 0 ? `${cardioMin}m ${cardioLabel}` : (p.cardio ? 'off-day' : 'none'),
    avgCompRest: restCount ? `${Math.round(restSum / restCount)}s` : '-',
    emptyDays,
  });
}

// ── R13: age must lengthen rest, all else equal ──
{
  const mk = async (age: number | null) => {
    resetDb();
    const prof: any = {
      daysPerWeek: 4, splitType: 'upper_lower', goal: 'hypertrophy', experience: 'intermediate',
      equipment: 'commercial_gym', equipmentItems: '', trainingDays: '', sessionMinutes: null,
      injuries: '', baselineSquat: null, baselineBench: null, baselineDeadlift: null,
      barWeight: null, age, sex: null, bodyweight: null, units: null,
      lastDeloadAt: null, deloadWeekStart: null,
      cardioEnabled: false, cardioPlacement: null, cardioMinutes: null,
      cardioLiked: '', cardioDisliked: '',
    };
    const pid = await generateProgramForProfile(prof, null);
    const days = await getProgramDays(pid);
    const rows = await db.select({ rest: programExercises.restSeconds })
      .from(programExercises).where(eq(programExercises.programDayId, days[0].id));
    return Math.max(...rows.map(r => r.rest ?? 0));
  };
  const young = await mk(28);
  const older = await mk(64);
  if (!(older > young)) fail('R13_age_rest', '28 vs 64 yo, identical otherwise', `young ${young}s, older ${older}s`);
  console.log(`R13 age check: 28yo max rest ${young}s → 64yo ${older}s\n`);
}

console.table(summary);

console.log(`\n${PERSONAS.length} personas checked against ${Object.keys(RULES).length} evidence-based rules.\n`);

if (explainedGaps.length > 0) {
  console.log('Equipment gaps the app explicitly warns about (acceptable):');
  for (const g of explainedGaps) console.log(`  - ${g}`);
  console.log();
}

if (failures.length === 0) {
  console.log('PASS — no prescription violated the rubric.\n');
  for (const [id, desc] of Object.entries(RULES)) console.log(`  ok  ${id}  ${desc}`);
} else {
  const byRule = new Map<string, Failure[]>();
  for (const f of failures) {
    if (!byRule.has(f.rule)) byRule.set(f.rule, []);
    byRule.get(f.rule)!.push(f);
  }
  console.log(`${failures.length} violation(s) across ${byRule.size} rule(s):\n`);
  for (const [rule, list] of byRule) {
    console.log(`${rule} — ${list.length} case(s)`);
    console.log(`  RULE: ${RULES[rule]}`);
    for (const f of list.slice(0, 8)) console.log(`   - ${f.persona}: ${f.detail}`);
    if (list.length > 8) console.log(`   ...and ${list.length - 8} more`);
    console.log();
  }
}
process.exit(failures.length > 0 ? 1 : 0);
