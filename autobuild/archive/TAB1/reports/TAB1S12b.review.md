# TAB1S12b: review

No changes needed. The step's outcome is still not reached: KTB 4 is 10.61 ms at p95 with a fresh list, and the
limit is 10 ms. The builder's report says so plainly, which the brief allows as an honest end of this step.

## What the brief told the reviewer to look for first

- **A `fresh` caller who gets a read begun before it asked:** none found. A fresh caller only ever gets
  `slot.next`, and `begin` empties that before the read's first statement is sent. Who asks after that waits
  for the next read, also within the same millisecond.
- **A promise nobody handles:** none found. The list of a read begun for waiting callers is passed on to their
  shared promise, and each caller holds a promise that follows it. A read that begins without `fresh` is awaited.
- **A slot that stays stuck:** none found. Every begin empties the waiting place and clears its timer. The end of
  the newest read, well or not, begins the next one, and a hanging read is passed after 1 second. The late end of
  a passed read changes neither `running` nor a newer list.

## Tests

I planted three faults in `open.ts`, one at a time, and put the code back (compared byte for byte):

- the pending turn not cleared: 2 cases failed
- the first read begun at once, not at the end of the turn: 2 cases failed
- waiting callers not always answered by the read that begins: 16 cases failed

Only one old case was removed. It tested "each call for itself", the rule this step replaces, and its second half
is now in the case of the hanging read.

## Notes, no change made

- **A fresh call inside an open tenant transaction** (low; no product code does this today). The shared read may
  begin in another caller's context, so it may need its own place under the tenant's cap on database work
  instead of using the caller's. The wait for a place is at most 2 seconds and then fails with `TENANT_BUSY`, so
  it cannot block for ever. I found this by reading the code, not by a test. TAB3 should ask for the list before
  it opens a transaction.
- **A caller who waits for a read that itself hangs** has no time limit in `open.ts`. The brief asks only for
  those who come later, and the report says it. TAB3 needs its own limit for a single caller.
- **Noise in KTB 4.** The part "a tenant's tests" has no fresh call and its path did not change, yet its p95 was
  17.07, 14.56 and 18.45 ms in the three full runs. The miss of 0.61 ms is smaller than that spread, so one run
  does not show on which side of 10 ms this code lies. The recorded result stays a miss, and I did not repeat it.

## Also checked

- The harness, `packages/db`, migrations, frozen contract files and the exported names and types of `open.ts` are
  unchanged. Nothing was copied, so `THIRD_PARTY.md` needs no row.
- `docs/KPI_LOG.md` has one row each for KTB3 and KTB4 of this step. They agree with the report,
  `autobuild/kpi.json` and `docs/acceptance/experiments.json`.

## Commands

- `pnpm test packages/server/test/experiments packages/server/test/isolation/experiments.test.ts`: 8 files, 178
  tests passed. `open.test.ts` alone, five more times on the restored code: 34 passed each time.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Not run: the full `pnpm verify` (`TAB1-common.md` says so for a review) and the two KPI commands, because no code
  changed.
