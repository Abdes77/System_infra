# Review of TUP1S10

Two sentences of docs/ARCHITECTURE.md corrected and one made exact. No code and no test was changed, so GitHub's run of 1fd3ffd2e3 still counts.

## Problems found

All in docs/ARCHITECTURE.md, "Order and hiding over the role (track TUP1)", all low, all repaired.

1. What a change leaves behind was told too narrowly: only a reset was said to write its audit row, event and feed row where there was nothing. A `change` that alters nothing writes them too (`ownChange` in packages/server/src/personal/layout-change.ts always goes through `commitChange`; only the row of `personal_layouts` is left alone). Said now.
2. "nor does the time of the call tell it" was more than finding TUP1-F6 measured: one reading does not tell, and an admin gets only one. The sentence says that now.
3. `not_here` named one case, a field of another section. `moved` in packages/config/src/personal/ops.ts also refuses a thing behind itself and behind an own column without a place. The sentence covers them now.

## Judged as asked

- Every other sentence of the new section, the corrected ones in the TUP5 section and "The menu", the row in the table of tenant tables, the HOWTO section and the two rows of autobuild/UI_DEFERRED.md were held against the code and are true. The section says who does not get the layer. That the CSV export does not know it is right although a list draws the laid columns: `records.exportCsv` takes no columns.
- Each case named under `Requirements:` exists under that name, and all those files ran green here.
- The board orders 159, 1031 and 1214 say what the DECISIONS line says. Order 1186 is rightly not named.
- The merge of main: every line either side had added to FINDINGS, DECISIONS, ARCHITECTURE, HOWTO and UI_DEFERRED is in HEAD, none doubled, no conflict mark left. No sentence of this track became untrue by it: the new portal hands no layer to `AppRuntime` and no `own` to `landingPageOf`, and packages/db/src/copy still does not exist, as the HOWTO says of `MOVE_POLICIES`.
- `unchanged 5` still proves what it says. Its expectation is as it was; only the waiting is new. Waiting for the first right moment could hide a layer that is laid later, but the layer's code is loaded in `beforeAll` and the layer is there from the first drawing. It went red under both faults planted in the answer screen.
- The section has 85 lines against "about 80"; nothing in it is superfluous.
- The check `docs` looks for words only: the false limit and the false issue passed it and were found by reading, as the brief expects.

Ran: `tup1-checks.mjs docs`, `owed`, `surface TUP1S10`, `surface track`, `reviewed --control` with the ten ids: exit 0. `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`: ok. `verify.mjs --only typecheck` ok in 46.7 s, `lint` ok in 16.6 s, `check` ok in 102.1 s, the last on the final text. `pnpm test` with contract.test.ts, rules.test.ts and ten files of the track: 277 passed; with the other files of `Requirements:`, matrix.test.ts, the archive's personal-layer.test.ts and the restore's record-version.test.ts: 68 passed; contract.test.ts, rules.test.ts, personal.test.tsx, layout-part.test.ts and personal-users-table.test.ts again at the end: 122 passed. Not run, by the brief: `pnpm verify`, `whole`, `measured`, `readings`, and no browser suite.
Planted: each taken back. In the text: 250 targets for 200 (limits.ts says 200), `trimLayout` for `reconcileLayout` (no such name in the code; `docs` red too), `wrong_place` for `not_here` (not in the type `Issue`); `gone_since` taken out of the section (`docs` red). In the code: the answer screen drawn by `personalRoot` (`unchanged 5` red: screen, s3, s1); the answer screen with its children turned round (`unchanged 5` red); `layoutTargets` 250 (`limits 1`, `limits 2`, `limits 4` red); `markPersonal` without `gone_since = null` (`back 1`, `back 2`, `personal_users two parts` red).
Callers: the step added or changed no exported function. Followed for the sentences, with `grep -rn`: `personalRoot` (PageView, DrawerHost, ModalHost), `rootOf` (AppRuntime, prefetch.ts, page-data.ts), `loadPersonalCode` (page-data.ts, device.ts), `withPersonalLayout` (nobody in the product), `menuOf` (RuntimeShell), `landingPageOf` (page-data.ts, device.ts, warm.ts, the portal's page-client.ts; none passes `own`), `openablePages` (each caller gives the configuration, none the layer), `exportCsv` (CsvTools).
Read: whole: the diff of the step; in packages/config/src/personal/ lists, apply, ops, stay, places, layout, limits; in packages/server/src/personal/ layouts, layout-change, load, keep, caller, makers, parts/layout; procedures/personal/layout.ts and admin.ts; packages/db/src/personal.ts; migration 4710; usePersonal.ts, laying.ts, menu.ts, landing.ts, AnswerScreen.tsx; autobuild/SPEC.md. In part: restore/versions.ts, lifecycle/export.ts, page-data.ts, AppRuntime.tsx, CsvTools.tsx, the sections on the personal layer in ARCHITECTURE, HOWTO and THREAT_MODEL.

No file of the `protect` list and no frozen contract file was changed. Nothing was copied.

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `packages/runtime/test/personal/personal.test.tsx`
