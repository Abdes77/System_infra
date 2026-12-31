# Review of TBLK1S04 "Shared page parts"

One small problem found, in a document. No code or test was changed. `autobuild/steps/tblk1.sh` and the frozen contract files are not in the step's diff.

## Found and changed

- Minor: `docs/ARCHITECTURE.md`, "Shared parts" of TUI06, still placed `return-focus.ts`, `controls.ts` and (since TBLK1S03) `problem.ts` in `views/settings/parts/`, where they no longer are. The builder reported it, and no later step's brief names that paragraph. Four lines were added below it that say where the code stands now; what stood there is not rewritten.

## Read, and right as built

- Old code against new, by diff: in the frame and the drawer only the imports, some comments, the `texts` prop and the places that read a text differ. Focus after a retry, after the question and after closing, `aria-*`, classes and logical directions are the same. `return-focus.ts` is identical; `controls.ts` differs in its comment only.
- Texts: all are required props; neither part has a word or an English default of its own. Each of the eleven keys the client gives exists in `common` of en.json and is the key the old code used.
- The two client files hold only texts, plus the types their importers need. The props of the pages did not change.
- Importers: nothing under apps, packages, tools or e2e names `parts/controls` or `parts/return-focus` any more. `@erp/ui` itself does not export the parts.
- Tests: `settings-parts.test.tsx` has no changed line and still proves the behaviour through the client's files. The new test compares all text nodes and the attributes that hold words with the given texts, in order.

## For later steps

- TBLK1S10: `docs/HOWTO.md`, "Add a settings page with a form drawer", still names `parts/return-focus.ts`. Its brief owns that path, so it was left.
- The shell is 344.66 kB here (344.68 in the builder's report), about 0.09 kB under this step's figure of 344.75.

## Commands

- `bash autobuild/steps/tblk1.sh verify TBLK1S04`: "VERIFY-END exit 0 in 6403 s", on 7552a8ca16; `verified TBLK1S04`: exit 0. The change made afterwards is in `docs/` only.
- `pnpm test packages/ui apps/client`: 78 files, 1481 tests passed. `pnpm test apps/admin/test/style-sources.test.ts`: 7 passed.
- `grep -rnE "useTranslation|@erp/i18n" packages/ui/src/components/page-parts`: nothing.
- `pnpm test:e2e e2e/email-settings.spec.ts`: 2 passed.
- `pnpm bundle:report`: 344.66 kB.
- After the document change, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`: exit 0 each.
- Not run by me: `pnpm test:a11y`, and the money and import browser tests the builder ran.
