# TUI19 (part 59, looking after customers as staff): hand-over

Written at 24 December 2026, 20:15 UTC, renewed at every closed step. Branch `claude/final-build-tui19`, started from main 84d043c3. Read this, then `autobuild/SPEC.md`, `autobuild/plan.json`, `autobuild/ORCHESTRATOR.md`.

## Where it stands

- `node autobuild/ab.mjs status` and `autobuild/state.json` are the truth. Done, reviewed and pushed: S01, S02a, S02b, S03, S04, S05a, S05b, S06, S07, S10a, S08. Main 4b92b1610 is merged (the merge commit names 42dad6d6b by mistake) (after S05b). S09 is issued to a builder; its unfinished work is only in the container of this session.
- Steps run one after the other in the order of `plan.json`; the review of each is by an agent that did not see the work.

## How to go on

1. `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`.
2. `node autobuild/ab.mjs takeover`, then `node autobuild/ab.mjs start`; follow `autobuild/ORCHESTRATOR.md`. Start the agents with the type and model printed (general-purpose: the lean types of an old session may carry the old rule 16).
3. A plan or brief is changed only between two steps: edit, `validate`, commit, `takeover`, `watchdog <your check-in id>`, `next` (`replan` refuses once a step is issued). A sonnet step that failed its first gate: set it to opus/high in `plan.json`, then the same.
4. Main is merged again at closing, or between two steps when a step needs it: always with a real merge commit, then `erp_test` new, typecheck, lint, check and the tests of `apps/admin`.

## Rulings not yet built

- S10a: three billing alert kinds, S10b: "Close with a note" (`alerts.resolve`): full text in the two briefs. `alerts.resolve` comes with TUI08 (claude/final-build-tui08). Not in main at S10b: leave the button out, say so in the report and in `FINDINGS.md`, and add it as the LAST step before "ready". Never build against a copy of the contract. Beside the note stands a hint: no name, e-mail address or card number (it cannot be erased). An alert about a second subscription that staff cancelled by hand at Stripe can only be marked as seen: no button that promises more.
- Page of the catalogue of businesses (part 39), only when TLFC (claude/final-build-tlfc-d, pull request 197) is in main; steps still to be planned. Shapes as of 01c93f2da (its S23); read them again in main's `packages/api-contract-admin`:
  - `finder.catalogue.list`: each release has `content`. `.activate`: `{ release, content, reason }`, `content` of the row shown; CONFLICT `changed_since` and `files_changed`: load anew, let staff look, press again.
  - `finder.changes.list`, `.undo` (`not_undoable`; `changed_since` also when the release was imported again).
  - `finder.removals.list` (grant `advertising.read`). `.add` (grant `advertising.manage`): `{ placeId?, source?, recordId?, position?: { country, latitude, longitude }, reason }`, reason 3 to 500; gives `{ id, change, inUse }`. Only `inUse: true` may read "hidden now"; `false`: no such place at that position, nothing hidden; `null`: not looked up. The form asks for place id (UUID, small letters) AND position. Refusals: VALIDATION `invalid_position`; CONFLICT `cannot_join`, `already_removed`. A later add completes a half row and gives the id of the existing row.
  - New alert kind `finder_canary_missing` (the import's safety file is missing in the bucket): the alerts screen needs its text.
- TUP5's switch page has its own route folder; whoever lands second moves its entry to `views/care/nav.ts`, after "Alerts".
- Browser time: 74 s for the track (orders 132, 139): staff journey about 52, workspace about 22. No spec file needs rows of another. The whole `test:e2e` is not run locally: the proof is our own specs plus GitHub's `e2e`; the row says "not run whole locally", never "met".
- Two tests red by chance, `packages/db/test/isolation-probe.test.ts` and `packages/server/test/isolation/definer-temp-types.test.ts` (`feed.expire`, 55P03): the chain session allows three passes alone in place of a second full verify. The checks script refuses that form and was NOT changed: run the verify again.
- Every action after which a page shows success has a test with the real client and `fetch` faked (order 160). Every promise of a test is awaited (118, 143).

## Closing

- `TUI08`'s `page-parts.tsx` is final at e04546adf. At the merge keep both sides: theirs, and our props `children`, `confirmDisabled`, `destructive`, the maximum height of the dialog, `views/touch.ts`. Drop our own guards only where theirs cover them, with our tests green.
- After a merge of main, before any run: for each file that was in conflict read `git diff origin/main HEAD -- <file>` for lines removed from main's side; `packages/server/test/isolation/world.ts` with `whole.ts` is main's, only our fixtures added; floating promises are repaired, never silenced; `pnpm kpi:k1` only with `--gate`; known red of main: the line `kpi:k1:selftest` of `tools/checks/report.mjs` (order 207), if it is still there.
- S11 moves `apps/client/src/main.tsx` into `app.tsx`; TUI01 was told; whoever merges second carries the other's change over.
- Then steps 6 a to g of `autobuild/CHAIN.md`; pictures of every screen go with the report.

## Owed to others, told to the chain session

- TUI08: double send, lost focus, silent failed refresh in `page-parts.tsx` (repaired there since). TUI01: header controls of the console under 44 px on phones. FABLE_OWED: the row of S13a.
- The staff API drops an unknown member of a change set's operation without a word (the contract strips it before `createChangeSet` compares); our page refuses it itself.
- Nobody yet: while `tenant_restore` is off, no procedure tells how far an open restore is, why it failed or its undo point.

## Not verified, traps

- All browser seconds after S02b are estimates; two scan readings cost 2.1 to 2.7 s, not 1.7. A real restore does not run in the browser (no restore source there).
- `erp_test` grows: drop it, `pnpm db:setup`, `pnpm db:migrate` before each full verify; nothing runs beside a verify (36 to 48 minutes since main 4b92b1610). A verify across midnight UTC can be red in `sealed-path.test.ts`.
