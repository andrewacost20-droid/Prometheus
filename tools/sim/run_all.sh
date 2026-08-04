#!/usr/bin/env bash
# Run every check. Any non-zero exit means a regression.
#
# The full set exists because different classes of bug hide from different
# checks: unit tests catch logic errors, the contradiction audit catches
# self-inconsistency, the trainer rubric catches "textbook would reject this",
# and the selection audit catches "wrong exercise chosen". A bug can pass all
# but one.
set -u
cd "$(dirname "$0")"

./sync_app.sh

fail=0
run() {
  printf '%-24s' "$1"
  if timeout "${3:-120}" npx tsx "$1.ts" > "/tmp/$1.out" 2>&1; then
    echo "PASS  $(grep -oE '[0-9]+ passed, [0-9]+ failed|No contradictions found|No selection-quality problems found|PASS —.*' "/tmp/$1.out" | tail -1)"
  else
    echo "FAIL  (see /tmp/$1.out)"; fail=1
  fi
}

echo "── Unit suites ──"
run brain_test; run cardio_test; run budget_test; run dose_test
run variance_test; run rotation_test; run rir_stress
run progress_test 120
run warmup_test
echo
echo "── Audits ──"
run library_audit
run seed_upgrade_test
run volume_balance_audit 200
run truncation_audit
run order_audit
run runtime_order_audit 300
run contradiction_audit
run custom_exercise_test 200
run selection_audit
run coverage 200
run trainer_rubric 240
run sim_run 200

echo
[ "$fail" = 0 ] && echo "ALL CHECKS PASSED" || echo "SOME CHECKS FAILED"
exit $fail
