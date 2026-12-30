# TUP1S08 · The whole path, and what it costs

## Outcome

One test goes the whole way with two users of one role: a change, the answer, what is drawn, the other session. Two measures say that the largest layer costs little at the start of the app and nothing one can feel when drawn.

## Gate and speed

- The gate runs the checks of this step in autobuild/plan.json. **You do not start `pnpm verify` and wait for none**: GitHub runs everything once for TUP1S08, on the commit that closes TUP1S08, and the last gate of TUP1S09 asks for it. `whole` in your gate is about TUP1S06a and TUP1S07; what it says is red is repaired by the reviewer of this step, with a case and an `Also changed:` line. **This line wins** over "run `pnpm verify`" in CLAUDE.md, over builder rule 7 and reviewer rule 4 of autobuild/RULES.md, and over the line on `pnpm verify` in your prompt: that whole run stands in their place.
- Start `pg_ctlcluster 16 main start` before anything that uses the database. Name the test files, never a whole package, and put files of several packages into **one** `pnpm test` command. Beside it at most `pnpm typecheck` or `pnpm lint`. Never two at the same moment of these, for each prepares the databases: `pnpm test`, `tup1-checks.mjs cases`, `tools/kpi/personal.mjs`, `tools/verify.mjs --only ..`, `pnpm db:setup`.
- A script you write to measure or try something ends in about a minute, unless its reading needs longer. Tests measure work (calls, statements, passes), not time, wherever they can. No test is skipped, loosened, retried or run less often than this page says, and no limit is raised.
- Labels of the report (`Rule 14:` and the others) stand at the start of a line, no bullet, no bold, their content on the same line. A path outside "Owns" that the work needs: a line `Also changed: <path>: <why, a full sentence>`. An open point: a line `- TUP1S08: ..` at the end of docs/DECISIONS.md. Every process you started is ended. Files under autobuild/ other than your report and those under "Owns" are not yours.

## Read

- autobuild/SPEC.md: the KPI table (KUP4, KUP5), Q47.108, Q47.110; docs/design/part-47.md section 12
- packages/server/test/personal/support.ts, layout.test.ts and layout-feed.test.ts (the world, the call, the feed)
- tools/kpi/personal.mjs (its head says what a measure exports), tools/kpi/personal/kup4.mjs, api-child.ts (`cost`), shared.mjs, kup13.mjs; tools/kpi/test/personal-measures.test.ts
- packages/config/test/personal-gen.ts, packages/config/src/personal/limits.ts; packages/server/test/procedures/support.ts (`crmWorkspace` and its `extra`); apps/client/test/personal-answer.json (TUP1S07)

## Owns

- packages/server/test/personal/layout-path.test.ts (new)
- tools/kpi/personal/kup4.mjs, api-child.ts, kup5.mjs, layout-child.ts (new when kup5 needs a TypeScript process), tools/kpi/test/personal.test.ts, personal-measures.test.ts
- **only when a measure misses**: packages/server/src/personal/load.ts, layouts.ts, keep.ts, parts/layout.ts and packages/config/src/personal/{lists,places,apply,ops,stay}.ts, to make them faster (below)
- autobuild/kpi.json and docs/KPI_LOG.md (written by the measures), docs/DECISIONS.md (`- TUP1S08:` lines)

## Do not change

The `protect` list of this step in autobuild/plan.json. What else a step before this one made stays as it is; a mistake in it is a repair of at most a few lines, named in the report, or `STATUS: BLOCKED`. The targets are the spec's.

**When something is wrong it is repaired, not reported as blocked.** A measure that misses: find where the time goes (a counter or a profile, not a guess), repair it in the files named above without changing what the functions answer, keep every case of TUP1S01 to TUP1S06a green, and measure again; the line `Repaired for speed:` says what was slow and what it is now, or "nothing". A fault the path finds is repaired in its file with a case and an `Also changed:` line. A larger one is described so that a repair step can be cut from it.

## Interfaces

- **No browser test.** The spec says "e2e with two users of one role, a drawer"; the browser suite is at its limit and new tracks add none to it (autobuild/CHAIN.md, "Browser suite at its limit"). In its place: this path through the real server, and the drawn proofs of TUP1S07 (page, drawer, modal). The suite that exists runs in TUP1S10. Write this as a `- TUP1S08:` line in docs/DECISIONS.md, with the reason and what stands in its place.
- **layout-path.test.ts**, titles `path 1: ..` to `path 6: ..`, through the request path (`createPersonalWorld`): (1) the owner arranges the menu and a page of the template with a list, a detail with sections and tabs; `config.resolved` gives the layout, and `applyPersonalNav` and `applyPersonalPage` over that answer give the order asked for; (2) the colleague of the same role gets an answer equal, member by member, to the one before; `config`, `permissionsVersion`, `configVersion` and `accessDigest` of both are what they were; (3) the admin publishes a new version with a new menu item, a new column and a new section: all appear for the owner at their places, and what was hidden stays hidden; (4) a page that opens in a drawer: its layout is under its own page id and is laid from it, **and apps/client/test/personal-answer.json is, member by member, what the server answers now** for the same operations: its pages, record types and `personal` (so what TUP1S07 draws is a real answer); (5) undo, undo again, reset of one target, reset of all; (6) the owner's role is taken away and given back: in between nothing of the hidden pages is in the answer, afterwards the arrangement is back.
- **KUP4, second half**, in kup4.mjs beside the first: a third side `largest` in `cost` of api-child.ts.
  - **Its app.** The CRM alone has about 28 pages; an arrangement of all of it is some 18 kB. So this side is `crmWorkspace('standard', extra)` with generated pages (blocks with ids as long as real ones, lists, sections), until an arrangement of **ids that are in the app** reaches the largest the store takes: `layoutTargets` rows or `layoutBytes`, by the count of TUP1S05 (the larger of `layout` and `previous`), whichever comes first. It is written through the store of the server. No id is made up or gone.
  - **What it is compared with**: a member of a workspace with the same `extra` and the features off. The two workspaces of the first half stay as they are, for their 3 ms and their statements.
  - **When it is made**: after `statementsOf`, which refuses a process older than 60 s. Of the largest side only `config.resolved` is asked, in turn with its other side, so a stall weighs on both. The rounds stay 2,000. `ask` ends after its limit (300 s, its parameter `withinMs`): if three sides need longer, give this call its own number and say so; it is a limit of the tool, not of the target.
  - **Reading**: at most **15 ms** more at p95; the first half must still pass; `target` and `value` name both. `kup4Reading` stays pure, and throws when the answers carry no layer or fewer targets than were stored, and when the stored rows are below 60 kB and below 200 targets.
- **KUP5**, kup5.mjs: **one page of 2,000 blocks** (`pageNodes`), with one container of at least 300 and lists, details and tabs, and a menu of 200 items; the layer orders in every container and hides **only leaves and entries of lists**, since a hidden holder lets the function skip all below it. `applyPersonalNav` and `applyPersonalPage` for both together, at least 300 rounds after warming, **at most 10 ms at p95**. The result of each round is used; one is compared with what it must be; the reading throws when fewer than 1,900 blocks are in the result.
- **Cases** in personal-measures.test.ts, both judges being pure functions: `KUP4 largest` 6 (at 15 ms; just above; stored rows below the size; an answer without the layer or with fewer targets; too few rounds; the first half still decides) and `KUP5` 6 (at 10 ms; just above; too few rounds; a layer that did nothing; fewer than 1,900 blocks; a result that is not the expected one). The four `measure KUP4: ..` cases that are there stay.
- Both end what they start, also after an error; no other heavy command runs beside a measure. A measure ends in a few minutes; KUP4's rounds are not lowered.
- Rule 14: `crmWorkspace`, `widen`, `overrideFeatures`, `p95`, `onDatabase` and `tenth` are reused.

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/server/test/personal/layout-path.test.ts 'path=6'` passes, twice in a row
- `node autobuild/steps/tup1-checks.mjs cases tools/kpi/test/personal-measures.test.ts 'KUP4 largest=6' 'KUP5=6' 'measure KUP4:=4'` and `pnpm test tools/kpi/test/personal.test.ts` pass
- `node tools/kpi/personal.mjs --only KUP4,KUP5 --gate` passes, with nothing beside it, and `node autobuild/steps/tup1-checks.mjs readings KUP4 KUP5` passes
- typecheck, lint and check pass (`node tools/verify.mjs --only ..`, one after the other)
- `node autobuild/steps/tup1-checks.mjs surface TUP1S08` passes
- The report has `Rule 14:`, `Interfaces kept:`, `Readings:` (both numbers, the size of the layer in bytes and targets, the blocks in the result) and `Repaired for speed:`

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run the commands under "Done when". (2) Plant each fault below, and one of your own, and see a test go red for each; one that stays green is a finding: add the missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed exported function to **all** its callers (`grep -rn`). (4) Repair what is wrong; a protected file only with the reason. (5) Write into your report, each at the start of a line with its content on that line: `Ran:` (commands and results), `Planted:` (each fault and the case that went red), `Callers:`, `Read:` (files read whole). `node autobuild/steps/tup1-checks.mjs reviewed TUP1S08` checks these lines. The speed rules above are yours too; you start no whole run.

Faults: `load` answers no layout (the measure must throw, not pass); the colleague gets the owner's layer; a new column is put last; the limit of 15 ms compared with the wrong side, or with an app without `extra`; the layer of KUP5 hides the holder of 1,000 blocks; `reconcileLayout` left out on the server.

Ask: does the largest layer name ids that are in the app (one of ids that are gone costs less)? Would `path 2` see a change of one member of the answer? Is a number in the report one that autobuild/kpi.json holds?
A repair of a test or a measure is yours; run the measure again after it.

## Out of scope

- K3, K5, K6 and the shell (TUP1S10). A change of what a function answers.
