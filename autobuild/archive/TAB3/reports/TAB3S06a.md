STATUS: DONE

# TAB3S06a: `armFor`, the one way to ask which version of a platform thing acts

Built `packages/server/src/experiments/arm.ts` (`armFor`: names, the note of a unit, a visitor who becomes a person) and `guard-run.ts` (`runGuard`: reads, asks the rules, reports touches, keeps the time limit). TAB3S07 should look first at the first three points under Deviations.

## Done when

1. **Need and stories.**
   - `node autobuild/steps/tab3-checks.mjs needs TAB3S06a`: "TAB3S06a has what it needs (TAB7, TAB1S08c)"
   - `tab3-checks.mjs told platform list,start,arm,touch packages/server-admin/test/experiments/platform-guard.test.ts`: "33 stories passed for platform", the 17 of `arm` and `touch` among them.
2. **`arm.test.ts`**: 29 tests passed. By the points of the brief:
   - at most one draw, none before the rules reach it (no test, off, returning, silent or never confirmed watcher, another list, no list); `checkFacts` called once or twice, `facts` once per version
   - a visitor who becomes a person: noted with and without the person's id, with and without `fresh`; both at once in one process; a note that ends after the time limit
   - a drop by another process: still `b` at 9.9 seconds, `dropped` at 10.1 and at once with `fresh`; the same ages while nothing can be read
   - facts, a note and a report during which the clock runs on 11 seconds: `a`, uncounted
   - reads, a note, facts and a report that never answer: an answer within 2 seconds, with and without `fresh` (the report without only). The database that hangs is played by promises that never settle, not by a real silent server.
   - an open test switched off for all (through the seam) and for its kind (a row), running and with a watched winner, for a known unit, a new one and none: `a`, no draw, no note. While the switch alone cannot be read: no challenger once the reading is 10 seconds old, `none` with `fresh`.
   - a kind that watches itself; a note that throws; the content of the stored version; an act the kind does not have; 100 asks at once for one unit
   - statements: 0 without a test and with warm caches, 1 for a known unit. Counted as calls of platform functions, not at the driver.
   - Faults put into the code by hand: not waiting for the visitor's note and not asking the rules again after a report made tests fail at once. Three others passed at first (no time kept for `a`, a missing list revision read as 0, facts of `a` asked twice); I added cases, and each now fails a test.
3. `pnpm check:imports`: "imports ok: 3934 files, 18992 imports". `node tools/checks/experiments-imports.mjs`: ok.
4. `pnpm test packages/server/test/experiments packages/server-admin/test/experiments packages/server/test/health packages/experiment-rules`: 46 files, 1,196 tests passed. `pnpm test:split` over the server's `experiments` folder and platform-guard.test.ts: 318 passed. After these two runs only names and comments in arm.ts and test timeouts in arm.test.ts changed.
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each "verify: ok". `check` failed once before, on `no-crm-code` (the word "company" in arm.ts); renamed.
6. One full `pnpm verify` of the final tree: 1,633 files and 64,098 tests passed; 26 files and 48 tests skipped.

Verify: exit 0 in 1618 s

7. A rule was added to `packages/experiment-rules`, so KTB6 ran again: `--only KTB6 --gate`: "target met; 0 of 100,000 broken"; `--plant all --gate`: "24 of 24 found".

Deviations:
- **The 1.5 seconds are split.** Without `fresh`, lists, draw and a challenger's facts have 1.1 seconds, and the last 0.4 are for the version in use. The brief gives all loads 1.5 seconds together. Without the split a draw that hangs uses up the time in which the facts of `a` are read, and the ask ends at `none`. With `fresh` everything has the full time.
- **An ask with `before` waits for the whole ask of the visitor up to the end of its note**, not only for a note that runs already, and it is found by kind, subject and unit instead of test and unit. Two asks at once read the lists in any order, so the person could pass a note that had not begun.
- **A new rule, `heldTo`, in packages/experiment-rules**: which versions are held to a limit without a value. The condition was inside `recheckEffect`, which now asks `heldTo`.
- Files outside Owns, changed to wire this in or to avoid a second copy:
  - `kept.ts`, `open.ts`, `policy.ts`: a read takes `withinMs`; `clockNow` and `reportFailed` are exported to the folder
  - `row.ts`: `droppedOf`, now also used by `touch.ts` and `steps/recheck.ts`
  - `unit-name.ts`: `checkUnits`, now also used by `units.ts`
  - `faulty-db.ts`: the faults `note`, `unreadable` and `asked`
- In platform-guard-home.ts, `place` makes the process forget its open tests, because the row is written past every function. `unitFor` in a test that `waits` writes the unit's row: such a test draws nobody new (migration 4303), while GS32 asks for a unit counted in `b`.

Settled details:
- `why` of an answer `none`: `paused` when something could not be read, `none_allowed` for a limit or an unknown kind, `no_test` when nothing is in use.
- Whether the tenant has the feature is read only while a test is open and somebody is known, is kept 10 seconds, and counts for the oldest read. Only the feature is looked at, not whether the tenant is closed.
- When no list can be read and the version in use breaks a limit fixed in code, that touch is reported: the limit refused it, not the failed read. Facts of `a` that never come give `none` and no touch, also when a challenger was refused before.
- A report of a touch has what is left of the 1.5 seconds. One that is late goes on in the background and is reported as failed.
- A kind of a tenant, or one this process does not know, gets `none` and a report, no error.
- **Two rows that both count can stay**, as the brief says and the comment of `armFor` repeats: two processes that note the visitor and the person at the very same moment, or a note that ran past the time limit. No limit is passed and no side of the figures gains.
- No new row for the table of locks: `armFor` opens no transaction of its own beyond the note and `reportTouch`.

For later steps:
- TAB3S06b reuses `runGuard(ask, home)` of `guard-run.ts`. `home` is `{ read, tests(opts), takesPart(opts), draw(test, now) }`; `opts` (`ReadOpts`: `fresh`, `withinMs`) must be handed on to `openTenantTests` and `tenantOff`. `draw` may answer at once and can keep stage and share for the caller.
- TAB3S06b has to add the tenant's own switch: `look` takes `off` from `policyOf` alone. A switch of the home belongs into its `reads`, so that its age counts.
- TAB3S06b: the clock is `clockNow()` of `kept.ts`, the one the seams set; the time limit is `ANSWER_MS`.
- `runGuard` never rejects. `armFor` rejects only with a `TypeError` for a mistake of the caller.
- `Arm` is declared in `guard-run.ts` and exported from `@erp/server/experiments` with `armFor`.
- `PlatformGuardHome` sets the clock of all caches in its process until `close()`; `unreadable` and `reportFails` need a test file that mocks `@erp/db` with `faulty-db.ts`, as platform-guard.test.ts does.

Rule 14: nothing generic was needed, so nothing was searched outside the repository. The time limit is `withinDeadline` of `packages/server/src/deadline.ts`.

Skipped: nothing.
