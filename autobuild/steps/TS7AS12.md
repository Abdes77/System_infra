# TS7AS12 · Acceptance: the track's suites in the budget, the run and the readings

## To check after the merge of main

`main` is merged after TS7AS11b, before this step. The orchestrator compares these with the merged tree and
corrects this brief and the step's checks (`replan`) before the step starts. Until then, the numbers marked
(m) below are those of this branch before the merge.
- **Suite caps and timeouts:** `MAX_TOTAL_SECONDS` and `MAX_EXTRAS_TOTAL_SECONDS` of `tools/accept/run.mjs`, the
  sums of `tools/accept/suites.json`, and which suites still run far under their timeout. `main` lowered
  several of the suites named in section 1 and added new ones, so the room is less and elsewhere.
- **Suite names** of the `accept:run --only` lists here and in the checks; `minPassed` of `test:e2e`.
- **The base commit** of the K3 comparison and of the K5 to K7 start readings, `79663d67…`, here, in the
  checks (K3 and K5 to K7) and in `plan.kpis`: that was `main` when the track started. After the merge a
  comparison with it also measures other tracks; the base is then the commit of `main` that was merged.
- **Section names:** "A track is finished when" and "Room in the acceptance time budget" of
  `autobuild/CHAIN.md`; what `autobuild/COORDINATION.md` sections 3, 7 and 10 ask of a closing track.
- **Readings before the merge** (rehearsal, standby tests) are taken again here, on the merged code.
- The line format of `docs/KPI_LOG.md`, and who writes which row (`stepTag`).

## Outcome

The track's slow tests and its rehearsal become acceptance suites, inside the time budget that is
already full, and the track's acceptance runs once on the final code with every reading recorded:
KSB1 to KSB5 at target; K1, K2, K4 at target (`--gate`); K3, K5, K6, K7 not worse than at the track's
start commit `79663d67ebb527d5e8e3de79d85a1479c7d25151` (main as merged before the plan). This step
repairs nothing in the product: a failing command is reported BLOCKED with its diagnosis.

## Read

- `autobuild/SPEC.md` ("KPIs of this track"); `autobuild/CHAIN.md` sections "A track is finished when"
  and "Room in the acceptance time budget"
- `tools/accept/run.mjs` (header, `MAX_TOTAL_SECONDS` 12,600 (m), `MAX_EXTRAS_TOTAL_SECONDS` 16,200 (m)),
  `tools/accept/suites.json`, `tools/accept/test/accept.test.ts` (the two caps are tested in verify)
- `docs/KPI_LOG.md` (the last table, for the row format) and `autobuild/kpi.json`
- `tools/kpi/k3-compare.mjs` header (`pnpm kpi:k3:compare --base <commit>`)

## Owns

- `tools/accept/suites.json`: the two new suites and lowered timeouts of other suites, nothing else
- `docs/acceptance/**`, `autobuild/kpi.json`, as the commands write them; `docs/KPI_LOG.md`: added
  lines only (a heading `## Track TS7A`, then one row per reading)
- `autobuild/reports/TS7AS12.md`, `autobuild/reports/TS7AS12.kpi-start.json`
- `docs/DECISIONS.md`: new lines at its end; a temporary worktree `.tmp/ts7a-start` (removed again)
- `autobuild/FABLE_OWED.md`: only the TS7A lines, appended if missing

New ids carry the track id, so no other track can pick the same: a finding is `TS7A-F<n>`, a KPI id of this
track starts with `KSB`, an item for the owner is `9.TS7A-<n>` (TS7AS13 writes it; name it in the report).

## Do not change

Any code, test, check or tool other than `tools/accept/suites.json`: `packages/`, `apps/`, `tools/`
(except that file), `templates/`, `e2e/`, `package.json`, `pnpm-lock.yaml`, `vitest.config.ts`. Never
`minPassed`, never a cap, never drop a suite (CHAIN.md, "Room in the acceptance time budget").

## 1. The suites and the room for them

Both caps bind: core is at 11,580 of 12,600 s (m) and core plus extras at 16,200 of 16,200 s (m, 0 free).
The new suites are core, so the room must be made by lowering core suites. They are short: before the
merge the rehearsal took 62 to 64 s and the standby folder 23 to 28 s.
1. `pg_ctlcluster 16 main start`; `pnpm db:setup`. Append two core suites (no `extras`) with a
   provisional timeout: `{ "id": "standby", "command": "ERP_SLOW_TESTS=1 pnpm test tools/standby/test",
   "step": "TS7AS11b", "timeout": 900 }` and `{ "id": "rehearse:standby", "command": "pnpm
   rehearse:standby --gate", "step": "TS7AS10", "timeout": 900 }`; run `pnpm accept:run --only
   standby,rehearse:standby` once (background, log to a file, waits of at most about 9 minutes, never
   short polling). Set each timeout to at least 1.5 times the `seconds` of its entry in
   `docs/acceptance/suites.json`, rounded up to 10 s (T1, T2).
2. Make room of at least T1 + T2 under both caps by lowering core suites that run far under theirs.
   Recorded runs (m; timeout / measured): `kpi:k4` 700 / 177, `kpi:k6` 520 / 132, `kpi:k1:selftest`
   300 / 54, `kpi:k3` 600 / 258, `kpi:jobs` 600 / 304. Run each suite you lower once with
   `pnpm accept:run --only <id>[,<id>…]` so its entry holds a fresh `seconds` and `at`, and set its new
   timeout to at least 1.5 times that, rounded up to 10 s. Never lower `verify`, `test:e2e`, `test:a11y`
   or `test:split`; never change `minPassed`.
3. `pnpm test tools/accept` passes (both caps). One DECISIONS line: each changed timeout, old and new,
   with its measured seconds; the two new suites with theirs. The same table goes into the report.

## 2. The run, in this order (each once; a failing one once more before it counts)

Long commands run in the background with a log; wait with sleeps of at most about 9 minutes.
1. `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed,standby,rehearse:standby
   --strict`. `verify` and `test:e2e` are run by the gate's checks (hours): do not run them yourself;
   write "run by the gate" for them under `Suites:`.
2. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate`, then
   `node tools/kpi/validate.mjs --pass K1 --pass K2 --pass K4`.
3. `pnpm test tools/standby/test/tables.test.ts` (KSB4) and `pnpm test tools/standby/test/no-leak.test.ts`
   (KSB5); `pnpm rehearse:standby --gate --log` (rows `KSB1` to `KSB3` with step `TS7AS12`).
4. K3: `pnpm kpi:k3 --gate`, then `pnpm kpi:k3:compare --base 79663d67ebb527d5e8e3de79d85a1479c7d25151`
   ("not worse").
5. K5 to K7 at the start commit: `git worktree add --detach .tmp/ts7a-start 79663d67ebb527d5e8e3de79d85a1479c7d25151`;
   there `pnpm install --frozen-lockfile --offline` (fall back to without `--offline`), then
   `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` one after another; write
   `autobuild/reports/TS7AS12.kpi-start.json` as `{ "commit": "<the full id>", "K5": …, "K6": …, "K7": … }`
   (the entries of the worktree's `autobuild/kpi.json` as written); `git worktree remove --force
   .tmp/ts7a-start` and `git worktree prune`. Then, in the repository, `pnpm kpi:k5 --gate`,
   `pnpm kpi:k6 --gate`, `pnpm kpi:k7 --gate`. Not worse: K5 at most 25 % + 0.5 s slower, K6 navigation
   p95 at most 25 % + 5 ms slower and the shell at most 0.5 kB larger, K7 not lower; a timing over its
   margin is measured once more on both sides at a quiet moment and the second pair counts.
6. `autobuild/FABLE_OWED.md` has a line for TS7AS03, TS7AS06 and TS7AS11 (11a and 11b; the orchestrator writes them;
   append any that is missing, in the table's format: track, step, what Fable was to do, where).
7. Stop every server and cluster the commands started.

## 3. Recording

- `docs/KPI_LOG.md`: rows with step `TS7AS12` for `KSB1` to `KSB5`, `K1` to `K7` (the rehearsal's
  `--log` writes `KSB1` to `KSB3`); K3 and K5 to K7 rows give the start reading and
  "not worse" or "worse".
- The report has these labels, each on its own line: `Budget:`, `Suites:` (each suite run with pass or
  fail and its time), `KSB1:` to `KSB5:`, `K1:` to `K7:`, `Frozen:`, `Reviews:` (the review reports of
  TS7AS03, TS7AS04b, TS7AS06, TS7AS08, TS7AS09, TS7AS11a and TS7AS11b exist), `Fable owed:` (the three lines),
  `For the chain session:` (failures outside the
  track, with evidence, or "none").

## Done when

- The checks of this step exit 0 (they run the suites again, `verify` included).
- `tools/accept/suites.json` has `standby` and `rehearse:standby`; every changed timeout is at least
  1.5 times a passing measurement of the last three days; no `minPassed`, cap or suite removed.
- `docs/KPI_LOG.md` has the rows above; `autobuild/kpi.json` has KSB1 to KSB3, K1, K2, K4 passing.
- The worktree is removed; the report has every label; no file outside "Owns" changed and no line
  removed from the shared prose documents (`docs/*.md`).

## Track rules

- The full `pnpm verify` of the track is here: the gate runs it in `accept:run`, to its end, with `test:e2e`.
  Do not start it yourself. A test that is red now and then is a finding `TS7A-F<n>` under
  `For the chain session:`, with the file, the test and how often; never a run repeated until it is green.
- Reuse before port: nothing is built here; the reviewer of any later repair treats a duplicate of
  existing code as a MUST finding. Never raise a limit or a cap; never skip or loosen a test.
- Local only: no deploy, no hosted database, no credential value in any file or row.

## Out of scope

Repairs of any kind; documents other than `docs/KPI_LOG.md` and DECISIONS (TS7AS13).
