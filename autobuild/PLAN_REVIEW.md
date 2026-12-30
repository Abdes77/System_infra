# TUI19 · Review of the plan

Three critics (Opus, high, read only) read the plan of commit 2a9f8dcb4 on 23 December 2026: **A** completeness and architecture, **G** step design, gates and tests, **M** model, effort, cost and reuse; fifteen findings each. Every claim was held against the code before anything was changed.
Result: 45 findings, 37 applied, 8 applied in a changed form (marked **changed**), none rejected whole. 16 steps became 20; ids S02, S05, S10 and S13 were split into a and b. Afterwards the browser time went from 90 s to 60 s (board order 112) and to 74 s (order 132), see the end.

## A · Completeness and architecture

| Id | Finding | Result |
| --- | --- | --- |
| A1 | Switching restore off strands a running restore | Applied: QU19.7, S08, Decision 10. The newest run is read before the switch is offered and again before it is sent; tests for open, `needs_command`, failed read and a run that begins in between. A guard of the screen only: the server does not refuse and the plan tab (TUI08) can still do it; named for the chain session in SPEC section 9 |
| A2 | "Take back" can stop too early, wave 0 impossible | Applied: QU19.5, S06, Decision 8. Explicit `tenantIds`, each once; tests with 100 refused before 50 good ones, and wave 0 |
| A3 | Scans do not cover every screen, no gate notices | **Changed**: fixed list of named states in SPEC section 8 and the check `scans`. "Each drawer and dialog" became the riskiest ones, the others in component tests (decision of the caller, browser time) |
| A4 | Reasons of skipped and failed customers and failed restores | Applied: S05b (`targetReason`), S09 (table of sentences), tests for each code and an unknown one |
| A5 | "By whom" is not in the list of restores | Applied: only in the opened run; one rule for names of staff on all screens; row in section 9 |
| A6 | Sentence on the workspace's sign-in page dropped | Applied: S11 builds it by `mountClientApp({ kind: 'workspace' })`, one line in `login.tsx`; S14 scans it; row 161 is finished by this track |
| A7 | Why `apps/workspace` fits the four packages, and enforce it | **Changed**: the allowed files of `src` are checked by `markers.mjs` (S13b), not `layout.mjs`, so that the whole border stands in one check; metafile rule in `deploy-build.mjs` (S13a); a fixture each |
| A8 | TUI01 is not told | Applied: exact message in SPEC section 7; S11's test fails on a second registry |
| A9 | `ConfirmDialog` is not TUI08S04's | Applied: thin wrapper `ConfirmCare` in `views/care/confirm.tsx` on TUI08's `ConfirmDialog` with three optional props more; a test keeps subject and names visible |
| A10 | Second permissions not covered | Applied: QU19.1, QU19.4; tests in S02b, S05a, S05b |
| A11 | Regions have no source | Applied: typed and counted by `tenants.list({ region })`; Decision 21 |
| A12 | Resolved alerts have no customer name | Applied: `tenants.get` for the opened alert, with a test |
| A13 | Overridden gate cannot be read | Applied: "Went on although the check failed", without a name |
| A14 | No "Out of scope", row 97 | Applied: SPEC section 12; S16 names the address for TUI20 |
| A15 | "Asks first" contradicts acknowledge | Applied: QU19.16 lists what asks and the one exception |

## G · Step design, gates and tests

| Id | Finding | Result |
| --- | --- | --- |
| G1 | The verify gate believes text | Applied: `report` reads the log and vitest's own record. A failed assertion, an unhandled error, another red check, a record of another run, or code changed after the run began never passes |
| G2 | The reviewer's confirmation is not checked | Applied: instructions in every brief; `Log read: ...` and the reviewer's own run are checked; "changed code" comes from `git status` |
| G3 | Acceptance refuses the second form | Applied: S15 uses the same check; exit 0 is proven at the closing |
| G4 | Two steps at once are impossible | Applied: every side-by-side line removed, Decision 19; commands inside a step still run in parallel |
| G5 | Browser seconds are typed | Applied: `seconds` reads Playwright's record. **Changed** for S14: the app starts inside the test, so its start is in the record without a figure of its own |
| G6 | S10 does not fit its budget | Applied: named states, others in component tests, pictures only with `CARE_PICTURES=1`; S02b measures one reading first |
| G7 | No `test:pwa` although S11 moves the service worker's start | Applied: S11 runs `test:pwa`, `e2e/device`, smoke and sign-in; S15 `test:pwa --strict` |
| G8 | The namespace `staffws` is never loaded | Applied: `packages/i18n/src/init.ts` in S12, test through `initI18n` |
| G9 | S13's host test has no database | Applied: only 503 and 404 there; the answer for the tenant by `deploy-build` and S14; `removeSupportStaff` named |
| G10 | New and old specs never in one database | Applied: S10b runs them in one command; template and customer of its own |
| G11 | The picture check proves nothing | Applied: names, both widths from the JPEG header, no two alike |
| G12 | Fixed first-load limit | **Changed**: the check `shell` builds the step's base commit itself (7 s) instead of reading a written figure. The base is 321.27 kB, not 319.73 kB |
| G13 | `check:selftest` has 60 s | Applied: seconds before and after in S13b with a 60 s limit; S15 strict |
| G14 | S13 and S10 are too big | **Changed**: split as asked, but S10a holds waves and change sets and S10b care and restore, because S10b then sees all pages and joins the old suites |
| G15 | S11 may edit `main-host-kind.test.ts` | Applied: protected; `main.tsx` awaits at its top level |

## M · Model, effort, cost and reuse

| Id | Finding | Result |
| --- | --- | --- |
| M1 | Fable reachable; failed Sonnet step stays on Sonnet | **Changed**: `models` is `sonnet, opus`; the edit after a failed gate goes by `takeover`, not `replan` (below). FABLE_OWED: S11 dropped; the row stays for S13a, whose server entry decides which customer answers and issues sign-in cookies |
| M2 | S12 rated too low | Applied: the Markdown export moved to S01; S12 stays Sonnet in one package |
| M3 | S08 rated too high | Applied: sentences of report and refusals in the brief; Sonnet, medium, Opus review |
| M4 | Page parts and scan helper built twice | Applied, and since commit 442d25f13 simply used: nobody here writes them (below) |
| M5 | Time-zone arithmetic built again | Applied: `@erp/scheduling`; package.json and lock in S08's "Owns" |
| M6 | First load of the console not proven | Applied: subpath exports, `sideEffects: false`, `FleetFigures` lazy, marks in all parts, size printed |
| M7 | Pages not cut for TUI22 | Applied: container and view, QU19.20, check `views`; restore's block name is `console.tenantRestore` |
| M8 | First browser run too late | Applied: S02b writes helpers and the alerts part |
| M9 | S15 repeats the longest suites | Applied: `review: null`; S16's reviewer holds its tables against the records |
| M10 | Verifies and browser runs beyond the rules | Applied: second verify only after changed code; `--repeat-each=3` once; S14 runs no verify when no code changed |
| M11 | S05 too large | Applied: S05a, S05b; S07 depends on S05a, S06 on S05b |
| M12 | Fake staff API copied | **Changed**: `care-support.tsx` is written in S02a, before the first page, on top of TUI08's `staff-page.tsx` |
| M13 | Existing parts not named | Applied in the reading lists. The second `Chart` in `usage.tsx` (TUI08's file) is recorded for TUI22 |
| M14 | Reading lists waste turns | Applied: line numbers, closing block in every report |
| M15 | Customers download the staff texts | **Changed**: no change of the client's build in this track (decision of the caller). S15 reports the gzip growth beside K6, S16 names it for the chain session. The workspace app reuses the client's `locales()` plugin |

## A Sonnet step that failed its gate once goes to Opus at high

`ab.mjs` has no field for this: attempt 2 is Sonnet at high, and only attempt 3 is Opus. `replan` refuses while a step is in progress ("Finish it with next and gate before changing the plan"), and after a failed gate the next attempt is already issued. Tried in a scratch repository; this works:

1. Do not start the Sonnet agent that `gate` printed.
2. In `autobuild/plan.json`, at that step: `"model": "opus", "effort": "high"`. Nothing else.
3. `node autobuild/ab.mjs takeover` (with `--lean` if the run is lean). It commits the edit and the partial work and takes the issued action back.
4. `node autobuild/ab.mjs next`: attempt 2 is issued on Opus at high.

For the steps S02a, S03, S04, S05a, S05b, S07, S08, S12. S15 repairs nothing: a failure there is `BLOCKED` or belongs to another step.

## The checks script

`autobuild/steps/tui19-checks.mjs` was run with made-up inputs in a scratch folder: 67 cases, accepting and refusing, all as expected, in about 3 s. `shell`, `lazy` and `catalog` were also run on this tree.

## Browser time: 74 s

Planned at 90 s first, then cut to 60 s (board order 112), now 74 s by the keeper of CI (board order 132):
- `workspace.spec.ts` 22 s, the staff journey 52 s: all eight staff screens are walked again, the read-only ones too, with `waves-new` scanned. Planned together 73.2 s, 51.8 s of it the staff journey; with the slowest reading measured it would be 4.2 s over, and SPEC section 8 says in which order room is found.
- 13 states are scanned in the suites, at least twice each. All four combinations in the suites (`fourTimes`) come in a fixed order as far as the measured seconds allow; by the planned figures none fits before the scan gets faster. The full run of the gates reads all four of every state.
- Each spec file passes alone on a fresh database, because GitHub runs the suite in three parts (order 132): one file for the staff journey, one for the workspace; the gates of S02b, S10a, S10b, S14 and S15 run them alone.
- S02b, S10a and S10b report their seconds; S14 measures the whole and writes the line into `docs/DECISIONS.md`.

## Changes after the first build step had started

| What | Where |
| --- | --- |
| The restore tab with the feature off: the last answer stays while the page is open; after a reload the last entry of each run from the customer's audit log; never an empty list | QU19.7, S08, S09, Decision 22 |
| What cannot be read then (moment, preview or real, reason of a failure, report, undo point, end of a real run) | SPEC section 9, for the chain session |
| Every `fc.assert` is awaited or returned (board order 118) | reviewer's part of every brief but TUI19S01, which was being built |
| TUI08's page parts, their test helpers and the scan helper exist (commit 442d25f13, merged before S02a): no step writes or copies them; real exports and props in SPEC section 4; changed only by adding, with proof, named for the chain session | SPEC sections 4 and 7, S02a, S02b, one line in every brief of a staff page |
| S02a is now `ConfirmCare`, the faked staff API on top of `staff-page.tsx`, and the review of the merged files. **It is not merged into S02b**: S02b has ten "Done when" items and its first browser run already, and the review of the page parts must come before the first page stands on them | S02a |
| Found while reading that commit: `scanOpen` waits for an open dialog, so S02b adds `scanTwice`; the phone readings measure 44 px in the whole of `main`, so tabs and filters that stood before must be raised too | S02b, S03, S04, S05a, S14 |
| The whole `pnpm test:e2e` is not run locally (order 139; 2,358 s of 2,400 s on main 84d043c3e): S15 runs our own files alone and the existing specs our changes can reach; the rest is GitHub's `e2e` on the pull request. The row says "not run whole locally", never "met". `autobuild/steps/tui19-e2e.mjs` and its second whole run are gone; nothing else used them, and `tui19-checks.mjs` is unchanged | SPEC sections 8 and 10, S15, S16 |
