# TBLK1S04 · Shared page parts

## Outcome

The frame of a page, the drawer with a form, the return of the focus and the look of a select are parts of `@erp/ui` that the staff app and the blocks can use too. The client's pages look and behave exactly as before.

## Read

- autobuild/SPEC.md Q60.6; the five files of apps/client/src/views/settings/parts except countries.ts, and their importers (`grep -rn "parts/" apps/client`)
- apps/client/test/settings-parts.test.tsx; packages/ui/package.json, packages/ui/src/layout/page-header.tsx (style of a part whose texts are props)
- apps/client/vite.config.ts lines 25 to 45 (what of `packages/ui` lands in the shell)

## Owns

- packages/ui/src/components/page-parts/** and its entry `"./page-parts"` in packages/ui/package.json; packages/ui/test/page-parts.test.tsx
- apps/client/src/views/settings/parts/{PageFrame.tsx,FormDrawer.tsx,return-focus.ts,controls.ts} and the imports of the pages that use them; docs/DECISIONS.md

## Interfaces

`@erp/ui/page-parts` exports `PageFrame`, `PageStateView`, types `PageState`, `PageFrameTexts`; `FormDrawer`, types `FormDrawerProps`, `FormDrawerTexts`; `useReturnFocus`; `SELECT_CLASS`, `usePhone`. The code moves as it is; only
`useTranslation` goes, and each text comes as a prop: `texts: { loading, loadFailed, tryAgain }` for frame and state view, `texts: { close, cancel, save, saving, leaveTitle, leaveText, leaveKeep, leaveLeave }` for the
drawer (required, so that no built-in English can stand in a part). Not exported from `@erp/ui`: what the start imports from there lands in the shell.

In the client, `parts/PageFrame.tsx` and `parts/FormDrawer.tsx` become a few lines each that give the part its catalog texts (`common:*`) and nothing else, so the pages, their tests and the recipe in docs/HOWTO.md keep their
import and their props. `parts/return-focus.ts` and `parts/controls.ts` go; their importers take `useReturnFocus`, `SELECT_CLASS` and `usePhone` from `@erp/ui/page-parts`. `countries.ts` stays. Take `cn`, `Sheet`, `Dialog`
and the rest by relative path inside `packages/ui`.

Reuse: these parts exist (TUI06); write no second frame or drawer, and take no new package.

## Done when

- packages/ui/test/page-parts.test.tsx draws frame, each state and the drawer with given texts, and no text of its own appears; apps/client/test/settings-parts.test.tsx passes with only import lines changed
- `grep -rnE "useTranslation|@erp/i18n" packages/ui/src/components/page-parts` finds nothing
- `pnpm test packages/ui apps/client` passes (it holds the tests of the built stylesheet: every class of the moved parts is in it)
- `pnpm test:e2e e2e/email-settings.spec.ts` passes
- the report has `Shell:` with shellKb of `pnpm bundle:report`: not over 344.75 (344.25 before the track)
- the gate's commands exit 0; the full verify follows (below)

## Commands

While you build, run only this step's own tests. May run together in one call: `bash autobuild/steps/tblk1.sh lanes 'pnpm test packages/ui apps/client' 'pnpm typecheck && pnpm lint'` (no database, about 160 s). The browser suite (about 30 s) alone.
Never together: two commands of the browser stack (ports 3000 and up, database `erp_e2e`: `pnpm test:e2e`, `test:a11y`), two that write
`apps/client/dist` (`pnpm bundle:report`, `pnpm kpi:k6`), two `node tools/verify.mjs --only ...` (each empties `.tmp/verify`).
`pg_ctlcluster 16 main start` first if PostgreSQL is down.

Give long calls `timeout: 600000`.

Last, when every code file is final, run every command named under "Done when" once more. **You do not run `pnpm verify`.** The step's one full verify starts when the gate has committed your work, in a
worktree of its own, and the step does not end before it is green. A red one costs an hour and more, so look beyond your own package first: `grep -rl` who imports or lists what you changed, and run
those tests too. Never raise a limit, and never skip, loosen, narrow or repeat less of a test or a check.
A line the gate looks for in the report (those named under "Done when") starts at the first column, without markup.

## For the reviewer

You did not see the work. Compare the moved code with the old line by line: the focus after a retry, after the question, after closing; `aria-*`; logical directions. Is any behaviour or class lost? Is a text hard-coded or a default in English? Do the parts of the client hold more than texts?
**The full verify of the built code runs beside you** in a worktree of its own (`/home/user/tblk1-verify`: leave it alone). Meanwhile read and edit here as you like, but start nothing that uses a test
database, a browser, a port or many CPUs (`pnpm test`, `test:e2e`, `typecheck`, `lint`, `check`, `check:selftest`, `bundle:report`, `modules:catalogue`): it would disturb the run and give false failures.
Do all your reading first. Then `bash autobuild/steps/tblk1.sh verify TBLK1S04` (`timeout: 600000`; the same call again while it exits 3) until it shows `VERIFY-END`, and then your own commands.
If it is red: repair the cause, prove it with the test that failed, say so in the review, and give the same command again; it then runs on your repaired code. A test of another subject that fails: run
it alone, then once more with `--new`, and write both outputs into the review.
If you changed a file: after `VERIFY-END` this step's tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn until they pass. After a green run you do not run the
full verify again; TBLK1S09 runs it on the final code.

## Out of scope

- Using the parts in the staff app (TBLK11) or in blocks; the email, members and organisation pages that have their own markup (TBLK7, TBLK8).
