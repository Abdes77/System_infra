# TKNW2S09 · Review

Records corrected; no code, test, limit, migration or frozen file changed by the step or by this review.

## Problems found

1. **Medium, corrected: the browser suite's limit was recorded wrongly.** TKNW2-09-1, TKNW2-09-4 and the "Browser suite"
   row of `docs/KPI_LOG.md` said `test:e2e` runs against a 2,100 s limit and that the next run could end on time alone. The runner enforces
   2,400 s (`tools/accept/suites.json`, raised at T12CS14b, not by this track); 2,100 s is the planning cap of
   `autobuild/CHAIN.md`. The first review gate also had a run of 2,104.7 s, over that cap, which no record named. Both
   findings and the row now say this. The report's "2060.4 s" is right.
2. **Medium, already in the records, confirmed: the step's report is out of date on K3.** It says every KPI reading
   is at target. Its last K3 reading, from the build gate at 08:10 UTC, is 1,033.9 ms for the grouped total (target 1,000 ms): **missed**.
   Not worse than the merge base: medians 855.7 and 821.4 ms, ratio 1.042, limit 1.05. I recomputed the medians and
   the ratio from `docs/acceptance/k3-vs-base.json` and matched the ten readings with the comparison's log. K3 was not
   measured again. `autobuild/kpi.json` says `pass: false`. The cause of that reading is not known (TKNW2-09-3).
3. **Low, added: `TKNW2-09-5`** (asked for by the brief): K1 has no room under 240 s, and K4's one lost request, the second
   in this track. The gate log does not keep the request or its status, so the row does not claim the same cause as TKNW2-02-1.
4. **Low, added: a K1 row.** The last K1 entry of `docs/acceptance/suites.json` is a run ended by the time limit, without
   a reading. I ran `pnpm kpi:k1 --gate` directly: exit 0 in 228 s, 0 leaks, 2,548 cases, 0 failed, tables 97 of 97,
   procedures 228 of 228, jobs 49 of 49.

## Checked

- Scope: the step's commit touches only its "Owns" paths, its report and `state.json`. Nothing under
  `packages/records`, `packages/permissions`, `tools/perf`, `tools/kpi`, `tools/accept`, `tools/checks` or `playwright*.ts` differs
  from `main`. No code was added, so no duplicate of `main`'s code.
- Run again, all pass: the `e2e` diff and status (empty), the deleted-files check (empty), `frozen.mjs --reviewed`,
  `findings.mjs --schema`, `node tools/verify.mjs --only check` (exit 0). F-3710 to F-3712 are medium.
  The five reviews and the Fable review exist and are not empty.
- KK4 and KK5 run again: 39 of 39 tests; `KK4 reach 24 of 24`; `KK5 documents 3 of 3 pass; money figures outside price norms 0`.
- Last readings of the other suites: K2 13,003 of 13,003; K4 0 failed of 5,105 with `3710` and `3711` applied under load (the
  run before it: 1 of 5,115, missed, in the log); K5 8.48 s and 1.59 s; K6 92.9 ms and 319.76 kB; K7 69 of 69; selftest, frozen
  and e2e gate pass; `test:e2e` 190 passed, 0 failed, 0 flaky.
- `Verify: exit 0 in 1529 s` matches the end of `.tmp/TKNW2S09-verify.log`; the build gate's split run shows 1,540 files, 57,813 tests
  passed, 0 failed.
- Requirement lines Q37.20 to Q37.26: every named test file exists, holds tests and has no `skip`, `only` or `todo`; TKNW2 attacks 1
  to 13 are there, and `client-functions.test.ts` covers the platform function.

Not run, as the brief says: `pnpm accept:run`, `pnpm test:e2e`, the full `pnpm verify`.

## For the orchestrator

- `docs/acceptance/suites.json` keeps `kpi:k1` as `fail` (`timedOut`): the new gate runs K1 directly, which does not write that
  file. I did not edit it by hand. An `accept:run --check` at the closing would stop on it, and on the `verify` entry, which is
  already `fail` on `main` (21 December).
- K4 lost one request in two of this track's gates; the strict K4 check can fail again for that reason.

Frozen contract files changed by the step: none.
