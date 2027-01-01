# TBLK4S10 · In the builder and in the gallery

## Outcome

Whoever builds pages picks the module and its settings from lists, and a browser suite proves the block on a page of the gallery.

## Read

- autobuild/SPEC.md Q60.67; docs/design/part-60.md 4.9, section 9 "Room in the browser suite"
- packages/builder/src/forms/{schema,context}.ts(x), SettingsForm.tsx, OperandEditor.tsx, pickers.tsx, page-editor/lookups.ts; packages/builder/test/forms/{helpers,settings-form.test,record-panel-picker.test}.tsx
- tools/seed/gallery.mjs lines 1 to 60, gallery.test.ts lines 90 to 110; e2e/README.md, e2e/fixtures/gallery/README.md, e2e/money-settings.spec.ts, e2e/journey.ts; docs/HOWTO.md "Write a test that runs beside the whole suite"

## Owns

- packages/builder/src/forms/settings-pickers.tsx (new) with a line each in schema.ts and SettingsForm.tsx or OperandEditor.tsx; `@erp/module-registry` in packages/builder/package.json, pnpm-lock.yaml; packages/builder/test/forms/settings-pickers.test.tsx (new)
- e2e/fixtures/gallery/settings.json, `blocks.general` in `GALLERY_FEATURES` with gallery.test.ts and the table of e2e/README.md; e2e/blocks-settings.spec.ts (new, the only browser test this track adds); texts; docs/DECISIONS.md

## Do not change

- packages/server/src/config-edit-rules.ts and general-blocks.ts (TBLK4S07b); another browser test; the time limit or the floor of a suite; docs/contracts/**, packages/*/test/contract/**; autobuild/steps/tblk4*

## Interfaces

**Pickers.** The hint `settingsModule`: the modules of the catalogue (loaded when the form is opened) by their title, each with "not in this plan" when the workspace lacks the feature of its `read`; a registry module with a page of its own is left out; a parameter of the page stays possible as for every operand; a stored name nobody knows is kept and shown as unknown. The hint `settingKeys`: the settings of the chosen module by their label, ticked and ordered by buttons (no drag needed); none ticked means all; without a chosen module it says so. Another module chosen drops the keys of the one before. Tab, arrows and `Enter` do everything, and a reader hears the new place.

**The gallery page** `settings.json`: the block on `shell` with `keys` in another order, and below it one on `email` (bound; the gallery has `email.domains`).

**The suite**, at most 25 s and five tests, sharing one sign-in: change, save, see the source, reset, put back; a bound pair saved as one; a colleague's change meanwhile (from Node): both values, "Use mine"; a member without `customize` sees neither block and no error; phone width and `ar-XB` with `scanState`. It undoes what it writes and leaves features alone.

## Done when

- packages/builder/test/forms/settings-pickers.test.tsx: each point above, with the keyboard alone; `pnpm test tools/seed` passes
- `pnpm test:e2e e2e/blocks-settings.spec.ts` passes three times running; `Browser:` in the report with its seconds and the seconds of the slowest test
- `pnpm ai:catalogue` and `pnpm i18n:test-language` leave no change behind; `node tools/checks/e2e-gate.mjs --reviewed` passes
- the report has `Shell:` (before, after)
- the gate's commands exit 0; a whole run follows the review

## Commands

While you build, run this step's own tests: `pnpm test <files>` (add `VITEST_MAX_WORKERS=2` beside anything else). `pg_ctlcluster 16 main start` first if PostgreSQL is down. Give long calls `timeout: 600000`; what takes over nine minutes: `bash autobuild/steps/tblk4.sh run <name> '<command>'`, the same call again while it answers 3.
Last, when every file is final: this step's tests once more, then `bash autobuild/steps/tblk4.sh static` (typecheck, lint, check). After the review one whole run covers every test of the repository, on GitHub or here, and the step does not end before it is green; a red one costs an hour, so `grep -rl` who imports or lists what you changed and run those first. **You do not run `pnpm verify`.**
Never together: two commands of the browser stack (`test:e2e`, `test:a11y`: ports and database), two that write `apps/client/dist` (`tblk4.sh shell`, `bundle:report`, `kpi:k6`). Never raise a limit, never skip, loosen or narrow a test or a check.
In the report a line named above (`Shell:` and the like) starts at the first column, without markup; also `Rule 14:` (what existing code was used or searched) and `NOT FROM BLOCKS:` (or none).
The repository is public: a fault you find in code `main` already has, in permissions, sign-in, isolation or money, gets only number, area and severity in a file; the way to it goes into your last message as `PRIVATE FINDING`.

## For the reviewer

You did not see the work. Use both pickers with the keyboard alone: another module, a name nobody knows, the parameter of a page. Does the suite leave the gallery as it found it, also when it fails half-way? Do the other suites on the gallery still find what they look for?
You never run the whole verify and never wait for one. If you are called because a whole run of this code was red (`.tmp/tblk4/whole.log`, or the jobs the track session names): repair its cause, prove it with the test that failed, and add it to the review report. If you changed a file: this step's tests, then `bash autobuild/steps/tblk4.sh static` until it passes.

## Out of scope

- The rule for the key (S07b); other general blocks (TBLK5, TBLK6).
