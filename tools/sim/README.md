# Prometheus coach simulator

Mass user-journey regression harness. Runs the app's **real** `db/` code in
Node (sql.js WASM SQLite instead of expo-sqlite) and pushes thousands of
randomized users through complete journeys — onboarding, program generation,
weeks of workouts, swaps, skips, discards, backfills, re-onboarding — with
invariant checks after every step.

## Setup (once)

```bash
cd tools/sim
./setup.sh          # copies db/ + assets, patches the two sim-only files, npm install
```

## Run

```bash
USERS=450 WEEKS=4 npx tsx sim.ts          # journey regression
```

Output is JSON: `metrics` (activity counts) and `fails` (invariant violations
with samples). An empty `fails` object is a pass.

## Notes

- `setup.sh` re-copies `db/` from the app every time — run it after changing
  coach logic, then re-run the sim.
- `client.override.ts` replaces `db/client.ts` (sql.js driver + per-user DB
  snapshots). The seeder's `require()` of the exercise JSON is patched to
  `readFileSync` for ESM.
- Invariants: no duplicate exercises per day, equipment always owned,
  injury-banned movements never programmed, rep targets within range,
  progression jumps bounded (≤ +10 lbs, ≥ −15%), session caps honored,
  day-rotation order, history integrity, sane durations.
