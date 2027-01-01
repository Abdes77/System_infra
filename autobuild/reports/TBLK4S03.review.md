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
