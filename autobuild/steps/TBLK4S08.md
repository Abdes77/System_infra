# TBLK4S08 · Make it ours, and back

## Outcome

In the builder a company takes a shipped page as its own with one button, edits it like any page, publishes it, and can go back to the standard page with one button. Nothing on the server learns anything new: both are ordinary operations on the draft, with the rights, issues, audit row and rollback a draft has.

## Read

- autobuild/SPEC.md Q60.65; docs/design/part-60.md 4.7
- packages/builder/src/{Builder,context}.tsx, store.ts lines 45 to 100 (`applyOps`), source.ts lines 60 to 130, page-editor/PageEditor.tsx (the list of pages, lines 235 to 265), page-editor/tree.ts (`duplicateBlock`), assist/apply.tsx (how several operations go out as one)
- packages/runtime/src/standard/** (what a file is, `actionTargets`); apps/client/src/pages/index.ts; apps/client/src/views/builder.tsx
- packages/builder/test/page-editor/page-editor.test.tsx (its helpers); packages/config/src/contract.ts lines 44 to 60, 200 to 240

## Owns

- packages/builder/src/standard-pages/** (new), `standardPages?` in `BuilderProps` and the context, one line in PageEditor.tsx that draws the part under the list; packages/builder/test/standard-pages/** (new)
- the hand-over in apps/client/src/views/builder.tsx; texts `builder:standardPages.*`; docs/DECISIONS.md

## Do not change

- packages/server/**, packages/config/**, docs/contracts/**, packages/*/test/contract/**; autobuild/steps/tblk4*
- PageEditor.tsx beyond that line: TUI04, TUI09 and TUI10 work in it

## Interfaces

**The list** "Pages of the app" stands under the company's pages: each shipped page by its title, with *Make it ours*, or, when the draft has `x_std_<name>`, "Your version" (selects it in the list above) and *Back to the standard page*. It is absent without `standardPages` (the staff app's template editor passes none) and in an empty app. Without `blocks.general` the button is not offered and the line says that the workspace's plan does not have it, because the server refuses the draft (TBLK4S07b).

**Make it ours** sends one `applyOps`: an `add` for the page with key `x_std_<name>` and one for each drawer and dialog of the file, whose keys are `x_stdp_` and the last 24 characters of their new id without dashes (a file may have several, and `x_std_<other name>` must stay free). Every page and node id is new (`newId()`); every `pageId` in an action that names a page of the file names its copy, `then` actions included. Every `{ "key" }` becomes a map of languages: `en`, and each language the workspace's own texts already use that the app's catalog has (today one catalog, so `en`). Settings, params, variables, conditions and versions of blocks are copied as they are. The result passes the page schema before it is sent.

**Back to the standard page** asks first (an `alertdialog`; it says that the published page changes only with *Publish*), then sends one `applyOps` with `remove` for the page and for those copies of drawers that no other page of the draft opens. A page of the company that opens the removed page is named in the question.

**States:** busy: the buttons wait and the list says so; a file that cannot be loaded: text and *Try again*; refused by the server: the store's own error line, nothing half done, because it is one call; two presses send one.
Phone from 360 points, keyboard and reader as the page list has them; the focus goes to the new page, and back to the button after the question.

NOT FROM BLOCKS: the builder is one of the screens that stay hand-coded (design section 2, last paragraph); it gets one part more and no address.

## Done when

- packages/builder/test/standard-pages/make-ours.test.tsx: a file with a drawer that opens a dialog: ids all new and unique, every reference inside the copy, texts as maps, one call with all operations; the result parses with the configuration's schema and the draft has no issue
- back.test.tsx beside it: page and unshared drawers go, a shared one stays, the question names who still opens the page
- both ways through the real rules of `packages/config` (`parseConfigDoc`, `stackIssues`), and drawn by `StandardPage` as the company's version (TBLK4S07)
- without `config.edit.pages` the section is not there, as today; without `blocks.general` no button; each state above
- no accessibility problem; the report has `Shell:` (before, after) and the line `NOT FROM BLOCKS: builder, part "Pages of the app": …`
- the gate's commands exit 0

## Commands

While you build, run this step's own tests: `pnpm test <files>` (add `VITEST_MAX_WORKERS=2` beside anything else). `pg_ctlcluster 16 main start` first if PostgreSQL is down. Give long calls `timeout: 600000`; what takes over nine minutes: `bash autobuild/steps/tblk4.sh run <name> '<command>'`, the same call again while it answers 3.
Last, when every file is final: this step's tests once more, then `bash autobuild/steps/tblk4.sh static` (typecheck, lint, check). The gate then runs them beside all tests of the packages this step touches and of those that use them (`tblk4.sh gate packages/blocks packages/blocks-staff packages/runtime packages/builder packages/site apps/client apps/admin apps/workspace packages/i18n packages/ui and the tests elsewhere that read the text catalogs`), so `grep -rl` who imports or lists what you changed and run those first. **You do not run `pnpm verify`.**
Never together: two commands of the browser stack (`test:e2e`, `test:a11y`: ports and database), two that write `apps/client/dist` (`tblk4.sh shell`, `bundle:report`, `kpi:k6`). Never raise a limit, never skip, loosen or narrow a test or a check.
In the report a line named above (`Shell:` and the like) starts at the first column, without markup; also `Rule 14:` (what existing code was used or searched) and `NOT FROM BLOCKS:` (or none).
The repository is public: a fault you find in code `main` already has, in permissions, sign-in, isolation or money, gets only number, area and severity in a file; the way to it goes into your last message as `PRIVATE FINDING`.

## For the reviewer

You did not see the work. Copy a file whose drawer opens a dialog that opens the page: is every reference inside the copy? What is left in the draft after back, in two tabs, after a refusal? Is the whole one call?
You never run the whole verify and never wait for one. If you changed a file: this step's tests, then `bash autobuild/steps/tblk4.sh static` until it passes.

## Out of scope

- The staff app (TBLK11); a list of all replaced pages for staff; undo of a published page (the version history has it).
