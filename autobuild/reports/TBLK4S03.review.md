Six problems found and repaired, none of them severe. No frozen contract file and no path under "Do not change" was touched.

## Found and changed

1. **Medium: after a conflict the focus could be lost.** Over the real runtime the newest values are drawn a moment after the outcome of the write. *Save* was then still there when the block looked, and went with the next drawing, which left the focus on the page's body. Only the reset was guarded against this. The stand-in of the block's tests gives picture and outcome together, so it could not show it. Now a pressed button is watched until it goes or the person is elsewhere (`packages/blocks/src/blocks/settings/writing.ts`). Seen failing first in the new `packages/runtime/test/modules/settings-block.test.tsx`, which draws the block over the real `RuntimeDataProvider` for both sorts of module; two more cases in settings.test.tsx.
2. **Medium: a setting's help was not tied to its field**, which the brief asks for ("label, help and error tied to the field"). A screen reader did not read it with the field. `SettingField` of `@erp/ui` has a new optional `describedBy`; the block gives it the id of the help. Tested for every kind of setting, in the bound form and in `packages/ui/test/setting-field.test.tsx`. TUI08's page has the same gap and stays frozen until TBLK4S09.
3. **Medium: a bound form could offer a choice with nothing to choose.** When a colleague had stored the same value and changed another setting too, the form said "Not saved", showed no difference and had *Use mine* disabled. It now says "Saved.", because what was typed is in force. Beside a second value that did differ, the conflict did not end when that one was set to the newest; it does now (`WholeForm.tsx`). The stand-in compared only what was typed, where the runtime compares the whole form; it now does the same.
4. **Medium: a link of the block emptied the builder's preview.** The new `useAddressOpener` handed `/settings/…` to the preview, which draws pages alone, and there was no way back. Such a link now does nothing there (`packages/builder/src/preview/Preview.tsx`, with a test).
5. **Medium: the name of a `params` row lost the focus at every letter.** The row was keyed by its own name. This is older code of the action editor (the parameters of a page had it too), which this step put in front of `params`. Rows are now keyed by place (`packages/builder/src/forms/ActionEditor.tsx`).
6. **Low: adding, naming, binding and removing a row of `params` had no test**, as the builder's report says. There is one now in settings-form.test.tsx.

Two lines were added to docs/DECISIONS.md.

## Checked without a finding

- Case by case against form.tsx and source.tsx: versions, "Use mine" and "Use theirs", reset, lost answers, refusals, unreadable text. No module's name is in the block. A bound form keeps what was typed when it is read again.
- By eye, in Chromium at 360 px wide, with made-up answers, a throw-away page and the built stylesheet: both forms in a conflict, reached and saved by the keyboard alone. No sideways scrolling, no control under 44 px, the focus on the setting. This was not the app itself, and no other state was looked at.
- The links come from the catalogue only, `useModuleSettings` is the only source of data, rights stay with the server.
- The deviation for a read-only workspace (no standing sentence) is right: TUI08's case requires it.

## What ran, on the final code

- `packages/blocks`, `packages/builder`, `packages/ui`, `packages/i18n`, `packages/runtime/test/modules` and `test/render`, `apps/admin/test`, `tools/ai`, the page's module-settings.test.tsx: 8105 passed.
- `apps/client` with `apps/workspace`: 3607 passed. `packages/runtime` with `packages/config`: 4954 passed. These are the two runs the builder could not finish.
- `tblk4.sh static` green; `tblk4.sh shell` 343.47 kB (1.21 over main); `blocks-first ok`; `pnpm ai:catalogue` and `pnpm i18n:test-language` change nothing.
- Not run: the browser suites (`test:e2e`, `test:a11y`) and the whole run, which follows this review.

## Join with main (b5cbac3672), independent review

Judged: the joins 8669bb4136 (main a41261b5da: TBLK2, TUI02) and 64c581ed58 (bundle 5, no conflict and no hand-made change), by a reviewer who wrote neither. Lock file, generated catalogues and `autobuild/` left out. **No fault in the joined code; no product code was changed.** One test proved less than its name said and is repaired; three gaps are closed with tests.

### Findings

1. **Low, repaired: "so do settings without the right" proved nothing about the right** (`views.test.tsx`). Its client had no `settings` at all, which alone answers `unavailable`: with the question for the right taken out of `module-settings/access.ts` the case still passed. Its client now has them, nothing may be asked without the right, and with the right the module is read once. With the question taken out it now fails.
2. **Low, closed: `holds` had no test of its own.** New `packages/runtime/test/modules/rights.test.ts`: lists, empty list, a grant that is off or no boolean, names every object has, `__proto__`, inherited grants, no feature, no grants.
3. **Low, closed: main's rest between the two factors of a sign-in meets our rule for a lost answer** and no test did. It is right as it is: the read that compares waits for the end of the rest, goes out once and says "saved". New case in `settings.test.tsx`.
4. **Low, closed: no test had a view and settings on one page over the one `modules`.** New case: each is read once, `modules` is new at most once for each of the two parts, then stays the same over a new `me` and a save.
5. **Medium, open, for the track session (`autobuild/` was not mine to change):** the list `ACCESS` of `autobuild/steps/tblk4.sh` names neither `packages/runtime/src/data/modules.ts` nor `packages/runtime/src/data/modules/`. The shared rule `rights.ts` stands there now, so `judged` would let a later change of it pass without a new review.

### Checked without a finding

- `holds` against both old rules, 3780 combinations of features and grants. Two differences, both towards "no" and neither possible in the app: our old rule threw for a list of grants without `me.grants`; main's said yes to an entry without a feature where the workspace has a feature named ''. Retired entries and unknown names are kept out before it, by a map. It decides only what is shown and asked; the server's procedures decide.
- `modules`: made once from the views, with `settings` and `settingsHref` over it. TBLK2's own-`call` guard holds for both. Writes under way are kept per person and survive a new `modules`; what was loaded is nobody's.
- The tests changed in the join: each change is forced. The assertion dropped in `settings.test.tsx` was about a branch that is gone; the provider's case proves the same. `cost.test.tsx` kept the four pages, the texts, the requests and the declarations. `page-rest.test.ts` and `personal-lists.test.ts` only decide the new block, rightly. `settings.test.ts` still proves that no settings name a procedure.
- `apps/client/src/api.ts`: both sides' events are there, in an order that changes neither; the preview clients share the window's, the offline queue has its own.
- Nothing doubled or dead found in the joined files.

### What ran, on the final tree

- `packages/runtime/test/modules`, `packages/runtime/test/data`, `packages/module-registry`, `apps/client/test/api-settings.test.ts`, and the two changed tests of `packages/blocks`, two workers: 931 passed in 49 files.
- `bash autobuild/steps/tblk4.sh static`: typecheck, lint and check green.

Not verified: the browser suites, the builder's and the client's other tests, the first load (`shell`), and the whole run, which follows on GitHub.

Whole run asked of GitHub: 01 January 2027, 09:25 UTC (added by the track session).

## First whole run: red, not of this step (added by the track session)

GitHub's run 53119089155 on 17c0bee4a1 (main b5cbac3672 merged), 1 January 2027: every job green except `tests (3)` and `tests (6)`, red in `packages/server/test/personal/layout-feed.test.ts` and `packages/server/test/feed/since.test.ts`; the failed jobs ran once more and were red in the same files again. Each time the cases waited 10 s for the horizon of the test database, which another transaction held back. This track touches neither these files nor `packages/db`. Main repaired the wait in 0dd8beb856 and 5195133eeb (bundle 24), so main 954aa3f539 is merged and the whole run is made again on the merged code.

Second whole run asked of GitHub: 01 January 2027, 11:00 UTC (added by the track session).

## Whole run (added by the track session)

GitHub's run 53128980133 on 10cd428e09 (main 954aa3f539 merged), 1 January 2027: every job green at the first attempt.

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `autobuild/steps/tblk4-main-shell`
