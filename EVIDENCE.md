# Prometheus — evidence basis for the coaching parameters

Every number the coach uses, what the research says, and where we agree or
deliberately diverge. Written for review by a qualified coach (CSCS/CPT) and
for anyone who wants to know why the app prescribes what it does.

Last checked against sources: July 2026.

---

## 1. Weekly volume (sets per muscle per week)

**In the app:** `db/program.ts` — templates give roughly 10–20 hard sets per
major muscle per week at intermediate level. `experienceMult` scales this:
beginner ×0.75, intermediate ×1.0, advanced ×1.25. The audit
(`tools/sim/coach_audit.ts`) fails any archetype below 4 or above 26 sets.

**What the research says:** Schoenfeld and colleagues' dose-response
meta-analysis found <5 weekly sets produces growth but is not optimal, 5–9
produces more, and ≥10 produced the best results — which is why 10 sets per
muscle per week became the common benchmark. Later work (Baz-Valle et al.,
and the 2025 Pelland dose-response meta-regressions) shows diminishing and
sometimes reversed returns at very high volumes, attributed to accumulated
fatigue and reduced per-set effort.

**Verdict: aligned.** Our target band sits in the well-supported range, our
upper guard reflects the diminishing-returns finding, and the beginner
reduction matches the finding that lower volumes still work well for novices.

---

## 2. Training frequency (times per muscle per week)

**In the app:** the audit requires ≥2× per week per major muscle for anyone
training 4+ days. Splits are chosen to produce this: full body below 4 days,
upper/lower at 4, PPL on a rotating 6-day cycle at 5–6.

**What the research says:** volume-equated comparisons favor twice-weekly over
once-weekly (effect sizes 0.49 vs 0.30 in Schoenfeld's frequency meta-analysis).
Newer analyses frame frequency as *how you distribute* a given weekly volume
rather than an independent driver of growth.

**Verdict: aligned** — and the framing matches ours: the app sets volume first,
then distributes it across the week.

---

## 3. Rest periods

**In the app:** `GOAL_PARAMS` — hypertrophy 150s compound / 75s isolation;
strength 210s / 90s; fat loss 90s / 60s; general 120s / 75s. Compressed under
short session budgets (with a 120s floor for strength), extended ~20% for
lifters 55+.

**What the research says:** the traditional NSCA hypertrophy recommendation is
30–90s, based largely on acute hormonal responses. That rationale has been
undercut — transient post-exercise hormone elevations appear not to drive
hypertrophy. Newer work (Schoenfeld's 1 vs 3 minute trial, Grgic's reviews, and
a 2024 Bayesian meta-analysis) finds longer rest equal or superior for trained
lifters, while both work for novices.

**Verdict: deliberate divergence from the older guideline, aligned with newer
evidence.** We use ~2.5 min on compounds rather than 30–90s. A reviewer should
know this is a choice, not an oversight. Fat-loss rest is shorter by design —
density serves that goal, with the tradeoff acknowledged.

---

## 4. Rep ranges

**In the app:** strength 3–6 compound / 8–12 isolation; hypertrophy 6–10 / 10–20;
fat loss 8–15 / 12–20; general 8–12 / 10–15.

**Basis:** the standard strength–hypertrophy–endurance continuum. Current
evidence supports hypertrophy across a wide loading range when sets are taken
close to failure, so the ranges are treated as targets rather than requirements.

**Verdict: aligned, conservative.**

---

## 5. Progression model

**In the app:** `db/progression.ts` — double progression. Hit the top of the
rep range on all sets → add load (+5 lb upper, +10 lb lower) and reset to the
bottom of the range. Otherwise chase one more rep at the same load. Beginners
get per-session linear progression while effort stays moderate.

**Basis:** double progression and novice linear progression are long-standing,
widely taught programming methods. The load increments match the smallest
practical plate/dumbbell jumps.

**Verdict: aligned with standard practice.** Not derived from a single trial.

---

## 6. Autoregulation and proximity to failure

**In the app:** proximity to failure now runs as a **closed loop** — prescribed,
then reported, then acted on.

1. **Prescribed** (`db/rir.ts`): every exercise card carries a target, e.g.
   "Leave 1-2 reps in reserve." Targets are 1–2 RIR for hypertrophy compounds,
   0–1 for hypertrophy isolation, 2–3 for strength (bar speed and technique
   hold up across heavy sets), 2–3 for fat loss and general fitness, **+1 RIR
   for beginners** (technique before intensity), and **4–5 during a deload**.
2. **Reported:** the 1–5 rating is now labelled in RIR terms — Easy (5+ left),
   Light (4 left), Solid (3 left), Hard (1–2 left), Max (nothing left) — and
   the prompt asks "How many reps did you have left?"
3. **Acted on** (Rule 2a in `progression.ts`): reporting 4+ reps left while
   still hitting the rep floor means the load was below the prescription, so
   the coach adds load immediately instead of waiting for the rep range to top
   out. Objective reps still outrank the rating when they conflict.

**What the research says:** the literature quantifies proximity to failure in
RIR, with trials comparing 0, 1, and 2 RIR against training to failure.
Prescribing the target is what makes RIR a programming variable rather than a
diary entry.

**Gap: closed, with a caveat.** The 1–5 rating is a mapped approximation of RIR,
not a validated instrument, and self-reported RIR is known to be less accurate
in novices — which is why beginners are given a more conservative target. Load
convergence was verified: across five capacity profiles (25 lb lateral raise to
315 lb squat), Rule 2a settles at 100% of true capacity with zero overreach
sessions (`tools/sim/rir_stress.ts`).

---

## 7. Deloads

**In the app:** deloads are now both reactive **and** scheduled.

- **Reactive:** two consecutive max-effort sessions without rep progress (~5%
  back-off), or failing the rep floor at maximum effort (~10% back-off).
  Layoffs of 2+ weeks also reduce load.
- **Scheduled** (`db/deload.ts`): after **≥5 weeks trained** and **≥6 weeks
  since the last deload**, the coach surfaces a suggestion at the start of a
  training week. Accepting scales the week to **60% of working sets at 90% of
  load** and raises the RIR target to 4–5. Declining ("Keep pushing") is a
  first-class option and the suggestion returns later — the user is never
  forced into a light week.

**What the research says:** accumulated fatigue from training without full
recovery eventually necessitates a deload; otherwise it progresses toward an
overtrained state. Planned lighter weeks every ~4–8 weeks are common practice.

**Gap: closed.** A lifter who never stalls now gets offered a deload on
schedule. The design choice worth flagging for a reviewer: it is a
**suggestion, not an imposition**, on the view that adherence matters more than
protocol purity and a user who feels fresh should not be forced to back off.

---

## 8. Demographics

**In the app:** age adjusts rest (55+). Sex sets the default barbell weight for
plate math. Bodyweight is stored and shown to the AI coach. **None of the three
alter sets, reps, or load prescriptions.**

**Rationale:** the progression engine autoregulates from the user's own logged
performance, which already reflects whatever capacity a demographic formula
would estimate. Measuring beats predicting. This matches how Fitbod and Alpha
Progression operate.

**Verdict: defensible design choice**, stated here so a reviewer can challenge
it if they disagree.

---

## 9. Cardio and the interference effect

**In the app:** cardio is **opt-in at intake** (default suggested by goal), always
placed **after** the lift, and prescribed by `db/cardio.ts` — the coach picks a
modality and duration; the user logs actual minutes, swaps the activity, or skips.
There is no progression engine on cardio.

### 9a. Modality, order, and body-part specificity

| Finding | Source | How the app uses it |
|---|---|---|
| Running produces significant decrements in hypertrophy *and* strength; cycling does not | Wilson et al. 2012 meta-analysis (21 studies, 422 effect sizes) | Running is penalised (−25) when the goal is strength or hypertrophy |
| Interference is largely **body-part specific** — lower body affected, upper body spared | Wilson et al. 2012 | Modality penalties apply only on days that trained legs; upper-body days are unpenalised |
| Lifting **before** endurance beats the reverse for lower-body dynamic strength (~6.9%); if reversed, separate by 3+ h | Eddens et al. 2018, *Sports Medicine* | Cardio is **always** placed after the lift. Not user-configurable |
| Power is the most-affected outcome | Wilson et al. 2012 | Contributes to the conservative dose for strength-focused users |

### 9b. Duration — how the minutes are actually derived

Per-session minutes are **not** arbitrary constants. They are a weekly dose
divided by the user's training days, then capped below the duration at which
interference appears.

**The dose-response evidence:**

- Wilson et al. found endurance **duration** correlates negatively with
  hypertrophy, strength, and power (r = **−0.29 to −0.75**), and **frequency**
  likewise (r = −0.26 to −0.35). Negative strength outcomes emerge beyond
  roughly **30–45 min per session**; keeping endurance to ≤3 sessions/week
  reduces incompatibility.
- **WHO 2020:** 150–300 min/week moderate, or 75–150 min/week vigorous, for
  adults.
- **ACSM position stand (weight loss):** 150–250 min/week produces only *modest*
  weight loss; **>250 min/week** is associated with *clinically significant*
  loss.

**Weekly targets, and why:**

| Goal | Weekly target | Per-session cap | Basis |
|---|---|---|---|
| Strength | 75 min | 20 min | WHO vigorous lower bound. Lowest dose — interference is worst for strength and power |
| Hypertrophy | 90 min | 25 min | Deliberately below the WHO moderate floor; the lifting is the goal |
| General fitness | 150 min | 30 min | Targets the WHO moderate floor directly |
| Fat loss | 250 min | 35 min | Targets the ACSM clinically-significant threshold |

Per-session = `clamp(weekly ÷ training days, 10, cap)`, rounded to 5 minutes.
This means a 2-day lifter gets longer blocks than a 6-day lifter — the same
weekly dose across fewer slots. It is **stable for any given user**, since goal
and frequency don't change between sessions.

**Two shortfalls the app states rather than hides.** The per-session cap means
gym finishers alone cannot always reach the guideline:

- Fat loss maxes at 210 min/week (6 × 35), short of ACSM's 250.
- Strength and hypertrophy sit **below** the WHO floor by design.

The cardio card reports the weekly total and names the gap — e.g. *"140
min/week from training. Research links 250+ min/week to meaningful fat loss —
walking on off days closes the gap."* Quietly under-delivering against a
guideline the app itself cites would be worse than admitting the trade.

### 9c. Design choices worth challenging

1. **Order is not user-configurable.** Placement (finisher / separate days) is a
   lifestyle question and belongs to the user; order within a session is a
   settled empirical question and does not.
2. **No cardio progression.** Prescribed and recorded, not autoregulated. This
   diverges from how the app treats lifting.
3. **Deloads cut cardio too** (×0.6, min 10 min) — cardio is load.
4. **Variety and learned preference have no research basis.** The coach rotates
   modalities and biases toward what the user repeatedly picks, because a
   prescription that gets ignored is worth nothing. Both rank *below* the
   interference rules.
5. **The session-time budget is the user's to allocate** — "added on top" vs
   "inside my time", asked at intake. A 25-min lifting floor protects the
   session; when it conflicts with a tight budget the **cardio** is trimmed
   rather than the user's stated total exceeded.
6. **Rest days are read back from intake**, with a short recovery note. Training
   anyway remains one tap away.

**Gap: real.** Intensity is prescribed only as easy/moderate/vigorous, with no
heart-rate or pace anchoring. Modality scoring weights are reasoned from the
findings above, not fitted to data. The weekly targets are defensible readings
of the guidelines, but the mapping from "goal" to "weekly minutes" is a design
judgement no trial has validated.

---

## 9d. Does the session fit the time the user gave?

**In the app:** the exercise count comes from `maxExercisesForMinutes(minutes,
goal, age, experience)`. It divides the available lifting minutes by an estimated
cost per exercise, because rest is the dominant term and rest varies enormously
by goal — strength rests 210s on compounds against fat loss's 90s.

| Goal | Est. minutes per exercise |
|---|---|
| Strength | 13 |
| Hypertrophy | 10 |
| General fitness | 9 |
| Fat loss | 8 |

Adjusted ×1.2 for age 55+ (longer rests) and ×1.2 / ×0.85 for advanced /
beginner (experience scales set count, and more sets means more rest periods).
Floor of 3 exercises, and at 6+ the templates rather than the clock become the
constraint.

**Why this exists.** The previous version returned a flat count per time tier
(60 min → 5 exercises) regardless of goal, age, or experience. A sweep of all
3,600 intake combinations (`tools/sim/contradiction_audit.ts`) found **161
combinations where the planned session overran the user's stated time**, worst
case a 60-minute strength session planned to run ~72 minutes. Accounting for
goal fixed 91 of them; accounting for experience fixed the rest. The audit now
reports zero contradictions across all 3,600 combinations, and the equipment
coverage audit still shows zero empty days across 30 setups.

**Also fixed:** rest compression was keyed off the user's *total* session budget
rather than the *lifting* budget, so a 60-minute user with cardio "inside my
time" — who actually has ~45 minutes to lift — got no compression at all.

**No token prescriptions.** If a user asks for cardio "inside my time" but the
session is too short to hold a real block, the app does **not** squeeze in a
5-minute token. `MEANINGFUL_CARDIO_MIN = 10` — below that, cardio is moved to the
user's off days and the intake says so up front.

Worth noting the nuance: the **2018 US Physical Activity Guidelines removed the
old 10-minute minimum bout requirement** — bouts of any length contribute to
accumulated weekly volume. So a 5-minute block is not literally without value.
But that finding concerns incidental daily activity, not what a coach should
prescribe. No trainer given "30 minutes total, wants lifting and cardio" would
answer "lift 25, cardio 5"; they would say both don't fit today. The threshold
encodes the coaching judgement, not the physiology.

**Gap: real.** The per-exercise estimates are calibrated against the app's own
rest and set parameters, not measured against real users' session durations. A
lifter who rests longer than prescribed will still overrun.

---

## 9e. Exercise selection quality

**In the app:** `scoreVariation()` ranks candidates by equipment match, then a
`STAPLES` keyword boost ("is this a real version of the movement?"), then a
`CANONICAL` priority list ("which one?"), then penalties for specialty variants,
beginner-unsafe movements, and qualifier count. Ties break by shortest name.
`pickVariation()` applies a **quality floor**: a candidate scoring below zero is
skipped rather than programmed.

**Why the CANONICAL list exists.** STAPLES matches by substring, so "Barbell Hack
Squat" and "Barbell Squat" both matched `'barbell squat'` and scored identically —
whichever the database returned first became the prescription. The selection audit
(`tools/sim/selection_audit.ts`) found **108 such ties** across 330 movement ×
equipment × experience combinations, including "Lying Cambered Barbell Row" beating
"Bent Over Barbell Row", and "Barbell Glute Bridge" beating "Barbell Hip Thrust".

**Why the quality floor exists.** Without a leg extension machine, the only
quad-isolation option in the library is the sissy squat — knee-intensive and
genuinely advanced — and it was being handed to beginners. A coach without that
machine adds a squat or lunge set; they do not prescribe sissy squats. The slot now
skips, which is safe because quad isolation is optional when squats and lunges are
present. Verified: all 30 equipment setups still produce zero empty days.

**Audit result:** 139 issues → 0 across four categories (obscure top pick,
beginner given an advanced movement, bodyweight chosen over an available loaded
option, tie broken by query order).

**Gap: real.** The CANONICAL and penalty lists are hand-authored from what a coach
would reach for. They cover the ~22 movement patterns the templates use; a
variation whose name avoids every keyword can still rank oddly. The audit checks
selection against keyword heuristics, not against a professional's judgement.

---

## 9f. Split viability

**In the app:** `resolveSplit()` maps the user's choice to a split, then
`splitIsViable()` checks the user's **equipment** can actually fill it. If not,
the program falls back to full body, whose templates spread across every pattern
and so survive a thin equipment pool.

**Why it exists.** Two guardrails now sit on split selection:

1. Push/Pull/Legs below 3 days/week never trains legs → overridden to full body.
2. A split the equipment cannot fill → overridden to full body.

The second was found by extending the audits to vary `splitType`. Every persona
had used `'coach_decides'`, so Upper/Lower, PPL, and Full Body were only tested
where the coach happened to select them. A user who **explicitly picks** PPL on
bodyweight-only equipment received a **pull day containing one exercise** — every
horizontal-row variation needs an anchor point, and the 6-day PPL cycle then
divides the remaining pull pool across two days.

**Audit coverage after the fix:**

| Audit | Combinations | Split varied |
|---|---|---|
| contradiction_audit | 14,400 (was 3,600) | yes |
| coverage | 120 (was 30) | yes |
| trainer_rubric | 86 personas (was 31) | yes |
| selection_audit | 330 | n/a — ranks movements, not days |

Coverage also now fails on a **1-exercise** day, not only a zero-exercise one.
The original check would have passed the bug that motivated this section.

**Verdict: the split is a preference the app honours where it can.** Overriding
it is limited to cases where the user's own constraints make their choice
unbuildable, matching the existing PPL-below-3-days precedent.

---

## 9g. Direct core work

**In the app:** core sits at slot 4–6 of the day templates and appears on Lower
A, Lower B, Pull A, Legs B, Full Body A, B and D — reaching **≥1×/week for
everyone and ≥2×/week at 4+ training days**, matching the frequency logic applied
to every other muscle. Rubric rule R15 enforces it.

**Why it changed.** Core previously appeared on only 4 of 16 template days and was
the **last slot** in every one. Slots truncate from the bottom under a time
budget, so a 45-minute user capped at 5 exercises received **zero direct ab work,
ever** — as did every Push, Pull, and Upper day regardless of time. This is the
same failure mode as the hip-hinge issue in §9f: correct content, fatal position.

Freeing the slot on Pull A also removed a genuine redundancy — that day carried
**two separate biceps-curl variations** alongside two heavy pulls.

**Exemption:** sessions of ≤30 minutes are capped at 3 exercises, and a coach
spends all three on compounds. Dropping direct ab work there is correct
prioritisation, not a gap, so R15 does not require it.

**Regression caught during the fix:** promoting core to slot 5 of Full Body A
pushed lateral raises to slot 6, where they truncate — removing the only direct
shoulder work a 2-day full-body user gets. Core was moved to Full Body B and D
instead, which have no shoulder slot to displace. Rule R11 caught this.

---

## 9h. Custom exercises in the coach's pool

**In the app:** a user-added exercise is a new *variation* of an existing
movement pattern, so it enters the same pool the coach ranks from. Two
adjustments make it behave sensibly:

1. **It bypasses the equipment filter.** `fitsOwnedItems` parses an exercise
   NAME to infer requirements, so a custom "Leg Extension Machine" was demanding
   a `leg_extension_machine` item the user had never ticked — and got filtered
   straight back out. Adding an exercise *is* the statement that you have access
   to it, and that is stronger evidence than the checklist.
2. **It carries a +18 bonus** (`CUSTOM_BONUS`), sized to sit between two failure
   modes. Too high and a user's "Belt Squat Machine" displaces the barbell squat
   — adding an exercise is not a request to make it your main lift. Too low and
   the feature is decorative: it lives in the library and the coach never uses
   it. At +18 it comfortably beats *nothing* and comfortably loses to a canonical
   lift, which carries a staple bonus (+28) plus a canonical bonus (up to +16).

**Measured behaviour:**

| Situation | Custom score | Best built-in | Programmed? |
|---|---|---|---|
| Custom squat machine vs the barbell squat | 26 | 84 | No — correct |
| Custom leg-extension machine, home gym with no built-in option | 40 | none viable | **Yes** — fills a real gap |

**Verdict: the coach uses a custom exercise on merit, not on authorship.** It
wins where the user has no built-in option for that movement pattern, and loses
where a canonical lift exists. Pinned by `tools/sim/custom_exercise_test.ts`.

**Gap: real.** The bonus is a fixed constant. A better version would let a custom
exercise *earn* rank — a user who logs one repeatedly has demonstrated it is a
real, available machine — mirroring the revealed-preference mechanic already used
for cardio modalities. Not built.

---

## 9i. Rotation vs calendar scheduling

**In the app:** `getNextSession()` is **rotation-based** — it finds the most
recent completed session belonging to the program and returns the next day in
sequence, wrapping at the end. Training days chosen at intake drive rest-day
detection and reminders, but they do **not** pin a specific session to a
specific weekday.

**Why rotation rather than a fixed calendar.** If Monday were hard-wired to Upper
A, a user who habitually misses Mondays would **never train Upper A**. Their
weekly balance would silently collapse toward whichever days they reliably make.
Rotation converts a missed day into a shift rather than a deletion, which is what
protects the ≥2×/week per-muscle frequency the program is built around (§2).

Coaching practice agrees: a rotation survives real schedules, whereas a fixed
calendar throws the week out of alignment the moment one session is missed.

**A note on presentation.** Opening the app on a Friday with no completed
sessions shows "Upper A" — correct (the rotation starts at index 0) but
potentially surprising if you expect the session to be date-derived. Showing the
week position on the today card was tried and removed as noise; the coach note
already carries "session N of M this week" for anyone who wants it.

**Gap: acknowledged.** A user who wants a strict weekday-to-session mapping
cannot have one. That is a deliberate trade in favour of weekly balance, not an
oversight, and is the kind of choice a reviewer may reasonably challenge.

---

## 9j. Warm-up sets

Ramp sets are prescribed for the first compound of a session, scaled to the
load, and a single primer set for later compounds.

**Why scaled rather than fixed.** The gap that needs bridging grows with the
weight. A fixed two-set ramp at 50% / 75% is reasonable at 135 lbs and poor at
405: the last ramp set lands at 305 and the work set at 405, a 100 lb step with
nothing between. The ramp now adds steps as the load rises, holding the largest
step to roughly 15% of the working weight:

| Working weight | Ramp | Largest step |
|---|---|---|
| 65 lbs  | 35x8, 50x4                  | 15 lbs |
| 135 lbs | 55x8, 80x5, 110x3           | 30 lbs |
| 225 lbs | 90x8, 125x5, 160x3, 190x2   | 35 lbs |
| 405 lbs | 160x8, 225x5, 285x3, 345x2  | 65 lbs |

**Why only the first exercise gets a full ramp.** After the opening compound the
lifter is warm; the standard practice is one primer set to groove the pattern,
not a second full ramp. Four ramp sets on the third exercise spends session time
without adding readiness.

**What they are not.** Warm-ups are display-only: never persisted, never counted
toward volume, never seen by the progression engine. Isolation work and loads
under 60 lbs get none. The whole feature is a settings toggle, on by default,
because experienced lifters warm up their own way.

Verified by `tools/sim/warmup_test.ts` (22 assertions).

## 9k. Swap adjusts the prescription, not just the name

Swapping an exercise used to rewrite the rep range and nothing else. Rest and
set count were inherited from the exercise being replaced, which is wrong in
both directions: swapping a barbell squat for a leg extension left an isolation
movement resting 150 seconds, and swapping the other way left a heavy compound
resting 75 seconds and short a set.

`calcSwapRestAndSets()` now recomputes rest from the goal profile, applies the
55+ rest bump and the time-budget compression the generator uses, and adjusts
set count when the swap crosses the compound/isolation line (compounds floor at
3 sets, isolation drops one). Same-type swaps keep the calibrated set count.

## 9l. Exercise order

Order is prescription, not presentation. Compounds are done first, while the
lifter is fresh, and accessories that pre-fatigue a later lift are not placed
ahead of it.

Two separate checks, because they catch different failures:

- `order_audit.ts` verifies the 16 **templates**. No compound follows an
  isolation, and no accessory precedes a compound it would pre-fatigue (lateral
  raises before overhead press, leg curls before hinges, curls before rows,
  direct core before squats and hinges — a fatigued core ahead of a loaded
  squat is a safety issue, not just a performance one).
- `runtime_order_audit.ts` verifies what the generator actually **builds** across
  40 randomised personas and 157 sessions, because equipment limits, injuries
  and time budgets all force substitutions after the template is chosen.

The runtime audit found a real bug the template audit could not see. A
lower-back injury substitutes the hip hinge for a leg curl, and the leg curl
inherited the hinge's early slot — so an injured lifter squatted *after* a
hamstring isolation, pre-fatigued for the heaviest lift of the day. Nine of 157
sessions were affected, all of them injury cases. Sessions are now stably sorted
compounds-first before insertion: a no-op for the healthy majority, a fix for
exactly the displaced cases.

The same audit surfaced a second defect. The exercise importer maps by primary
muscle, so every chest-primary movement became a "horizontal push" — dumbbell
flyes included. 31 of 552 imported exercises were misfiled onto compound
movements (flyes, shrugs, pullovers, kickbacks, pushdowns). Left alone, a fly
could be selected *as* the day's press, inherit compound sets and rest, and —
once sessions sort compounds first — open the session. Those names are now
scored out of contention for compound slots while remaining fully available in
the library and as swap options, since they are real exercises that simply are
not the primary lift.

## 9m. Chest isolation

Chest was the only upper-body muscle in the app with no isolation slot.
Shoulders had lateral raises, rear delts had reverse flyes, arms had curls and
extensions. Chest had pressing and nothing else, which capped it at one
exercise per upper day.

Measured on a 4-day upper/lower hypertrophy program, before the fix. Sets are
counted FRACTIONALLY — 1.0 for the movement's primary muscle, 0.5 for each
secondary — because the 2025 Pelland dose-response meta-regression compared
total, direct and fractional counting across 67 studies and found fractional
best predicted both hypertrophy and strength outcomes:

| Muscle | Fractional sets/week |
|---|---|
| Hamstrings | 16.5 |
| Shoulders | 15 |
| Quads | 14.5 |
| Glutes | 11.5 |
| Biceps | 10.5 |
| Triceps | 10.5 |
| **Chest** | **6.0** |

The metric matters, and it matters in the direction that makes this finding
stronger rather than weaker. Triceps and delts look thin on direct sets alone
and are in fact well fed by pressing; glutes look almost untrained and are fed
by every squat and hinge. Chest is the one muscle that receives essentially no
secondary volume from anything, so for chest the direct count and the fractional
count are the same number. Under the metric the evidence supports, chest was the
only muscle in the program below the benchmark — by a wide margin, and not
because a user asked for more chest work.

Section 1 of this document commits to ~10 sets per muscle per week as the
benchmark, on the Schoenfeld dose-response finding that ≥10 produced the best
results. Chest sat at 6. It never tripped an audit because the volume rule only
fails below 4 — a floor chosen to accommodate beginners and severely
time-limited users, which turned out to be too permissive to catch a
structurally under-served muscle.

Compounding it, all 17 chest isolation exercises in the library (Dumbbell Flyes,
Cable Crossover, Butterfly, pec deck) were filed by the importer under
"Horizontal Push", a compound movement, because it maps by primary muscle alone.
The only slot they could occupy was the day's main press. So they were either a
poor substitute for the bench or — after section 9l scored accessories out of
compound slots — unreachable entirely.

**Fix.** A `Chest Fly` isolation movement now exists, the importer routes
flyes/crossovers/pec deck onto it (checked before the incline/decline branch, so
"Incline Dumbbell Flyes" is correctly a fly and not a press), and a chest
isolation slot leads the isolation block on all three upper days and both push
days.

**Why it leads the isolation block.** Slots truncate from the bottom under a
time budget, so position decides what survives. Ordering within the block is by
how much *indirect* work the muscle already receives: triceps pick up 9–20
secondary sets a week from pressing and delts pick up 6–12, while chest picks up
zero from anything. The muscle with no other source of stimulus is the one that
should survive truncation.

Result: 6 → 12 direct sets/week on 4-day upper/lower, and 14 → 20 on 6-day PPL.
Both sit inside the rubric's 4–26 band; 20 is at the upper end, consistent with
PPL being a press-heavy split by design.

**Delivery.** Variation rows are only imported on first launch, so changing the
importer fixes new installs and does nothing for existing users. `remapChestFlies`
repoints the affected rows on an existing database, gated on a single indexed
lookup that self-disables after it runs. Custom exercises are matched by id
against the importer's own output, so a user-created "Cable Fly" is never
touched. Verified by `tools/sim/seed_upgrade_test.ts`, which builds the old
state deliberately and runs the seeder the way a real launch would — the only
test here that does not start from a fresh database.

Separately, programs were written once at setup and never rebuilt, so a template
improvement could not reach anyone already using the app without re-running the
entire intake. Settings now has **Rebuild my program**, which regenerates from
the saved profile. It ends the old program and starts a new one; logged sessions
and sets live in separate tables and survive.

## 9n. Volume balance audit, and a correction

Section 9m was found by hand-probing a single profile after a user questioned
one workout. That is luck, not method. This audit generalises it: 381
configurations spanning every split, 2–6 days, three equipment levels, five time
budgets, four goals and three experience levels, measuring fractional sets per
muscle in each.

It enforces two different things, because one alone is insufficient:

- **Absolute** — a lifter with the days, time and equipment to earn full volume
  (4+ days, no session cap, non-beginner, full gym) should reach ~10 fractional
  sets/week for every major muscle.
- **Relative** — in *any* configuration, no major muscle may fall below 40% of
  the median major muscle in the same program. A 2-day beginner cannot reach 10
  sets for everything and should not be judged as if they could; but they should
  not get 12 sets of quads and 3 of chest either.

The relative check is the one that would have caught the chest gap. The trainer
rubric's absolute floor is 6 sets and chest sat at exactly 6 — starved next to
its peers and passing. A floor cannot detect "poor relation"; only a comparison
can.

**The first version of this audit was wrong, and the error is worth recording.**
It counted direct sets only. On that metric it reported glutes as *never
trained* in 25 configurations and starved in 140 — because glutes are the
primary muscle of nothing but the hip thrust, while every squat and Romanian
deadlift feeds them as a secondary. Acting on that reading would have meant
cramming hip thrusts into splits that did not need them: the audit would have
gone green and the programs would have gotten worse. Switching to fractional
counting dropped the findings from 304 to 17, and all but one of the survivors
was real. An audit with a wrong metric is more dangerous than no audit, because
it manufactures work that looks like rigour.

**What survived.** Full-body templates carried four compounds and two isolation
slots, and those two always went to core and calves. A 4–6 day full-body lifter
with no time cap therefore got zero direct triceps work all week — 6 fractional
sets against the 10 benchmark — plus biceps at 8 and chest at 9.

The fix is a seventh slot on each full-body day (triceps, chest fly, triceps,
biceps across A–D). It is deliberately last: exercise cost math means a 60-minute
budget fits six exercises and truncates the seventh away, which is the correct
outcome — a time-limited lifter should spend every slot on compounds. Only
lifters with the time to use it receive it, which is exactly the population the
audit flagged.

**Not fixed, on purpose.** Bodyweight-only users with no equipment fall far below
the relative floor on back, and are exempted. `db/gaps.ts` detects this and the
coach states it plainly rather than papering over it ("With this equipment I
can't program back — a doorway band or pull-up bar unlocks it"), which the
trainer rubric verifies. A disclosed limitation is a different thing from a
silent programming hole.

**Cleanup.** `SplitType` carried `bro_split` and `ppl_ul_hybrid`, neither of
which had templates or an intake option. They were unreachable by users but
reachable by the simulation harness, so audits spent effort measuring a
configuration that silently fell back to full body and reported its findings
twice. Removed; `resolveSplit()` now resolves any unrecognised split to full
body *before* viability is tested, so a profile written by an older build still
cannot break.

## 9o. Exercise library classification audit

Limitation 4 of this document has always read "residual classification errors
are likely". It was proven twice — flyes filed as compound presses, shrugs and
pullovers on compound movements — and both times by accident, while chasing
something else. `tools/sim/library_audit.ts` is the audit that should have found
them. It checks all 547 seeded exercises on three axes:

1. **Equipment** — would the app hand this to someone who owns nothing, when the
   name says it needs gear? Highest severity: the user physically cannot perform
   the prescription.
2. **Movement** — does the assigned movement contradict the name?
3. **Unilateral** — is a single-limb exercise flagged bilateral? Rep targets and
   progression are wrong if so.

**Two scares that were not real, and are worth recording.** The importer maps
`equipment` with a fallback to `'bodyweight'` for any unrecognised value, which
swallows 259 of the raw dataset's rows — bands, medicine balls, "other", null.
That looks alarming and is unreachable: `ALLOWED_EQUIPMENT` filters those rows
out before the fallback can fire. Separately, band-named exercises are caught by
`requiredItems()`, which re-derives gear from the NAME and does not trust the
equipment column at all. The real equipment findings were 6, not 259.

Likewise the audit's own first run reported 55 problems, of which 24 were the
app being deliberately correct and the audit's patterns being blunt — a leg
press *is* a squat pattern, a calf press *is* a calf raise, the Pallof press *is*
the canonical anti-rotation exercise, and the "with no hyperextension bench"
variant genuinely needs no bench. Those are in an explicit `EXEMPT` list with
reasons rather than being silenced by loosening the patterns, because widening
patterns to make an audit green is how it stops finding real bugs.

**What was actually wrong, and fixed:**

- Six exercises were offered to users who own nothing but need equipment:
  "Gorilla Chin/Crunch" and "Gironda Sternum Chins" hang from a bar but matched
  neither `chin-up` nor `chin up`; "Close-Grip Push-Up off of a Dumbbell" needs a
  dumbbell; three "Flat Bench" ab movements need a bench. `requiredItems()` now
  covers all of them, plus untracked gear (stability balls, balance boards,
  battle ropes) routed through the existing `__unknown_machine__` path so only a
  full facility gets them.
- **The pec deck was filed as a compound horizontal push.** Hand-authored, not
  imported — the single most canonical chest isolation machine in the library was
  a candidate to be someone's main press. Now `mv_chest_fly`.
- Shrugs had no home, so every one was a "Horizontal Pull" — the same bucket as
  barbell rows, meaning a shrug could be offered as a swap for the day's rowing.
  A `Shrug` movement now exists (traps). No template requires it; it exists so
  the library describes shrugs honestly and they can be chosen deliberately.
- Pullovers → chest fly; pushdowns → triceps extension; cable deadlifts → hinge;
  named adduction/abduction → their own movements. All were single-joint or
  mis-patterned work sitting on compound movements.
- Turkish get-ups and windmills are now excluded outright, for the same reason
  the Olympic lifts already were: technique lifts that do not fit rep-range
  programming. The get-up was filed as a lateral raise.
- `inferBilateral` missed "One-Legged" entirely — the hyphen defeats "one leg"
  and the suffix defeats "one-leg". Those exercises recorded a per-side rep
  target as a total.

"Alternating" exercises are deliberately left bilateral: for a one-arm row reps
are unambiguously per side, but for an alternating dumbbell press the convention
is total reps across both arms, which is what bilateral already means.

The seed remap that repoints existing users' libraries is now driven by a
`RECLASSIFIED_MOVEMENTS` list covering both imported and hand-authored rows, so
future reclassifications need one line rather than a new function.

## 9p. Full library review, exercise by exercise

Section 9o built a pattern-matching audit. This is the manual pass behind it:
every one of the 547 seeded exercises read in the context of the movement it was
filed under. Pattern matching finds errors that show up in a name; reading finds
errors where the name is fine and the *filing* is absurd.

Reading turned up the second kind in bulk. The library shrank to 510 and several
movement buckets changed size dramatically:

| Movement | Before | After | Why |
|---|---|---|---|
| Horizontal Push | 27 | 45 | bench-press variants returned from Triceps |
| Biceps Curl | 68 | 49 | 17 wrist/forearm exercises moved out |
| Lateral Raise | 46 | 26 | Olympic lifts removed, upright rows → rear delt |
| Triceps Extension | 61 | 47 | bench presses removed |
| Hip Hinge | 40 | 29 | cleans and snatch pulls removed |
| Incline Push | 17 | 11 | decline presses → horizontal push |
| Rear Delt | 15 | 20 | upright rows and reverse flyes arrived |
| Wrist / Forearm | — | 17 | new movement |

**Technique lifts scattered across three movements (37 removed).** The importer
already excluded the *olympic weightlifting* category, but the kettlebell and
dumbbell versions of the same lifts are categorised "strength" and sailed
through. A lifter asking for a lateral raise could be handed a One-Arm Kettlebell
Snatch; one asking for a deadlift could be handed a Power Clean; "Bottoms-Up
Clean From The Hang Position" was filed as a biceps curl. Cleans, snatches,
jerks, thrusters, high pulls, get-ups and windmills are now excluded by name, with
an explicit carve-out so "Front Squat (Clean Grip)" survives. These are coached
over months against form the app cannot see. Users who train them can add customs.

**17 bench presses filed as triceps isolation.** "Bench Press - Powerlifting",
"Close-Grip Barbell Bench Press", "Floor Press", "JM Press", "Board Press" and a
dozen more sat on Triceps Extension because the dataset lists triceps as their
primary muscle. Filed as isolation they inherited isolation parameters — a
barbell bench press prescribed at 10–20 reps with 75 seconds of rest, in a
triceps accessory slot.

**17 wrist and finger curls counted as biceps volume.** `MUSCLE_MAP` sends
"forearms" to the biceps curl, so a biceps accessory slot could be filled with a
wrist curl. Forearms now have their own movement.

**Decline presses were filed as incline presses.** A template asking for incline
work (clavicular pecs) could return a decline press (sternal pecs) — the opposite
region. Declines now map to horizontal push, which is far closer.

**Smaller corrections:** rack pulls were rows, not hinges; step-ups and lunges
filed by glute primary landed on the hinge; upright rows and reverse flyes were
missed by exact-string checks ("Upright Barbell Row" does not contain "upright
row") and are now rear delt; rotational work (judo flips, landmine 180s, cable
lifts) sat in the crunch bucket; "Wind Sprints" was an ab exercise.

**Two regressions this review caused, both caught by the suite:**

- Marking behind-the-neck and handstand work beginner-unsafe was correct, and it
  removed the *only* bodyweight overhead press in the library. A novice training
  at home with nothing then received no shoulder work at all. The real gap was
  that free-exercise-db has no pike push-up — the standard bodyweight overhead
  press progression. Added as a supplement variation, with an elevated variant so
  the pattern keeps progressing.
- Moving landmine 180s into Rotation exposed a contradiction between two files:
  `STAPLES` *boosted* "landmine" for rotation work while `selection_audit`
  listed it as specialty gear. The audit was right — a landmine needs a
  corner-mounted barbell sleeve — so landmine now carries a specialty penalty and
  Russian twists and cable woodchops are the canonical choices.

The second one is the more useful lesson: two files encoded opposite opinions
about the same exercise for months, and nothing noticed until a third change
made them collide.

## 10. Injury handling

**In the app:** injured areas trigger movement substitutions (e.g. shoulder →
overhead pressing becomes incline pressing) and push risky variations down the
selection ranking. A note mentioning pain freezes load on that exercise and
suggests swapping plus seeing a professional.

**Basis:** conservative and precautionary rather than evidence-derived. The app
does not diagnose and says so.

**Verdict: appropriate for a non-clinical tool.** Should be reviewed by a
qualified professional before public release.

---

## Known limitations

1. These parameters were encoded from general strength-training knowledge and
   then checked against published guidance. They are **not** derived from a
   systematic review conducted for this app.
2. **No certified coach has reviewed this yet.** That review is the single
   highest-value validation step remaining. Every parameter here is a reading of
   published guidelines and meta-analyses by someone who is not a credentialed
   coach. Several are explicitly judgement calls — the goal→weekly-minutes
   mapping, the modality scoring weights, the per-exercise time estimates, and
   the 10-minute meaningful-cardio threshold. Citations establish that the
   *direction* is supported; they do not make the specific numbers correct.
3. Validation to date proves internal consistency and conformance to published
   benchmarks. It does **not** prove real-world outcomes — no trial has been run.
   The full suite is `tools/sim/run_all.sh`: nine unit suites plus nine audits
   (volume balance, template order, runtime order, truncation, contradiction,
   selection quality, equipment coverage, trainer rubric, seed upgrade). Each
   catches a different class of error, and a real bug has passed all but one more
   than once — the 2-set beginner prescription passed every check until the
   trainer rubric existed, and the chest shortfall passed every check until the
   volume balance audit existed.
4. The exercise library derives from free-exercise-db (public domain);
   classifications were corrected in places but residual errors are likely. This
   is not hypothetical: the importer maps by primary muscle, which filed all 17
   chest flyes as compound presses (fixed in 9m) and put shrugs, pullovers and
   kickbacks on compound movements (fixed in 9l). Both were found by audits
   looking for something else. `library_audit.ts` (9o) now checks all 547 rows
   for equipment, movement and unilateral errors on every run, so this class is
   no longer found by luck — but it matches on names, and an exercise whose name
   does not betray its misclassification will still slip through.
5. The app cannot see form, sleep, nutrition, or stress.

## Sources consulted

- Wilson JM et al. (2012). *Concurrent Training: A Meta-Analysis Examining
  Interference of Aerobic and Resistance Exercises.* J Strength Cond Res 26(8).
- Eddens L, van Someren K, Howatson G (2018). *The Role of Intra-Session
  Exercise Sequence in the Interference Effect: A Systematic Review with
  Meta-Analysis.* Sports Medicine 48(1).
- WHO (2020). *Guidelines on Physical Activity and Sedentary Behaviour.*

- Schoenfeld et al., dose-response meta-analysis of weekly volume and hypertrophy
- Pelland et al. (2025), resistance training dose-response meta-regressions on
  weekly volume and frequency
- Schoenfeld et al., frequency meta-analysis (2× vs 1× weekly, volume-equated)
- Grgic et al., systematic reviews on inter-set rest intervals for strength and
  hypertrophy
- "Give it a rest" (2024), Bayesian meta-analysis of inter-set rest and hypertrophy
- Baz-Valle et al., review of weekly set volume and diminishing returns
- Pelland et al. (2025), *The Resistance Training Dose-Response*, Sports Medicine
  — compared total, direct and fractional set counting across 67 studies;
  fractional (indirect sets at 0.5) best predicted hypertrophy and strength, with
  ~4 fractional sets/week the minimum for detectable growth and diminishing
  returns beginning around 10
- NSCA/ACSM resistance training guidelines (as the traditional reference point
  we diverge from on rest)
