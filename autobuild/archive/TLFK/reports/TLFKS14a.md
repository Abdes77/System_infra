STATUS: DONE

# TLFKS14a · Measures and acceptance

Verify: exit 0 in 3613 s

The step was built as TLFKS14 and stopped only by a gate that gave the full `pnpm verify` 1,000 s. Its work was put
back on a new merge of main (645df4aad, main b069e2035) and proved there. This report stands alone; what still holds
of `TLFKS14.md` is taken over.

## Is the work whole, and does it fit the new main

- Compared file by file with `autobuild/failed/TLFKS14.patch`: the added and removed lines of all 21 files are the same.
- `autobuild/FINDINGS.md`, `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/KPI_LOG.md`: against main b069e2035
  only lines of this track are added and none is missing; no conflict mark is left; the joined places were read.
- The files under "Do not change" and `src/money.ts` are the same as before the merge. No code outside the package
  and the KPI tool imports `@erp/finder`, as `docs/ARCHITECTURE.md` says.
- Changed now: one line in `docs/DECISIONS.md`, the pointer of `docs/BUILD_REPORT.md` to this report, and the new
  reading of KLF1 (a row in `docs/KPI_LOG.md`, the entry in `autobuild/kpi.json`). No code and no test was changed.

## Done when

1. `node packages/finder/test/gate.mjs purity surface complete same-answer same-answer.node guard`: exit 0, "gate ok".
2. `node tools/kpi/finder-money.mjs --only model --gate`: exit 0, "KLF1: model half: 0 of 100000 histories broken;
   2841580 events, 261367 of them refused; seed 39109; 9.0 s; … target met". Without `--only model`: exit 2, "the
   database half comes with TLFM". `tools/kpi/test/finder-money.test.ts` gives `runHistories` a grant as an addition
   and finds it named. It and the whole package: 45 files, 4,385 tests passed.
3. `node tools/checks/kpi-log.mjs KLF1` and `… KLF2`: both exit 0. KLF2 and KLF-same are in `autobuild/kpi.json` too;
   their rows of 24 December stand, and their tests ran again in the full verify.
4. `pg_ctlcluster 16 main start` (already running), `pnpm db:setup`, `pnpm db:migrate`: ok.
   `pnpm test:e2e`: exit 0, 196 passed, none failed, 1,952 s (`.tmp/tlfk/e2e.log`).
   Then `pnpm verify` with nothing else running, begun 2026-12-25 01:11 UTC: exit 0 at the first run, 2,411 files and
   101,186 tests passed, 34 files and 63 tests skipped, 0 failed. `.tmp/tlfk/verify.log` ends with
   `VERIFY-END exit 0`; `.tmp/tlfk/verify.json` is the `vitest.json` of that run and holds `complete.test.ts`. No file
   of the package changed after it began.
5. `docs/HUMAN_TODO.md` holds 39-1 with the points for the lawyer (committed before the merge). The source of the
   package was read once for names, words and doubled helpers in TLFKS14 (see Repairs); of the older tests only parts.

`packages/server/test/intake/ai-map-limits.test.ts` (TLFK-F1, outside the track) passed in this run. It failed in the
first full run of TLFKS14 and in the run of that step's gate, and can fail again under load. It is not repaired.

## An old test run in the container

When this step began, the tests of the earlier gate's `pnpm verify` were still running without a parent (process 7231,
begun 24 December 23:46 UTC). It was not stopped, since this step had not started it; the browser suite and the full
verify began only after it had ended by itself. It reported 37 failed tests. The merge changed the tree under it, and
`jose`, new in main, was not installed yet, so it proves nothing about this state. All of those tests pass in the full
verify above. `pnpm install --frozen-lockfile` was run before the browser suite.

## Repairs in `packages/finder` (made in TLFKS14)

- `test/same-run.ts`, ordered while that step ran: `fc.assert` is awaited now; without it a broken property passed. Its
  telephone numbers never gave a key; a generator for ones that do was added. Planted faults in the domain key and the
  telephone key are now found (taken out again). No fault in `keysOf`, also not in 100,000 runs with another seed. No
  other promise in the package's tests is left alone.
- `fixed.ts`, `fixedLanguageOf`: a plan's `language` is a tag (`sv-SE`), the function compared bare codes, so a Swedish
  plan gave a business in Finland the Finnish fixed part and `fr-CA` gave Canada the English one. It reads the tag now;
  tests in `fixed-run.ts`.
- The list of duties stood in four files (`guard.ts`, `law.ts`, `fixed.ts`, `internal/rule.ts`); it is now
  `src/internal/duties.ts`. `law.ts` reads a day with `dayNumber`; `plan.ts` takes its 200 places from `SHARE_RULE`.
  No behaviour is meant to change: the existing tests and the pinned rule hashes pass as they were.

**For the reviewer:** `guard.ts` and `law.ts` are touched (imports in place of their own lists; `law.ts` also its day check).

Money code changed: none.

## Deviations:

- About 1,200 lines of code, data and tests, 340 of them stored answers, against "about 770".
- `runHistories` counts only what is sent to the model as an event; the `events` of a broken history also hold short
  texts of what happened around them (a payment, a dispute, a new limit of advertising).
- `test/same-run.ts` and `test/fixed-run.ts` were changed outside "Owns", for the repairs above.
- `docs/BUILD_REPORT.md` points to this report for the two long runs.
- The histories do not notice when `guardView` leaves out a paid month that has no row yet: that starves the share and
  spends nothing twice. `money-properties` holds that rule by its definition.
- Rule 14: nothing searched; all of it is specific to this product.

## Skipped:

No live check. Left to later tracks: accounts outside UTC, killed jobs and the 24 hours of a pending share (TLFM);
approvals, stops, switches and the 14 days (TLFG). The points for them stand in `docs/ARCHITECTURE.md`, "For whoever
calls it". No screen was left out.

## Decisions:

New in this step, already in `docs/DECISIONS.md`:

- TLFKS14a: (decided by the calling session) the plan's acceptance step lacked `skip_verify` with a check of the proof of a full run, as every other track has it, so the gate gave the full `pnpm verify` 1,000 s where it takes about 3,200 s. The step was cut anew as TLFKS14a: the builder runs `pnpm verify` to its end and the gate reads that run's log and results. No limit was raised and no test changed.

From TLFKS14, committed in `docs/DECISIONS.md` before the merge (seven lines, unchanged): the awaited property; the tag in
`fixedLanguageOf`; the one list of duties; advertising in the histories of KLF1; `stop` to every open row when lead
finding is switched off; the clock of the histories; the 340 calls of `same-answer.jsonl`.
