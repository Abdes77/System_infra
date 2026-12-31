STATUS: DONE

# TAB3S06b: `tenantArmFor`, `tenantArmsFor` and `pageArm`

Built `packages/server/src/experiments/tenant-arm.ts` (both ways to ask), `runGuardForPage` in `guard-run.ts` (the same reads, checks and reports as `runGuard`, asked once per version) and `packages/experiments/src/page.ts` (`pageArm`, `drawTestUnit`). TAB3S07 should look first at the first three points under Deviations.

## Done when

1. **Need and stories.**
   - `node autobuild/steps/tab3-checks.mjs needs TAB3S06b`: "TAB3S06b has what it needs (TAB7, TAB1S08c)"
   - `tab3-checks.mjs told tenant arm,touch packages/server-admin/test/experiments/tenant-guard.test.ts`: "17 stories passed for tenant". The platform's home was rearranged, so its own were told again: "33 stories passed for platform".
2. **`tenant-arm.test.ts`**, by the points of the brief:
   - 2,000 units in each of running, waits, paused, returning, off, dropped, watching and intake over: the page's version, counted version, stage, ref and content equal those of `tenantArmFor`. A quarter of the units each has no stage, stage 1, stage 2 and a stage the test does not have; 1 in 100 is nobody. Each state also has the exact list of pairs "given:counted" that must occur, so a run that gives `a` to all fails.
   - a drop between the page's answer and its `validUntil`: `b` at 9.9 seconds, `a` uncounted after 10
   - two tenants with the same kind and subject at once, and while A's database fails or hangs. The failing database is played by a `read` that rejects or never settles, not by a real silent server.
   - a `tenantId` of B with A's database: `TypeError` from both functions
   - a kept stage whose version has a part in the newest stage, and one whose version has none there now: the unit keeps `b`
   - an open test, then switched off for all (seam, never a row), its kind and its tenant (rows), running and with a watched winner: both give `a` alone after 10.001 seconds. For the tenant's switch the other tenant has the same kind and goes on; for the kind's switch the other tenant goes on with another kind; the switch for all stops both.
   - beyond the brief: the age counted from the oldest read, one report in 10 seconds, a failed report tried again, facts that never come, a refused `a`, a tenant without the feature
   - 12 faults put into the code by hand, one at a time (for example `validUntil` from now, no tenant switch, no throttle, stages of a paused test): each made at least one test fail.
3. `page.test.ts` and `page.node.test.ts`: the table of 25 cases of `pageArm` in both window types.
4. `pnpm test packages/experiments packages/server/test/experiments packages/server-admin/test/experiments`: 37 files, 1,079 tests passed. `pnpm test:split packages/server/test/experiments`: 12 files, 316 passed.
5. `pnpm check:imports`: "imports ok: 3940 files, 19022 imports". `node tools/checks/experiments-imports.mjs`: ok.
6. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each "verify: ok".
7. One full `pnpm verify`: 1,636 files and 64,200 tests passed; 26 files and 48 tests skipped. After it only the last line in docs/DECISIONS.md was reworded and this report written.

Verify: exit 0 in 1577 s

Deviations:
- **`tenantArmsFor` answers one member more than design 7.3: `newUnitsUntil`** (a time, or null). For a test that waits or whose intake is over, a known unit keeps its version and a new one gets the version in use. The members of the brief cannot tell a page which of the two it has, so its answer could not equal `tenantArmFor`'s.
- **`pageArm` gives `none`, not `a`, when `allowed` is empty.** `a` was refused by a limit then. It answers `{ version, counts, stage }`, because the version given is not always the one to note.
- **A tenant without the feature, winner watched: the two functions differ.** `tenantArmFor` gives the winner uncounted (frozen story GS25), a page gets `a` alone (brief). Design 7.3 says such a test "counts as switched off", which GS25 contradicts for `tenantArmFor`.
- `guard-run.ts` changed by more than small additions: `run` was split into `openAsk` (reads, checks, reports) and what `runGuard` does with it, so that the page uses the same code. The behaviour of `armFor` is unchanged: `arm.test.ts` passes as it was.
- Files outside Owns: `tenant-units.ts` (`takesUnitsUntil` and `takesNewUnits`, now the one condition of the note, the ask and the page), `kept.ts` and `arm.ts` (one export each to the folder), `platform-guard-home.ts` (the group `arm` moved into the class both homes share), `kinds.test.ts` (two names in the list of exports).

Settled details:
- `drawTestUnit` in `page.ts` is the one draw of a unit with or without a stage; the server and the page both call it.
- The answer of `tenantArmFor` has `stage` and `share` only when `counts` is not null.
- `current` is what the rules come to for somebody who takes no part, also when a limit refuses that version. While the test is paused, off or returning it is `a`.
- When something could not be read, `validUntil` is the time of the answer, or earlier when an old reading was used, so the page asks again at the next visit.
- One report in 10 seconds is kept per tenant, kind, subject, test, version and code of the limit. A report that failed is not kept and is tried again by the next page.
- `tenantId` is compared with `db.tenantId` as text: the same id in other letters is a `TypeError` too.
- No new row for the table of locks: the only change written is that of `reportTouch`.

For later steps:
- TWS: `testId` and `stages` stay on the server or edge that draws; the visitor gets the content only. Hand `pageArm` a `now` of a clock that agrees with the server's: a clock that is behind makes an answer live longer.
- TWS: keep the stage together with its `testId`, and hand it over only for that test. Every test has a stage 1, so a stage of an earlier test would pass for a known unit of the new one.
- TWS: note with `version: counts` and `stage`; go on with `stored`.
- TAB3S08b, S09b: the group `arm` is in `StoredGuardHome`; a home adds `ask`, `unitsOf`, `plantUnit` and `switchTenant`. `withoutFeature` in `TenantGuardHome` takes the feature away for one ask and gives it back, so `loseFeature` (GS43) needs a lasting form.
- TAB3S08b, S09b: `TenantGuardHome` needs a tenant with `experiments.core` and a test file that mocks `@erp/db` with `faulty-db.ts`; it sets the clock of all caches in its process until `close()`.
- TAB3S12: `tenantArmsFor` asks the kind for the facts of each version one after the other, at every call; nothing of that is kept.

Rule 14: nothing generic was needed, so nothing was searched outside the repository. The throttle of the reports is `keptReads` of `kept.ts`.

Skipped: nothing.
