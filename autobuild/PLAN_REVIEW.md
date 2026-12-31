# Plan review of TBLK4

31 December 2026. Three read-only critics (opus, high) that did not write the plan: A completeness and architecture, B step design, C model, effort and cost. 15 MUST, 25 SHOULD. Ruling of the track session behind each; the planning agent writes what it did in the last section.

## A. Completeness and architecture

- **A1 MUST (S02, S09). Apply.** The catalogue is used only to find bound modules, `page` and `elsewhere`. For any other valid module name the client asks `settings.module.get`; the server answers `NOT_FOUND`. Otherwise an older open client loses a new module of the server's list, and the cases at `apps/client/test/module-settings.test.tsx` lines 1038 (`other`) and 1226 (`constructor`) fail.
- **A2 MUST (S02, S03, S09, default 7). Apply.** No TUI08 case changes its assertion. An app event in `apps/client/src/api.ts` on `NOT_FOUND` of `settings.module.*` (as `personal-refused` does), and a hook in the route file that goes to the list with `moduleGone`; a hook draws nothing. Default 7 goes.
- **A3 MUST (S02). Apply.** The event also fires on `NOT_FOUND`, `FORBIDDEN` and `TENANT_READ_ONLY`; the app's and the runtime's `me` are both read again. The cases at lines 1075 and 1174 are named in "Done when".
- **A4 MUST (S06). Apply.** Blocks get the union of the company's pages and the file's pages (else `useRecordOpener` loses every record link). Per host: our own `DrawerHost` only when `drawer` names a page of the file, our own `ModalHost` only when `modal` does. Tests: a record link in a shipped page; the mixed address, `ours` checked on each, nothing drawn twice.
- **A5 MUST (S09, S02). Apply.** Every entry with a `page`, bound or not, leads to that page. For the block on a company's page a successful `device.settingsSet` is handled in the interceptor S02 touches, with `stopDeviceCopy` or `resumeDeviceCopy`; not left to TBLK8 (the privacy promise of Q13.15).
- **A6 SHOULD (S07). Apply.** Follow action targets until nothing new is found; case: a dialog opened from a drawer of a company's version.
- **A7 SHOULD (S07). Apply.** A shipped drawer is `ours` only when an action of a shipped page opened it in this visit; from a cold address or a link it is not (parameters come from the address). Case added.
- **A8 SHOULD (S06). Apply.** `PageViewProps` also gets `params?`; parameters of the route win over the query; test `/settings/modules/shell?module=assistant`.
- **A9 SHOULD (S02). Apply.** `settingsHref` of an entry with `page` answers from `me.shell.settings`: an entry with that address that is not locked.
- **A10 SHOULD (S10). Apply.** Rollback passes: `blocks.general` is an entitlement and the block is not drawn while the key is off. "Held before" compares node id and type. One test each.
- **A11 SHOULD (S04). Apply.** The 500 documents are those the procedure can really answer; extra members are tested apart, as coming back unchanged from `input`, without the contract's parse (its objects are strict).
- **A12 SHOULD (S06, S09, S13). Apply.** KB4's request target: one request for the page file, no more API requests than before, the shared chunks listed and loaded once a session; a second standard page asks only for its own file.
- **A13 SHOULD (S03, S09). Apply.** The block reuses `shell:moduleSettings.*`; only new texts go into the namespace `modules`; S09 removes keys that nothing reads (`list.tsx`, `navigation.tsx` and the admin's `setting-presets` page still read some).
- **A14 SHOULD (S04, KB3). Apply.** Cases in `packages/server/test/isolation/part-60-*.test.ts` and `packages/permissions/test/matrix/part-60-*.test.ts`: read and write by name as another tenant, without the grant, without the feature, as a portal user, in a read-only support session. TBLK2 may use the same names: take one of our own.
- **A15 SHOULD (S01, plan). Apply.** Say that the help text of `navigation.members.user` changes an answer of `settings.module.get`, with the tests to update. `protect` also gets the contract folders of `packages/db`, `packages/records` and `packages/server-admin`.

## B. Step design

- **B1 MUST. Apply.** `ab.mjs` marks a step done after three failed review gates without a check. For a whole-run step the review gate is given only after `tblk4.sh whole <step>` exits 0; red is repaired and run again without spending a gate. A dropped review never leads to `next` before its commit is reverted or a whole run is green. The first check of the step after a whole-run step, and of S13, asks for the recorded green run.
- **B2 MUST (tblk4.sh). Apply.** A whole run stores both prints; `whole` and `gate` compare the one with docs/, only `share` the one without.
- **B3 MUST. Apply.** `touched`: `^packages/(server|server-admin|settings-registry|module-registry|api-contract|api-contract-admin)/`, tests included.
- **B4 MUST. Apply, the owner's order 1263 has no exception.** Every gate covers all tests of the touched packages and of those that use them. Where a step has a whole run, that green run comes before its gate and holds it. Every other step gets the full list. The readers of `en.json` in server tests are added to S06 to S08.
- **B5 MUST (S04, K1). Apply.** A test draws `device`, `email` and `schedule` through the block, saves unchanged and compares; S04 depends on S03.
- **B6 MUST (KB4). Apply.** The shell is compared with main's own figure, stored outside the builder's reach and renewed at each merge; above that plus 2.0 kB fails in every step with a bundle check, 350 stays the outer limit.
- **B7 SHOULD (tblk4.sh). Apply.** GitHub tests the merge with main: `publish` requires origin/main to be in HEAD, and a run counts only then.
- **B8 SHOULD. Apply.** origin/main's commit is part of the reuse key, because `blocks-first` and `module-catalogue` compare with it.
- **B9 SHOULD (S10). Apply.** The server rule on who may store the block is a step of its own before S08.
- **B10 SHOULD (S02, S06). Apply.** S06 is split into the drawing and the rules over all files; the app event of S02 is a step of its own or goes to S09, whichever keeps each step green.
- **B11 SHOULD. Apply.** "Do not change" paths go into `protect`; S09 checks that every case name of `module-settings.test.tsx` at its base still exists.
- **B12 SHOULD. Apply.** Each named test file is run by its own command, so a missing file fails.
- **B13 SHOULD (S09). Apply.** Check `source.tsx` is gone, compare the `route` figure with the base, use S08's path list plus `tools/checks`.
- **B14 SHOULD. Apply.** `await` runs in the background with timeout 7200000; the track session opens the draft pull request before the first whole run.

## C. Model, effort and cost

- **C1 MUST. Apply.** The Fable step comes after S11 and S12, before S13, and records `Reviewed: <commit>`. S13 and the closing compare a fixed list of access paths with that commit; any difference, the merge of main included, is read on Fable before the merge.
- **C2 MUST. Apply.** The Fable step changes no product code. Findings are repaired by an opus/high step with an opus/high review; a fresh Fable agent then reads only that repair.
- **C3 MUST. Apply.** One explicit path list without tests, with `catalogue.json` and `module_settings.json`, and also `runtime/src/render/{PageView,context}`, `apps/client/src/pages/index.ts`, `blocks/src/blocks/settings/**`, `blocks/src/modules.ts`, `server/src/{shell,personal}/settings.ts`, `views/settings/module-settings/**`, `builder/src/forms/settings-pickers.tsx`, and every file the other findings add (the event in `api.ts`, the server rule). Tests are opened for the rule being judged.
- **C4 MUST (tblk4.sh). Apply.** The lane check before `publish` and the 20 minutes' wait for a machine come over from `tblk1.sh`.
- **C5 SHOULD (S01). Apply.** S01 becomes a whole-run step; the long local gate is only for a busy lane.
- **C6 SHOULD (tblk4.sh). Apply.** The second call with the same key runs what failed; what passed on this very code stays passed.
- **C7 SHOULD (tblk4.sh). Apply.** The static lane beside the browser packages with two workers, then the server packages alone with the repository's default; back to two if cases reach their limit. No limit is raised.
- **C8 SHOULD. Apply** as B4 and C5: the whole run holds the gate; `publish` accepts a step without a review.
- **C9 SHOULD. Apply** with B3; `packages/blocks` joins S09's gate.
- **C10 SHOULD. Apply.** `max_attempts` 2, so no build or third review try drifts to Fable; S04 that failed once goes on as opus/high; a fail of the Fable step is reported as BLOCKED; above 70 % the model is changed in the plan and `replan` run before the step is issued.
- **C11 SHOULD. In part.** The builder of S12 does not run the accessibility suite by hand as well as through the gate. The gates and S13 keep it: no check is dropped to save time.

## What was changed


Written by the planning agent. "Script" is `autobuild/steps/tblk4.sh`; its trials are at the end.

**A**

- A1: S02 "Reading" (the catalogue answers three questions, the server every other name) with cases for `constructor` and a module only the server knows; S09 "Done when".
- A2: S02b raises `settings-refused`; S09 has the hook `useLeaveWhenGone` in the route file; default 7 is gone from S01; S03 keeps TUI08's words. The stub of `module-settings.test.tsx` answers the member's help once the server does (A15); no assertion changes, and the gate counts the case names.
- A3: the runtime's own `me` in S02, the app's in S02b; the cases of lines 1075 and 1174 stand in S02 and S09. `api.ts` cannot reach the runtime's client, so each side reads its own.
- A4: S06 "Drawers and dialogs", `hosts.test.tsx` with the four mixtures, a record link in `page.test.tsx`.
- A5: S09 leads every entry with a `page` to it; S02b raises `device-mode`, and `device.ts` listens, because `device.ts` imports `api.ts` and not the other way.
- A6: S07 follows targets to the end; case of a dialog behind a drawer.
- A7: S07 "Drawn how" and its case (button, cold address, link, one parameter changed).
- A8: S06, `params?` of `PageViewProps`; the test is in `page.test.tsx`.
- A9: S02 `settingsHref`; the same rule for `/settings/modules/<module>`.
- A10: S07b, "Held" and "A rollback passes", one test each.
- A11: S04 "Done when", first and second item.
- A12: S06, S09 (`Requests:`), S13 and KB4 in the plan.
- A13: S03 "Owns", S09 "The list" with `Texts:`.
- A14: S04, `part-60-bound-settings.test.ts` in both suites; TBLK2's names there differ.
- A15: S01 names the changed answer and how to find its tests; `protect` of every step has the contract folders of blocks, config, server, permissions, db, records and server-admin.

**B**

- B1: plan note "The gate of a review in a starred step …"; `green <step>` is the first check of S02, S06, S07, S08, S11 (S12b too), `whole … share` that of S13.
- B2: script, `fpd` and `fp`; only `share` and the runs of the acceptance use the print without docs/ (that step writes docs/).
- B3: S11's command.
- B4: every step without a whole run has the full list, S06, S07, S08, S09 and S11 with the tests that read the text catalogs (found by `git grep`, 55 files). In a step with a whole run the gate after the build has its own test files and the static checks; the gate that ends the step has the whole run.
- B5: S04 depends on S03; `packages/runtime/test/modules/bound-modules.test.tsx`: 500 documents per module through the block's drafts, 20 of them drawn whole.
- B6: script `shell` and `main-shell`; the figure is `autobuild/steps/tblk4-main-shell` (342.59 at 2efc83bb8f), protected, refused when it is not of the main the branch holds.
- B7: script `publish` (6: merge main first) and `hub`. A run counts when its commit held the main of the moment it began, read from main's history and not from a note of our own.
- B8: script, key of `static`. Tests do not compare with main, so they stay held when only main moved.
- B9: new step S07b, before S08.
- B10: S06b (rules over all files) and S02b (events), steps of their own.
- B11: `protect` per step; script `cases` in S09.
- B12: every named test file has its own check.
- B13: S09's checks.
- B14: plan notes "The gate of a review …" and "GitHub".

**C**

- C1: S12b after S12; `Reviewed:`; script `judged` in S13 and at the closing.
- C2: S12b changes nothing; S12c (Opus, Opus) and S12d (Fable, the repair alone) are written and come in only on `Verdict: fail`.
- C3: `ACCESS` in the script, printed by `access`; added to the ruling's list: `device.ts`, `gate.ts`, `screens.tsx`, `page-data.ts`, `bound.ts`, `define.ts`, `procedures/settings.ts`, `RuntimeDataProvider.tsx`.
- C4: script `lane`, and 5 after 20 minutes without a machine.
- C5: S01 is starred.
- C6: script `gate`: static, browser tests and server tests are remembered each for itself.
- C7: script `gate` and `tests`; two workers for good after a case that met its limit.
- C8: with B4 and C5; `publish` reads the plan for whether a step has a review.
- C9: S09 has S08's list and `tools/checks`.
- C10: in part. `max_attempts` is 2. **It does not hold a third review back from Fable:** `reviewer()` in `ab.mjs` gives try 3 the strongest of `plan.models`, and `failReview()` counts three tries, neither looks at `max_attempts`. So `fable` is in no model list until S12 is closed, and S12b joins by `autobuild/steps/tblk4-late.mjs read` and `replan` (S12 is an `integrate` step, where `ab.mjs` waits anyway); without it S13 stops at `judged`. **S04 cannot change its model after one failure** (`replan` refuses a step in progress), so it is on Opus from the start; it now crosses four packages, which section 13 gives to Opus. A failed Fable step reports BLOCKED, and `read opus` is the way above 70 %.
- C11: S12's brief leaves the accessibility suite to the gate; gates and S13 keep it.

**Trials of the script**, 31 December, in a small scratch repository with stand-ins for `pnpm` and `gh`: a red part and the second call (only the red part ran again), docs changed, main moved (static alone ran again), a case at its time limit (two workers next), a run cancelled, unfinished, red, green, queued 25 and 5 minutes, on a commit without main; `publish` without a report, a pull request, a free lane, main in HEAD, after a red; `await` over a run that turns green; a local run red, green, cut off, two at once; `judged`, `cases`, `shell`. All answered as written. `main-shell`, `shell` and `cases` also ran on this repository; `hub` read TBLK1's real runs on 31 December before this change. The gates themselves were not run.
