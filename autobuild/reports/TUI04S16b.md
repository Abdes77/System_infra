STATUS: DONE

TUI04S16b: 52 pictures (26 screens at 1440 x 900 and 390 x 844) in `autobuild/reports/TUI04-screens/`, each looked at, and
what was wrong repaired and pictured again. Made by `pnpm test:pictures tui04` (`e2e/pictures/tui04.shots.ts`), 7 tests
passed, about 1 min.

Verify: to run

Browser seconds: 42.1

Pictures: 52, in `autobuild/reports/TUI04-screens/`; per screen under "Pictures" below.
Repaired: six things, each with its test; listed under "Repaired" below.

## Done when

- `node autobuild/steps/tui04-checks.mjs shots`: "52 pictures, 2089 kB", exit 0.
- `pnpm test apps/client/test packages/builder/test packages/i18n`: 238 files, 6799 tests passed.
- `node autobuild/steps/tui04-checks.mjs journeys TUI04S16b 60 e2e/workflows.spec.ts e2e/a11y/workflows.spec.ts`:
  "2 tests in 42.1 s of 60", exit 0.
- Also: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `checks keys`: exit 0.
  `git status --short` shows no protected path. No server is left running.
- No picture holds a secret, a real address or a name of a test: the browser gets dots in place of the secret before the
  dialog is drawn; incoming addresses are shown under `hooks.northwind.example.com`; the workspace, its people and its
  workflows are renamed or made with names such as "Northwind Traders", "Sara Khalil", "Discount over 10 %".

## Repaired (each with its test, in `packages/builder/test/workflow-editor/` unless said)

1. Dialog of a secret: "I have copied it", the only way out, lay below the fold at both widths. Only the text scrolls now,
   the button stays in sight. `apps/client/test/workflow-hooks.test.tsx`, "is shown with the address and the recipe, in a
   dialog only its button closes": it asked for `overflow-y-auto` on the dialog; it now asks for a bounded dialog, a
   scrolling body with the secret and the recipe, and the button outside it.
2. Phone cards of the builder's list: a lone "None" said of nothing. Left out when there is no problem.
   `section.test.tsx`, "is cards at 390 px ...".
3. Step card of a call: "Calls request" read as a broken sentence. Now "Calls the operation “request”".
   `step-tree.test.tsx`, the card words.
4. "e-mail" (6 texts) and "outside system" (2 texts) on the workflow screens, where Settings says "email" and "connected
   system"; "himself" in the sentence about publishing. `words.test.ts` (new); the old wording in
   `steps-messages.test.tsx` and `run-as.test.tsx` is changed to the new, same assertions.
5. Lists of problems had the indent of a list and no bullets (page, step card, step drawer, hidden step), unlike the
   refused publish. `editor.test.tsx`, `step-tree.test.tsx`, `offered.test.tsx` (the hidden-step list has the same class
   and no assertion of its own).
6. "The next five times" of a schedule was indented the same way; now flush under its heading. `trigger-form.test.tsx`.

`ar-XB.json` generated again.

## Pictures

- workflows-list: good; phone repaired (2).
- workflows-empty: good.
- workflow-new: good. Phone: the dialog scrolls as a whole, "Create workflow" is below the fold as in every form dialog of
  the product.
- workflow-editor: good (the script now waits for the check; the first run had pictured its skeleton).
- workflow-tree-lanes: good.
- workflow-schedule: repaired (6).
- workflow-rights: good. The dialog's first focus is on the first radio, not the checked one (browser default of the
  sheet); nothing changes without a key press.
- step-condition-error: good. The mistake is said twice on purpose: at the top of the drawer and under the field.
- step-create-record: good.
- step-email: repaired (4).
- step-approval: good. "1 of 199 roles chosen" is the room left of 200 recipients.
- step-connected-system: repaired (3, the card behind the drawer).
- step-ai: good.
- publish-refused: repaired (4, the sentence about publishing is on the editor; the refusal itself was good).
- button-runs-workflow: good.
- approvals-open: good. The column "Record" is empty, since a button run has none.
- approvals-empty: good.
- approval: kept difference from BlockDetail: the badge stands at the end of the title's row, not beside the title (the
  settings pages' shared `PageFrame` puts it there).
- approval-reject: good.
- approval-decided: good; badge as for `approval`.
- settings-workflows: good. Kept difference from NavSettingsV2: "Open the builder" is a link, not a filled button, since it
  leads away and saves nothing.
- settings-workflows-addresses: good.
- address-secret-masked: repaired (1).
- runs: good. Phone cards have a 14 px title where NavBottomMobile has 16 px; it is the product's list card, kept.
- run-done: good.
- run-failed: good.

Seen on every page and not of this track: at 390 px the shell's header cuts the workspace name ("Northwi...", TUI01).
Against BlockForm: the drawers have head, body and a pinned foot with Cancel and Save as drawn; their title is the
product's 16 px, the mock-up has 18 px, kept.

For S17: nothing found.

Deviations:
- `e2e/pictures/pictures.ts`: only `still` exported, as the brief allows.
- The script renames the seeded workspace and administrator in `erp_e2e` (psql) so that the pictures read like a company.
- The connected system is a real connection to `https://example.com` made through the API; nothing calls it.

Existing code: no search was made, nothing generic was written. No package was added.

NOT FROM BLOCKS: no new screen; the repairs keep the case of their steps.

Skipped: none.
