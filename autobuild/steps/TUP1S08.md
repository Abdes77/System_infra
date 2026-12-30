# TUP1S08 · The whole path, and what it costs

## Outcome

One test goes the whole way with two users of one role: a change, the answer, what is drawn, the other session. Two measures say that the largest layer costs little at the start of the app and nothing one can feel when drawn.

## Gate and speed

- The gate runs the checks of this step in autobuild/plan.json: report lines, `surface`, typecheck, lint, check, and the tests under "Done when". **You do not start `pnpm verify` and wait for none**: the whole run of TUP1S10 answers for this step.
- Start `pg_ctlcluster 16 main start` before anything that uses the database. Run tests by naming their files, never a whole package. Start independent slow commands side by side in one call (test files of different packages; typecheck beside a test), at most two heavy ones at once. Never two at the same moment that create databases: `pnpm db:setup` and every `node tools/verify.mjs --only ..` do.
- A script you write to measure or try something ends in about a minute, unless its reading needs longer. Tests measure work (calls, statements, passes), not time, wherever they can. No test is skipped, loosened, retried or run less often than this page says, and no limit is raised.
- Labels of the report (`Rule 14:` and the others) stand at the start of a line, no bullet, no bold, their content on the same line. A path outside "Owns" that the work needs: a line `Also changed: <path>: <why, a full sentence>`. An open point: a line `- TUP1S08: ..` at the end of docs/DECISIONS.md. Every process you started is ended. Files under autobuild/ other than your report and those under "Owns" are not yours.

## Read

- autobuild/SPEC.md: the KPI table (KUP4, KUP5), Q47.108, Q47.110; docs/design/part-47.md section 12
- packages/server/test/personal/support.ts, layout.test.ts and layout-feed.test.ts (the world, the call, the feed)
- tools/kpi/personal.mjs (its head says what a measure exports), tools/kpi/personal/kup4.mjs, api-child.ts (`cost`), shared.mjs, kup13.mjs; tools/kpi/test/personal-measures.test.ts
- packages/config/test/personal-gen.ts, packages/config/src/personal/limits.ts

## Owns

- packages/server/test/personal/layout-path.test.ts (new)
- tools/kpi/personal/kup4.mjs, api-child.ts, kup5.mjs, layout-child.ts (new when kup5 needs a TypeScript process), tools/kpi/test/personal.test.ts, personal-measures.test.ts
- autobuild/kpi.json and docs/KPI_LOG.md (written by the measures), docs/DECISIONS.md (`- TUP1S08:` lines)

## Do not change

The `protect` list of this step in autobuild/plan.json. What else a step before this one made stays as it is; a mistake in it is a repair of at most a few lines, named in the report, or `STATUS: BLOCKED`. No product code: what the path or a measure shows to be wrong is a finding in the report, and `STATUS: BLOCKED` when the step cannot pass without its repair. The targets are the spec's.

## Interfaces

- **No browser test.** The spec says "e2e with two users of one role, a drawer"; the browser suite is at its limit and new tracks add none to it (autobuild/CHAIN.md, "Browser suite at its limit"). In its place: this path through the real server, and the drawn proofs of TUP1S07 (page, drawer, modal). The suite that exists runs in TUP1S10. Say this on the line `Interfaces kept:`.
- **layout-path.test.ts**, titles `path 1: ..` to `path 6: ..`, through the request path (`createPersonalWorld`): (1) the owner arranges the menu and a page of the template with a list, a detail with sections and tabs; `config.resolved` gives the layout, and `applyPersonalNav` and `applyPersonalPage` over that answer give the order asked for; (2) the colleague of the same role gets an answer equal, member by member, to the one before; `config`, `permissionsVersion`, `configVersion` and `accessDigest` of both are what they were; (3) the admin publishes a new version with a new menu item, a new column and a new section: all appear for the owner at their places, and what was hidden stays hidden; (4) a page that opens in a drawer: its layout is under its own page id and is drawn from it; (5) undo, undo again, reset of one target, reset of all; (6) the owner's role is taken away and given back: in between nothing of the hidden pages is in the answer, afterwards the arrangement is back.
- **KUP4, second half**, in kup4.mjs beside the first: a third side `largest` in `cost` of api-child.ts: a member whose rows reach `layoutTargets` or `layoutBytes`, whichever comes first, written through the store of the server and naming ids of the app; asked in turn with the other two, so a stall weighs on all. Reading: `config.resolved` of that side at most **15 ms** more at p95 than with the features off; the first half (3 ms, statements) stays as it is and must still pass. The measure throws when the answers do not carry the layer (count the targets), so that it never reads an absence. `target` and `value` name both halves; `kup4Reading` stays a pure function with cases for the new half.
- **KUP5**, kup5.mjs: 2,000 blocks over the pages and a menu of 200 items with a layer that orders and hides in every container: `applyPersonalNav` and `applyPersonalPage` for all, at least 300 rounds after warming, **at most 10 ms at p95**. The result of each round is used and compared once with what it must be. A pure function judges the numbers and has its cases in personal-measures.test.ts (just below, just above, too few rounds, a layer that did nothing).
- Both end what they start, also after an error; no other heavy command runs beside a measure. A measure ends in a few minutes; KUP4's rounds are not lowered.
- Rule 14: `crmWorkspace`, `widen`, `overrideFeatures`, `p95`, `onDatabase` and `tenth` are reused.

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/server/test/personal/layout-path.test.ts 'path=6'` passes, twice in a row
- `pnpm test tools/kpi/test/personal.test.ts tools/kpi/test/personal-measures.test.ts` passes
- `node tools/kpi/personal.mjs --only KUP4,KUP5 --gate` passes, with nothing beside it, and `node autobuild/steps/tup1-checks.mjs readings KUP4 KUP5` passes
- typecheck, lint and check pass (`node tools/verify.mjs --only ..`, one after the other)
- `node autobuild/steps/tup1-checks.mjs surface TUP1S08` passes
- The report has `Rule 14:`, `Interfaces kept:` and `Readings:` (both numbers, and the size of the layer measured)

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run the commands under "Done when". (2) Plant each fault below, and one of your own, and see a test go red for each; one that stays green is a finding: add the missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed exported function to **all** its callers (`grep -rn`). (4) Repair what is wrong; a protected file only with the reason. (5) Write into your report, each at the start of a line with its content on that line: `Ran:` (commands and results), `Planted:` (each fault and the case that went red), `Callers:`, `Read:` (files read whole). `node autobuild/steps/tup1-checks.mjs reviewed TUP1S08` checks these lines. The speed rules above are yours too; you start no whole run.

Faults: `load` answers no layout (the measure must throw, not pass); the colleague gets the owner's layer; a new column is put last; the limit of 15 ms compared with the wrong side; `reconcileLayout` left out on the server.

Ask: does the largest layer name ids that are in the app (one of ids that are gone costs less)? Would `path 2` see a change of one member of the answer? Is a number in the report one that autobuild/kpi.json holds?
A repair of a test or a measure is yours; run the measure again after it.

## Out of scope

- K3, K5, K6 and the bundle (TUP1S10). A change of product code for speed.
