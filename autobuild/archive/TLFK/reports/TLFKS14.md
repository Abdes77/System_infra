STATUS: BLOCKED

Blocked by: the step's check cannot pass as it is written. The gate runs `pnpm verify` with a limit of 1,000 s, and a
full run takes about 3,200 s on this machine (3,033 s and 3,221 s in this step's two runs), so the gate ends it before
it can finish. No limit may be raised by the step, and the check belongs to the plan, not to the step's files. As the
calling session reports, the gate's log also shows `packages/server/test/intake/ai-map-limits.test.ts` failing at
2,566 ms against its own limit of 2 s: the test outside the track that is recorded as TLFK-F1 in
`autobuild/FINDINGS.md`. It can fail again in any full run under load.

What is needed: a corrected step whose check fits the length of a full run. The work itself is finished and stands in
the tree. What follows is the report as it was written before the gate ran; only its first line (`STATUS: DONE`) is
replaced by the above.

# TLFKS14 · Measures and acceptance

Verify: exit 0 in 3221 s

That was the second full run. The first ended with exit 1 after 3033 s: one test of 98,914, outside the track, failed
(`packages/server/test/intake/ai-map-limits.test.ts`, "12 columns of 100,000 different amounts are merged in under
2 s", 3,376 ms). Alone it takes 1.3 to 1.6 s of its 2 s, in the second run 1,856 ms. It is written to
`autobuild/FINDINGS.md` as TLFK-F1; test and limit were not touched. It can fail again under load.

## Done when

1. `node packages/finder/test/gate.mjs purity surface complete same-answer same-answer.node guard`: exit 0, "gate ok".
2. `node tools/kpi/finder-money.mjs --only model --gate`: exit 0, "KLF1: model half: 0 of 100000 histories broken;
   2841580 events, 261367 of them refused; seed 39109; 8.1 s; … target met". Without `--only model`: exit 2, "the
   database half comes with TLFM". `tools/kpi/test/finder-money.test.ts` (14 passed): a grant as an addition is found
   and named `grant`, and played again from its seed; ten other faults are each named by their rule. The unchanged
   model reaches all 15 events, 11 refusals and 4 phases.
3. `node tools/checks/kpi-log.mjs KLF1` and `… KLF2`: both exit 0. KLF2 and KLF-same are in `autobuild/kpi.json` too.
4. `pnpm test:e2e`: exit 0, 196 passed, 2092 s; then `pnpm verify` with nothing else running: the second run exit 0,
   2,371 files and 98,851 tests passed, 34 files and 63 tests skipped.
5. `docs/HUMAN_TODO.md` holds 39-1, now with the lawyer's points of `.tmp/for-s14.md`. The source of the package was
   read once for names, words and doubled helpers (see Repairs). Of the older tests only parts were read.

## The repair ordered while the step ran

`packages/finder/test/same-run.ts`: `fc.assert` is awaited now. With a temporary fault in `keysV1` (domain keys `q:`
instead of `d:`) the test fails when awaited; without `await` it was reported as passed, with only an unhandled
rejection beside it. The faults were taken out again (`src/internal/keys.ts` is unchanged).

- The same trial showed that the property never made a telephone number that gives a key: a fault in the telephone key
  passed even when awaited. A generator for such numbers was added; now that fault is found too.
- No fault in `keysOf`: 500 runs in the test, and once 100,000 with another seed. No key, list, vector or hash changed.
- Every other test of the package was searched for a promise nobody awaits: none.

## Repairs in `packages/finder/src`

- `fixed.ts`, `fixedLanguageOf`: a real misfit of two parts. A plan's `language` is a tag (`sv-SE`), the function
  compared bare codes, so a Swedish plan gave a business in Finland the Finnish fixed part and `fr-CA` gave Canada the
  English one. It reads the tag now; tests in `fixed-run.ts`. What is no text counts as unknown, so `stopPage` still
  never throws.
- The list of duties stood in four files (`guard.ts`, `law.ts`, `fixed.ts`, `internal/rule.ts`); it is now
  `src/internal/duties.ts`. `law.ts` reads a day with `dayNumber`; `plan.ts` takes its 200 places from `SHARE_RULE`.
  No behaviour is meant to change: the existing tests and the pinned rule hashes pass as they were.

**For the reviewer:** `guard.ts` and `law.ts` are touched (imports in place of their own lists; `law.ts` also its day check).

Money code changed: none.

## Deviations:

- About 1,190 lines of code, data and tests, 340 of them stored answers, against "about 770".
- `runHistories` counts only what is sent to the model as an event; the `events` of a broken history also hold short
  texts of what happened around them (a payment, a dispute, a new limit of advertising).
- `test/same-run.ts` and `test/fixed-run.ts` were changed outside "Owns", for the ordered repair and the repair above.
- `docs/BUILD_REPORT.md` points to this report for the two long runs, so that no file changed after the verify.
- The histories do not notice when `guardView` leaves out a paid month that has no row yet: that starves the share and
  spends nothing twice. `money-properties` holds that rule by its definition.
- Rule 14: nothing searched; all of it is specific to this product.

## Skipped:

No live check. Left to later tracks: accounts outside UTC, killed jobs and the 24 hours of a pending share (TLFM);
approvals, stops, switches and the 14 days (TLFG). The points for them stand in `docs/ARCHITECTURE.md`, "For whoever
calls it". No screen was left out.

## Decisions:

- TLFKS14: (repair ordered by the calling session) the property over `keysOf` in `test/same-run.ts` was not awaited, and `fc.assert` of fast-check 5 gives a promise: a broken property let its test pass. It is awaited now, and its telephone numbers are now long enough to give a key, which they never were. No fault in `keysOf` was found, also not in 100,000 runs; no other promise in the package's tests is left alone.
- TLFKS14: `fixedLanguageOf` reads the tag a plan has: with `sv-SE` a business in Finland got the Finnish fixed part and with `fr-CA` one in Canada the English one, since only the bare codes matched. What is no text counts as an unknown language, so the stop page still never throws.
- TLFKS14: the list of duties stood in four files and is now one (`src/internal/duties.ts`); `law.ts` reads a day with `dayNumber`; the 200 places of the plan check are `SHARE_RULE.minPlaces`. No answer and no pinned hash changed.
- TLFKS14: in the histories of KLF1 advertising takes what `guardView` leaves it, so an error of `guardView` shows as money or budget exceeded. The gap a dispute or a lower budget opens is noted at that moment and may only shrink. Bookings of advertising lower the money received and its spending by the same amount.
- TLFKS14: in the histories switching lead finding off sends `stop` to every open row in the same transaction, as design 4.3 has it; a switch without it would leave a grant that advertising no longer sees (for TLFM, `docs/ARCHITECTURE.md`).
- TLFKS14: the clock moves at the same places of every history, so that each sees three months; accounts outside UTC, killed jobs and the 24 hours of a pending share are left to the database half (TLFM).
- TLFKS14: `test/same-answer.jsonl` holds 340 calls of the 27 functions; the three constants are covered by the functions that read them. Texts are compared, so the order of members counts too.
