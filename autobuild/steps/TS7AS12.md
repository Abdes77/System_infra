# TS7AS12 · Acceptance: the track's suites in the budget, the run and the readings

## Outcome

The track's slow tests and its rehearsal become acceptance suites, inside the time budget that is
already full, and the track's acceptance runs once on the final code with every reading recorded:
KSB1 to KSB5 at target; K1, K2, K4 at target (`--gate`); K3, K5, K6, K7 not worse than on the `main` that was
merged, `4a3dfb7efe96a48ff64eeee22e377e744e3d1ea5` (a comparison with the track's start would also measure 55 other
merges). The full `pnpm verify` runs to its end with no failing test, and its time is reported as it is
(section 2). This step repairs nothing in the product: a failing command is reported BLOCKED with its diagnosis.

## Read

- `autobuild/SPEC.md` ("KPIs of this track"); `autobuild/CHAIN.md` sections "A track is finished when"
  and "Room in the acceptance time budget"
- `tools/accept/run.mjs` (header, `MAX_TOTAL_SECONDS` 12,600, `MAX_EXTRAS_TOTAL_SECONDS` 16,200),
  `tools/accept/suites.json`, `tools/accept/test/accept.test.ts` (the two caps are tested in verify)
- `autobuild/reports/TS7A-merge.md` ("To check after the merge of main: TS7AS12", "For the chain session");
  `autobuild/COORDINATION.md` sections 4, 7 and 10; `docs/HOWTO.md` "Keep pnpm verify under its limit"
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

On the merged tree core is at 12,155 of 12,600 s (445 s free) and core plus extras at 16,200 of 16,200 s:
**0 s free under the total**, so every second of the new suites comes from lowered timeouts. After the merge
the standby folder took 60 s and the rehearsal 67 s, so about 90 s and 110 s are needed.
1. `pg_ctlcluster 16 main start`; `pnpm db:setup`. Append two core suites (no `extras`) with a
   provisional timeout: `{ "id": "standby", "command": "ERP_SLOW_TESTS=1 pnpm test tools/standby/test",
   "step": "TS7AS11b", "timeout": 900 }` and `{ "id": "rehearse:standby", "command": "pnpm
   rehearse:standby --gate", "step": "TS7AS10", "timeout": 900 }`; run `pnpm accept:run --only
   standby,rehearse:standby` once (background, log to a file, waits of at most about 9 minutes, never
   short polling). Set each timeout to at least 1.5 times the `seconds` of its entry in
   `docs/acceptance/suites.json`, rounded up to 10 s (T1, T2).
2. Make room of at least T1 + T2 by lowering core suites that run far under their timeout, in this order
   and only until the room is there (timeout / last measured, on another day and partly another machine):
   `records:slow` 150 / 14, `kpi:rollout` 180 / 37 (these two free about 240 s and are expected to be
   enough), then `kpi:billing` 420 / 199, `rehearse:split` 600 / 278, `kpi:jobs` 600 / 304. Measure each
   suite you lower afresh with `pnpm accept:run --only <id>[,<id>…]`, so its entry holds today's `seconds`
   and `at`, and set its new timeout to at least 1.5 times that, rounded up to 10 s.
   Not `kpi:k1:selftest`, which `TS7A-merge.md` names first: its 54 s are an old, undated reading, the suite it
   runs several times has grown since, and T06AS09 measured 7 min 32 s. Never lower `verify`, `test:e2e`,
   `test:a11y`, `test:split`, `kpi:k1` to `kpi:k7`; never change `minPassed` (190 and 29).
3. `pnpm test tools/accept` passes (both caps). One DECISIONS line: each changed timeout, old and new,
   with its measured seconds; the two new suites with theirs. The same table goes into the report.

## 2. `pnpm verify`: to its end, with its time as it is

A full `pnpm verify` takes about 1,250 s here and 1,150 to 1,370 s on `main` itself, over the 1,000 s of the
suite `verify` in `tools/accept/suites.json`. That overrun is main's own and belongs to the keeper (track
TVSP2, `COORDINATION.md` section 4). This step does what T13F, T14E and TADL did before they merged
(`autobuild/archive/T13F/plan.json` T13FS04, `T14E` T14ES13b, `TADL` TADLS15; DECISIONS "T13FS04:"):
- `verify` is not in the `accept:run --only` list. `pnpm verify` runs on its own, to its end: once by you and once
  more by the gate, which demands exit 0 and no failing test.
- The limit stays 1,000 s, and the entry `verify` of `docs/acceptance/suites.json` stays as main left it (a fail on
  time): do not run that suite, do not edit the entry. The report says that the time was missed; no
  document says that the suite passed.
- Prune first: `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`. Run nothing beside it. Read the counts from
  `.tmp/verify/vitest.json` (`numPassedTests`, `numFailedTests`, `numPendingTests`).
- A red test: run the whole `pnpm verify` once more, and write down both runs and the finding
  (`TS7A-F<n>`, file, test, how often). Red again: BLOCKED. Never a third run, never a result of one file alone.
- GitHub's `verify` and `e2e` on the pull request, on a head that holds the current `main`, are the final word
  (`COORDINATION.md` sections 3 and 10). They have not run at this step: say so under `For the chain session:`.

`pnpm test:e2e` has no such problem: 1,961 to 2,134 s in the tracks of 21 and 22 December, under its limit of
2,400 s. It stays a suite of `accept:run` with its limit and `minPassed`; a run that ends on time is a fail.

## 3. The run, in this order (each once; a failing one once more before it counts)

Long commands run in the background with a log; wait with sleeps of at most about 9 minutes.
1. When `git rev-parse --is-shallow-repository` prints `true`: `git fetch --unshallow origin main` (else `frozen` fails).
2. `pnpm verify` as section 2 says.
3. `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed,standby,rehearse:standby
   --strict`. `test:e2e` is run by the gate: write "run by the gate" for it under `Suites:`.
4. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate`, then
   `node tools/kpi/validate.mjs --pass K1 --pass K2 --pass K4`.
5. `pnpm test tools/standby/test/tables.test.ts` (KSB4) and `pnpm test tools/standby/test/no-leak.test.ts`
   (KSB5); `pnpm rehearse:standby --gate --log` (rows `KSB1` to `KSB3` with step `TS7AS12`).
6. K3: `pnpm kpi:k3 --gate` (its first run applies main's new migrations to `erp_perf` and may give "no
   reading"; then run it again and keep both rows), then `pnpm kpi:k3:compare --base 4a3dfb7efe96a48ff64eeee22e377e744e3d1ea5`
   ("not worse").
7. K5 to K7 on the merged `main`: `git worktree add --detach .tmp/ts7a-start 4a3dfb7efe96a48ff64eeee22e377e744e3d1ea5`;
   there `pnpm install --frozen-lockfile --offline` (fall back to without `--offline`), then
   `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` one after another; write
   `autobuild/reports/TS7AS12.kpi-start.json` as `{ "commit": "<the full id>", "K5": …, "K6": …, "K7": … }`
   (the entries of the worktree's `autobuild/kpi.json` as written); `git worktree remove --force
   .tmp/ts7a-start` and `git worktree prune`. Then, in the repository, `pnpm kpi:k5 --gate`,
   `pnpm kpi:k6 --gate`, `pnpm kpi:k7 --gate`. Not worse: K5 at most 25 % + 0.5 s slower, K6 navigation
   p95 at most 25 % + 5 ms slower and the shell at most 0.5 kB larger, K7 not lower; a timing over its
   margin is measured once more on both sides at a quiet moment and the second pair counts.
8. `autobuild/FABLE_OWED.md` has the lines of TS7AS03, TS7AS06 and TS7AS11 (append one that is missing). Stop every server and cluster.

## 4. Recording

- `docs/KPI_LOG.md`: rows with step `TS7AS12` for `KSB1` to `KSB5`, `K1` to `K7` (the rehearsal's `--log` writes
  `KSB1` to `KSB3`); K3 and K5 to K7 rows give main's reading and "not worse" or "worse".
- The report has these labels, each on its own line: `Budget:`, `Suites:` (each with pass or fail and time),
  `Verify: exit 0 in <seconds> s, <n> tests passed, 0 failed, <n> skipped` (your run, in this form),
  `Verify time: missed, <seconds> s of 1,000 s, main's own, track TVSP2` (or `Verify time: met, …` when it was),
  `KSB1:` to `KSB5:`, `K1:` to `K7:`, `Frozen:`, `Reviews:` (the review reports of TS7AS03, 04b, 06, 08, 09, 11a, 11b,
  11c and of the merge of main; name one that is missing), `Fable owed:` (the three lines), `For the chain session:`
  (the open GitHub checks; failures outside the track, with evidence, or "none").

## Done when

- The checks of this step exit 0 (they run `pnpm verify` and the suites again).
- The report has the two `Verify` lines, and no file says that the suite `verify` passed.
- `tools/accept/suites.json` has `standby` and `rehearse:standby`; every changed timeout is at least
  1.5 times a passing measurement of the last three days; no `minPassed`, cap or suite removed.
- `docs/KPI_LOG.md` has the rows above; `autobuild/kpi.json` has KSB1 to KSB3, K1, K2, K4 passing.
- The worktree is removed; the report has every label; no file outside "Owns" changed and no line
  removed from the shared prose documents (`docs/*.md`).

## Track rules

- Nothing is built here. Never raise a limit or a cap; never skip or loosen a test.
- Local only: no deploy, no hosted database, no credential value in any file or row.

## Out of scope

Repairs of any kind; documents other than `docs/KPI_LOG.md` and DECISIONS (TS7AS13).
