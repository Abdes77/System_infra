# TBLK4S03 · The block `settings`

## Outcome

One general block draws the settings of any module: the form TUI08 made, now with settings of its own. A tenant's page can hold it under the key `blocks.general`; no page uses it yet.

## Read

- autobuild/SPEC.md Q60.62; docs/design/part-60.md 4.8 (row `settings`), 4.9 (row `settings`)
- docs/BLOCKS.md "Folder layout" to "Settings with labels"; docs/HOWTO.md "Add a block", "After adding or changing a block type"
- apps/client/src/views/settings/module-settings/{form,source}.tsx (the code to move), apps/client/test/module-settings.test.tsx (the cases)
- packages/blocks/src/modules.ts with the members of TBLK4S02; packages/blocks/src/blocks/detail/settings.ts and form/settings.ts (`recordOperandSchema`), datasource.table/model.ts (`operandValue`); packages/blocks/src/fields/format.ts; packages/blocks/test/standard.test.ts
- packages/ui/src/components/setting-field/index.ts; packages/i18n/locales/en.json `shell.moduleSettings`

## Owns

- packages/blocks/src/blocks/settings/** (new), one import and one line in packages/blocks/src/standard.ts, packages/blocks/test/settings/** (new), the entry for this block in `ALLOWED_IN` of standard.test.ts
- packages/blocks/test/settings/settings.test.tsx and bound.test.tsx are the names the gate runs
- texts: what TUI08 says stays `shell:moduleSettings.*` and is read from there; only a text it does not have goes into the namespace `modules`, part `settings` (TBLK3 adds other parts); `builder:pages.block.settings`; ar-XB.json by its command; packages/server/src/ai/block-catalogue.json (generated); docs/DECISIONS.md

## Do not change

- form.tsx and source.tsx: they stay as they are until TBLK4S09 takes them away with the page (so TUI08's page never stands on a half-moved form); docs/contracts/**, packages/*/test/contract/**; autobuild/steps/tblk4.sh

## Interfaces

**Settings**, version 1, `feature: 'blocks.general'`, no `audiences` (members only), `events: ['saved']`:
- `module`: `{ value: '<module>' }` or `{ var: 'page.<param>' }` (the operand the record id of `detail` has), hint `x-widget: 'settingsModule'`
- `params?`: name to operand, for a bound module that has them; `keys?`: up to 50 keys, only these and in this order, hint `settingKeys` on the list; an unknown or retired key is left out without a word
- `title?`: a language map; without it the module's own title; `sources` (true): show where a value comes from, with the inherited value

A form that does not know a hint draws the field by its type, so the builder works before TBLK4S10.

**A registry module** (`keeps: 'registry'`): a card per setting as TUI08 has it: label, help, field, source, inherited value, save, reset, "Use mine", "Use theirs". The person's typed value and the version they began with stay in the card until saved, reset or given up, whatever is read again meanwhile.
**A bound module** (`keeps: 'module'`): the same fields as one form with one *Save* and *Undo*; no source, no reset. A conflict shows, at each setting that differs, the newest value beside the typed one, and "Use mine" or "Use theirs" for the whole form. With `version: null` there is no conflict.
**Everything the module's name decided in form.tsx is gone:** the member's help comes with the declaration, the link to the names is `elsewhere`. A link in the app opens without a new load (as other blocks open addresses; `inAppHref`).

**States** (design 4.9), in TUI08's words, because its cases hold them: loading: a skeleton per setting and the sentence "Loading module settings…" as `p.text-sm[role=status]`; empty: "This module has no settings."; error: "… could not be loaded" and *Try again*, the focus as `useRetry` keeps it; no permission: `unavailable` draws nothing on a page, except with `page` set: "These settings have a page of their own" with its link; readable but not editable: the values with "Ask an admin", in a read-only workspace the text TUI08 has. A module that goes while it is open: on a company's page the block says so and stays; on `/settings/modules/<module>` the route leads to the list, as today (TBLK4S09).
**Phone** from 360 points in one column, no sideways scrolling, controls at least 44 px high. **Keyboard and reader:** label, help and error tied to the field; `role=status` for saved, `role=alert` for refused; after a button goes, the focus stands on its setting.
**The names a test looks for stay:** `data-setting`, `data-source`, `data-slot` `setting-source`, `setting-inherited`, `setting-conflict`, `setting-note`, `setting-refusal`, the id `module-setting-<key>`, "Save: <name>".

The block takes its data from `useModuleSettings` alone. `@erp/ui/setting-field` and the money digits are not in the list of imports a block may have: add them in `ALLOWED_IN` for the file that needs them, as the form's formula has its entry; they hold no client and no data. The block's code is a chunk of its own.

## Done when

- packages/blocks/test/settings/settings.test.tsx: every case of apps/client/test/module-settings.test.tsx from "every kind of setting" to "the form of a module" that a block can have, by the same name, over a stand-in `ModulesAccess`; `keys`; each state; bound.test.tsx: the bound form; keyboard alone; no accessibility problem (`accessProblems` of apps/client/test/access-problems.ts is the model)
- the file of the page keeps all its cases (TBLK4S09); the report has `Cases:` with how many of them the block proves too
- `pnpm test packages/blocks/test/standard.test.ts` passes; `pnpm ai:catalogue` and `pnpm i18n:test-language` leave no change behind; `SCREEN_BLOCKS` is not widened, so the assistant's screens cannot hold it
- the block is no route, so tools/checks/blocks-first-allow.json does not change and `node tools/checks/blocks-first.mjs` passes (`settings` is a general name)
- the report has `Shell:` (before, after)
- the gate's commands exit 0; a whole run follows the review

## Commands

While you build, run this step's own tests: `pnpm test <files>` (add `VITEST_MAX_WORKERS=2` beside anything else). `pg_ctlcluster 16 main start` first if PostgreSQL is down. Give long calls `timeout: 600000`; what takes over nine minutes: `bash autobuild/steps/tblk4.sh run <name> '<command>'`, the same call again while it answers 3.
Last, when every file is final: this step's tests once more, then `bash autobuild/steps/tblk4.sh static` (typecheck, lint, check). After the review one whole run covers every test of the repository, on GitHub or here, and the step does not end before it is green; a red one costs an hour, so `grep -rl` who imports or lists what you changed and run those first. **You do not run `pnpm verify`.**
Never together: two commands of the browser stack (`test:e2e`, `test:a11y`: ports and database), two that write `apps/client/dist` (`tblk4.sh shell`, `bundle:report`, `kpi:k6`). Never raise a limit, never skip, loosen or narrow a test or a check.
In the report a line named above (`Shell:` and the like) starts at the first column, without markup; also `Rule 14:` (what existing code was used or searched) and `NOT FROM BLOCKS:` (or none).
The repository is public: a fault you find in code `main` already has, in permissions, sign-in, isolation or money, gets only number, area and severity in a file; the way to it goes into your last message as `PRIVATE FINDING`.

## For the reviewer

You did not see the work. Compare the block with TUI08's page case by case and by eye. Is a module's name anywhere in it? Does a bound form lose what was typed when it is read again? Go through it with the keyboard alone.
You never run the whole verify and never wait for one. If you are called because a whole run of this code was red (`.tmp/tblk4/whole.log`, or the jobs the track session names): repair its cause, prove it with the test that failed, and add it to the review report. If you changed a file: this step's tests, then `bash autobuild/steps/tblk4.sh static` until it passes.

## Out of scope

- The page `/settings/modules/$module` and the end of form.tsx (S09); the key in a draft (S07b); pickers and the gallery (S10); bound modules (S04).
