STATUS: DONE

# TBLK1S08 · Everything together, and a trial that is refused

The pieces of the track work together. A new hand-coded screen is refused unless its line gives a reason to stay or uses the exception of TBLK12. One seam was repaired: the sentence of `blocks-first` for a new screen advised a line that the comparison with main then refuses. The full `pnpm verify` was not run, as the brief says.

Trial: five cases, each a commit of its own in a scratch clone (origin/main at the clone's first commit, this step's changes in it); command each time `node tools/checks/blocks-first.mjs`. Run twice, before and after the repair of the sentence; the output below is of the second run. The clone is deleted.

- Without a case: exit 0, `blocks-first ok: to convert: route 69 (47 today, 22 expected), block 3 (3 today, 0 expected), panel 0 (0 today, 0 expected), table 17 (13 today, 4 expected); 16 stay today, 4 more are expected to`
- (a) new `apps/client/src/screens/settings.trial.tsx` and a new `createRoute` `/trial` in the staff app, no lines: exit 1, one sentence for each:
  `apps/client/src/screens/settings.trial.tsx:1: route client /settings/trial draws <h1>, a text by code. Make it a standard page or a page of the configuration, from blocks (docs/REQUIREMENTS.md section 4.2), or give it a line in tools/checks/blocks-first-allow.json: its reason and "stays": true, or (until TBLK12 is finished) "track": "TBLK12" with "added": "<your track id>"`
  and the same for `apps/admin/src/router.tsx:214: route admin /trial`.
- (b) with lines naming `TBLK9` and the ceiling raised by 2: exit 1:
  `tools/checks/blocks-first-allow.json: "route admin /trial" is a new line to convert, which main does not have: the screens to convert only fall. Make it from blocks, or give it "stays": true with its reason, or (until TBLK12 is finished) "track": "TBLK12" with "added": "<your track id>"`
  (the same for `route client /settings/trial`), and `the ceiling of route is 71, above the 69 of main: the screens to convert only fall`.
- (c) `"track": "TBLK12", "added": "TRIAL"`, ceiling 71: exit 0, `to convert: route 71 (49 today, 22 expected)`.
- (d) `"stays": true` with a reason, ceiling 69: exit 0, `18 stay today` instead of 16.
- (e) `settings.usage.tsx` removed, its line kept: exit 1, `tools/checks/blocks-first-allow.json: "route client /settings/usage" has a line, but no such screen drawn by code exists: remove the line`.
- Three more of my own, all exit 1: `TBLK12` without `added`; one screen converted and a line of `TBLK9` put in its place with the ceiling unchanged; case (c) once `autobuild/archive/TBLK12` exists (the sentence then offers only blocks or `stays`).

Seam: tried in the same clone; nothing of it is in this checkout.

- A made-up view `trial.people` and operation `trial.remove` (over `members.remove`) in `packages/module-registry/src/modules/`. A view is always served by `views.<module>.<name>`, and no such procedure exists before TBLK2, so the view cannot stand on one as it is: the check said `trial.people: there is no procedure "views.trial.people"` and named the stale file. I then put the existing `members.list` under that path in the clone's contract.
- `pnpm modules:catalogue`: `wrote packages/module-registry/src/catalogue.json (2 names)`; feature, scope, grant and effect were those of the two procedures. The check: `module-catalogue ok: 2 names for client, 0 names for staff, as declared`.
- `call`, through a copy of the client's module-call test that read the real catalogue file: `api` and `previewApi` sent `/api/rpc/views/trial/people` and `/api/rpc/members/remove`; `trial.remove`, `trial.people`, `members.list` and `members.setRoles` were refused with `NOT_FOUND` and no request. Run with the tests of the registry, the catalogue, the hooks and the cost: 203 passed.
- The staff list with an operation over `plans.setFeature`: refused, `the meta of the staff procedure "plans.setFeature" names no effect, which a part needs` (see "Plan changes needed").
- A name taken away that the clone's main had: `trial.remove: main has this name and it is gone here; a name is permanent, so keep the part and mark it retired: true`.
- Types for the next tracks: a sketch of `viewProcedure` (TBLK2), one that makes `ModulesAccess` from the catalogue and `call` with `view`, `operation` and `run` (TBLK2, TBLK3), and `PART_NAME_PATTERN` imported in `packages/config` (TBLK3). `tsc` passed in the registry, the contract, the runtime, config and both apps, with the filled catalogue. I sketched nothing for TBLK4; its types were only read.
- Not shown: that last sketch and the staff `call` have no passing run to quote. Their tests ran in one command in which one other test failed (the list of entries in the registry's package.json, which my sketch had changed in the clone). I did not repeat it without the sketch.

Shell: 341.77 kB (`pnpm bundle:report`, `pass: true`), limit 350. The main it is merged with (44b7b2e62c), built the same way in a scratch clone: 341.15 kB. The track adds 0.62 kB, within the 2 kB of KB4.

## Done when

- `Trial:` and `Seam:` are above.
- `node tools/checks/frozen.mjs --reviewed`: exit 0, `frozen ok: 54 frozen files match the manifest and are reviewed`.
- `pnpm test packages/ui packages/module-registry packages/blocks packages/runtime apps/client apps/admin tools/modules tools/autobuild tools/checks` with `VITEST_MAX_WORKERS=2`, on the final code: `Test Files 470 passed (470)`, `Tests 10643 passed (10643)`, 674 s.
- docs/ARCHITECTURE.md has `## Blocks first: the check and the names (track TBLK1)`, written from the code. It also says what is still missing and which track brings it.
- `Plan changes needed:`, `For the chain session:` and `Shell:` are in this report.
- The gate's commands: `tblk1.sh verified TBLK1S08` exit 0; `node tools/db/ensure.mjs` exit 0; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0 (`selftest ok: 318 fixtures of 51 checks`); `pnpm bundle:report` exit 0. I ran the commands of `lanes` directly, one after another, not through `tblk1.sh lanes`.

## What was changed

- `tools/checks/blocks-first.mjs`: the sentence for a screen without a line offers only a line that would pass: any track while main has no such file, then `TBLK12` with `added`, then only `stays`. What is refused did not change. New case in `tools/checks/test/blocks-first.test.ts` (62 passed).
- `docs/ARCHITECTURE.md` (the section) and two lines at the end of `docs/DECISIONS.md`.

## The combined diff, read as one

- **Two helpers for one thing.** `moduleCall` is written in both apps, as Q60.9 asks; the rule what may be sent is one function, `catalogueProcedures`. `issuesOf` also exists in the client's signup and meeting settings: those read more codes than `VALIDATION`, so they are not copies. `apps/admin` still has its own helpers and page parts; TBLK11 folds in the page parts.
- **Names.** I found none that differ between the files.
- **The first list.** The check passes on `apps/*/src`: each of the 47 routes to convert and 13 tables of today has its line, and no line is dead. The addresses of the lines that are only expected were not compared again with the branches of their tracks.

Plan changes needed:

- TBLK1S09: the brief measures KB4 against 348.30 kB. The main merged now gives 341.15 kB; compare with that, or with the main merged by then.
- TBLK1S09: its command for `Deleted files:` prints only `apps/client/src/views/settings/parts/problem.ts`, because git shows `controls.ts` and `return-focus.ts` as renamed. With `--no-renames` it prints the three files the brief expects.
- TBLK1S10: none.
- For the plans of later tracks: `AdminMeta` (`packages/api-contract-admin/src/meta.ts`) has no `effect`, and none of the 183 staff procedures names one. TBLK2S06 has to add it for staff views, TBLK11 for each procedure a staff operation runs.
- TBLK3S01: `packages/config` may not import the registry today (`not-allowed:config->module-registry`); it needs a line in `.dependency-cruiser.cjs` for `/names` only, and the dependency. TBLK2 has to add the dependency to `packages/api-contract` and `packages/runtime`, whose imports the rules already allow.

For the chain session:

- **Lines main needs at the closing merge:** none today. `git ls-remote` gave main as 44b7b2e62c at 17:09 UTC on 30 December, which this branch holds. For each screen main brings until then: where a line with `expected` stands, take `expected` away and correct the reason; else add a line by design section 11 (R-B: `TBLK12`, staff pages in main when TBLK11 starts: `TBLK11`) and set the ceiling to the number the check names. Main has no such file before this merge, so any track may be named and the ceiling may rise this once.
- **Every other track adds its line when it merges main** after this one: from blocks, `stays` with a reason, or `"track": "TBLK12"` with `"added"` and the ceiling one higher.
- **Expected by name in the first list:** the tables `invoicing_settings` (T15I), `ledger_settings` (T18L), `ads_settings` (TADS) and `ads_result_settings` (TADC); the blocks `email.document`, `print.button` and `print.document` (TUI10). Built under these names they need nothing more; under another name the line has to change, and for a table that counts as a new line.
- **Run the check again after main is merged** (`node tools/checks/blocks-first.mjs` and `node tools/checks/module-catalogue.mjs`): both compare with the main a branch holds, so a green run before the merge says nothing about the newer main.

## Deviations:

- The made-up view needed the existing `members.list` under a `views.` path in the clone (see `Seam:`).
- Existing code (rule 14): no search; the step is glue of this platform.
- NOT FROM BLOCKS: none; the step has no screen.

## Skipped:

None.
