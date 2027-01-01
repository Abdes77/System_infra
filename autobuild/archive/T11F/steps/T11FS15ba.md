# T11FS15ba · The suites `kpi:lifecycle:kl3`, `kpi:lifecycle:kl4` and `lifecycle:slow`, within the time budget

## Why this step exists

T11FS15b did the whole work but gated `pnpm kpi:lifecycle --gate`, which also judges KL5. KL5 missed twice more
(743 and 768 ms, target 500), so it ended BLOCKED. Its work is kept as a patch. This step takes it over and puts two
suites, for KL3 and KL4 alone, in place of the one. KL5 is an open miss after its one repair plan: 9 of 18 readings
met it, 3 of 10 on the final code. It gets no suite, because one would read `pass` or `fail` by luck, and one lucky
`pass` would hide the miss. T11FS16 measures it again and T11FS17 hands it on, both as missed.

## Outcome

1. **The work of T11FS15b is back.** Apply `autobuild/failed/T11FS15b.patch` (`git apply`, else `git apply --3way`).
   It brings `tools/accept/suites.json` (15 lowered timeouts, `lifecycle:slow`, `kpi:lifecycle`),
   `docs/acceptance/suites.json`, `autobuild/kpi.json` and 15 rows of `docs/KPI_LOG.md`. Its report and its lines of
   `docs/DECISIONS.md` are in the tree already. The lowered timeouts are measured and stay as they are: do not measure
   those suites again, and change no other timeout.
2. **`tools/accept/suites.json`**: the suite `kpi:lifecycle` goes. In its place, with
   `"step": "T11FS15ba"` (with `T11FS15b` they would read `not built` in this step's gate):
   - `kpi:lifecycle:kl3`: `pnpm kpi:lifecycle --only KL3 --gate`, `"kpi": "T11F-KL3"`;
   - `kpi:lifecycle:kl4`: `pnpm kpi:lifecycle --only KL4 --gate`, `"kpi": "T11F-KL4"` (the 2,000,000-record tenant,
     never `--kl4-records`).

   `lifecycle:slow` keeps its command and its 75 s; its `step` becomes `T11FS15ba` too.
3. **Timeouts of the two**: at least 1.5 times the longest wall time you measure (T11FS15aa read KL3 32 s and KL4
   179 s). There is room: core stands at 12,585 of 12,600 s and extras at 16,080 of 16,200 s with the 720 s of
   `kpi:lifecycle` in them, so 735 s are free in core once it is gone. No other timeout has to change. The caps are
   never raised.
4. **`docs/acceptance/suites.json`**: the entry `kpi:lifecycle` is removed, since no such suite exists any more (its
   two runs stay in `docs/KPI_LOG.md` and in the report of T11FS15b). The entry `kpi:k1:selftest` stays `fail`, as
   measured, with its timeout of 300 s: that is a finding of T11FS17, not repaired and not run again here.
5. **`autobuild/kpi.json`, entry `T11F-KL5`** (the patch holds one single reading there): put the verdict over all
   readings back. `pass` false; `target` unchanged; `value` 882, the worst longest save on the final code; `detail`
   begins with `MISSED:` and says: 9 of 18 readings met it, 3 of 10 on the final code; those ten longest saves 580, 882,
   627, 528, 813, 282, 367, 376 (review of T11FS15ac), 743, 768 ms (T11FS15b); failed requests 1 in the first, 0 in the
   others. No row of `docs/KPI_LOG.md` is removed or changed, whatever it says.
6. **KL5 is not measured here.** Never run `pnpm kpi:lifecycle` without `--only`: it would write one reading over that
   entry.
7. The acceptance command of T11FS16 has a fixed check timeout of 10,800 s: the timeouts of `test:e2e`,
   `check:selftest`, `frozen:reviewed`, `e2e-gate:reviewed`, `kpi:k1`, `kpi:k2`, `kpi:k4`, `kpi:lifecycle:kl3`,
   `kpi:lifecycle:kl4`, `lifecycle:slow`, `staff-roles` and `rehearse:restore` sum to at most 9,800 s (3,425 s without
   the two new ones).

## Read

- `autobuild/reports/T11FS15b.md` (all of it), `autobuild/reports/T11FS15ac.review.md` (the KL5 readings)
- `tools/accept/run.mjs` lines 1-40; `docs/DECISIONS.md`, the lines `- T11FS15b:` and the line after them

## Owns

- `tools/accept/suites.json`, `docs/acceptance/suites.json`, `autobuild/kpi.json`, `docs/KPI_LOG.md` (the patch, and
  what the commands write), `docs/DECISIONS.md` (lines appended)

## Do not change

- `tools/accept/run.mjs` (the caps), any `minPassed`, `tools/kpi`, `tools/rehearse`, product code, other tools,
  migrations, frozen files, `e2e/**`.

## Done when

- `node tools/kpi/k3-ready.mjs` exits 0 before and after. If it does not before, this machine has no K3 data set: run
  `pnpm kpi:k3` once first (it can take 10 minutes) and keep the reading it records.
- `pnpm accept:run --only kpi:lifecycle:kl3,kpi:lifecycle:kl4,lifecycle:slow --strict` passes, all three within their
  timeouts
- the totals are within both caps, no `minPassed` changed, the acceptance list sums to at most 9,800 s
- `autobuild/kpi.json` says `T11F-KL5` is missed as in point 5, and no suite runs KL5 (the gate checks both)
- `docs/DECISIONS.md` has one line per new suite, `- T11FS15ba: <id>: new <s> s (measured <x> s)`, and one with the new
  totals, which replace those of T11FS15b's line on `kpi:lifecycle`
- `pnpm verify` exits 0
- the report has the lines `Suites:` (the two new ones; for the others point to the report of T11FS15b),
  `Accept sum:`, and `KL5:` at the start of a line (missed, 9 of 18 readings met it, no suite covers it, and why)

## When a target is missed

If KL3 or KL4 misses its target, run that suite once more to confirm; if still missed, write both readings and end
`STATUS: BLOCKED`. Both met their targets in the last two runs. KL5 is known as missed and never blocks this step.

## Out of scope

- Changing what the KPIs measure or their targets; measuring KL5; `kpi:k1:selftest`; K3's grouped total (T11FS16);
  the acceptance run (T11FS16).

Rules: builder rule 14 does not apply. Choices: lines `- T11FS15ba: ...` at the end of `docs/DECISIONS.md`.

**Processes.** Never start `pnpm verify` or a test run in the background (a call longer than 600 s is moved there by the tool: then wait for its end and start nothing else meanwhile); before you write the report, `ps -ef | grep -c "[v]itest"` must print 0 (a run left over makes the gate's verify pass its 1,000 s limit).

**pnpm verify (owner rule of 18 December 2026).** This machine runs `pnpm verify` in 1,500 to 1,900 s (T11FS15aa to T11FS15ac), over the gate's 1,000 s limit, so the gate does not run it again: run `pnpm verify` once in the foreground after your last code change and before the report, and give its exit code and time in the report. The gate checks that `.tmp/verify/vitest.json` from that run passed and is newer than the step base, and runs `pnpm typecheck && pnpm lint && pnpm check`. A test that fails is yours to fix; only the time may be over 1,000 s.
**The reviewer too:** after its last fix, and even with no fix, the reviewer runs `pnpm verify` once in the foreground, because the gate reads `.tmp/verify/vitest.json` and needs it newer than the builder's commit.
