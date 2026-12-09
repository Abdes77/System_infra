# Spec of track TFX1: flaky tests repaired without loosening them

A repair track of priority 1, part 0 (9 December 2026, owner's conversation). It needs no other
track. Step ids `TFX1S01`…; requirement ids `QFX1.<n>`. No migration.

## The tests (from `autobuild/FINDINGS.md`)

| Test | Seen | What is known |
| --- | --- | --- |
| `e2e/blocks-board.spec.ts:88` | T10C closing | failed once, passed in every later run |
| `e2e/blocks-board.spec.ts:68` | TSEC1 closing | failed once |
| `e2e/builder-page.spec.ts:30` | TSEC1 closing | failed once |
| `e2e/crm.spec.ts:81` | TK4 closing | failed in 2 of 4 full browser runs, passed alone 12 of 12 (added by the replan of 9 December, step TFX1S01b) |
| `packages/db/test/ping.test.ts` | T14R closing | timeout race |
| permissions `units.test.ts` | TSEC1 closing | runs 28.8 s of its 30 s limit |
| `packages/server/test/isolation-probe.test.ts` (or its path) | T01A closing | failed once |
| `packages/server/test/connectors/leak.test.ts` | T01A closing | failed once |
| `packages/server/test/background/cron.test.ts` | T01A closing | failed once again after T02A's repair |
| `tools/accept/report.mjs` | TSEC1 closing | prints "no row for suite kpi:jobs" with exit 0 |

`e2e/blocks-actions.spec.ts:61` belongs to track TK4 (its QK4.6); leave it to TK4 unless TK4 is
merged without it.

## Requirements

- **QFX1.1 Each flaky test is made deterministic, by its cause.** For each browser test: find
  what it races against (a save not yet committed, an animation, a list not yet refetched) and
  make the test wait for that event (a response, a committed marker, an element state), never a
  longer timeout, a fixed sleep, a retry or `test.fixme`/`skip`. For `ping.test.ts`: remove the
  race in the test or in the code it tests. Each repaired test passes 20 runs in a row
  (`--repeat-each 20` for Playwright, a loop for vitest), recorded in the step report.
- **QFX1.2 `units.test.ts` is made fast,** not given more time: find what makes it slow (setup
  per case, a database per case, a large matrix run serially) and cut it, keeping every
  assertion and every case. Target: under half its limit. The 30 s limit is not raised.
- **QFX1.3 `report.mjs`** either finds the row of `kpi:jobs` (the suite exists since T02A) or
  stops printing a false warning; a test covers it. No check is loosened.
- **QFX1.4 Nothing else changes.** If a test reveals a real product bug, repair the bug with a
  test, and say so in the report.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Repaired tests | 20 runs in a row each | as in QFX1.1 |
| `pnpm verify`, `pnpm test:e2e` | exit 0 | the commands |

## Step outline

1. `TFX1S01` (opus, medium): the board and builder-page browser tests (QFX1.1).
2. `TFX1S02` (opus, medium): `ping.test.ts` and `units.test.ts` (QFX1.1, QFX1.2).
3. `TFX1S03` (sonnet, medium): `report.mjs` (QFX1.3), acceptance and the documents
   (`autobuild/FINDINGS.md` lines marked repaired is the chain's; the track reports them).
