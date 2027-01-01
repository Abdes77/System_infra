STATUS: DONE

# TUI04S02b: The page of one workflow (attempt 2)

Opening a workflow shows its page: name, description, switch, the cards "Starts" and "Runs with the
rights of", the place of the tree, its problems in words, and what is said when a function is off. The
drawer, the check while editing and the problem texts are there for S03 to S08.

What attempt 2 changed: the check in the browser no longer needs `workflowDraftIssues` (it was moved into
the protected `packages/config/src` and restored). Nothing protected is changed: every path of `git status`
was compared with the step's `protect` list, no match. The other work of attempt 1 was kept, with one
repair (the title of `FeatureOff`, below).

E is `packages/builder/test/workflow-editor/editor.test.tsx`, C is `check.test.tsx` beside it.

## Done when

1. `pnpm test packages/builder/test/workflow-editor packages/i18n` passes.
   `node autobuild/steps/tui04-checks.mjs tests packages/builder/test packages/i18n -- .../editor.test.tsx=10 .../check.test.tsx=6`
   answered `editor.test.tsx 27, check.test.tsx 51`.
   - one call per pause: C "asks once, 400 ms after the last change"; late answer: "drops a late answer";
     failed: "marks nothing when it failed, and asks again on "Check again""; same body: "asks about the
     same body once". The first four use fake timers (KU4e).
   - the browser's check: C "%s: the problems of the check", ten bodies, without `api.workflows`. That the
     server says the same for the same ten bodies (positions and order included):
     `packages/server/test/workflows/browser-check.test.ts`, 10 passed, `browserCheck` against the real
     `workflowCheck` as it answers staff.
2. Every code of section 2.4: C "%s has its own words" (18 codes), "formula code %s has words" (every code of
   the catalog's `formula:issue`), "has a general sentence for a code it does not know".
3. A feature off: E "1 step needs it" and "2 step needs it: locked, and one operation removes all" (exactly one
   call with one operation; the switch and "Edit name" send nothing before), "the trigger needs it: only
   removing the workflow is offered", "asks before the workflow is removed and goes back to the list".
4. The drawer: E Cancel, the close button, Escape and a click outside, each clean, dirty and while saving;
   "stays after a refused save, with what was typed"; "keeps the drawer and what was typed when the server
   refuses, and says so there"; the focus is back on the opener in each.
5. Keyboard alone and 390 px: E "with the keyboard alone: open, change the name, back to its row", "has
   nothing that cannot wrap at 390 px". Also run in Chromium on the local e2e stack with the server's real
   check (workspace `acme`, a schedule workflow with a 94-character unbroken name; temporary script, removed):
   page, drawer, question and "function off" each `{"scroll":390,"client":390,"past":[]}`; 1 check request
   after opening; focus after save `Edit name and description`, back in the list `Actions for Weekly`, Enter
   opened the page again. The stack was stopped; it changed only `erp_e2e`, which every browser run rebuilds.
6. `pnpm bundle:report` exit 0: `Client shell (entry and static imports), gzip: 322.16 kB (target <= 350 kB)`,
   `The formula parser is not in the shell.` `Workflows-*.js` 10.61 kB, `browser-check-*.js` 1.92 kB on its own.
7. Full verify, on the code as it is now (tree `f76791ec70252b24`): `Test Files 1801 passed | 27 skipped (1828)`,
   `Tests 72812 passed | 50 skipped (72862)`, `verify: ok in 1573.5 s`, `exit 0 in 1574 s`.
   `tui04-checks.mjs verified TUI04S02b`: `exit 0 in 1574 s, of the code as it is now`.

Verify: exit 0

`node tools/verify.mjs --only typecheck` and `--only lint` answered `verify: ok` on this code; `--only check`
did so before the title repair and again inside the full verify.

States of the screen (all E): loading and error "shows a skeleton while it checks, says a failed check and
checks again"; empty (no step) "shows name, description, switch, ..."; read-only "changes nothing in a
read-only workspace"; no permission: the section is not shown (S02a, `access.test.tsx`).

## Repaired in attempt 2

- `FeatureOff.tsx`: the title of `Alert` is cut after one line, so at 390 px the name of the function read
  "running on a...". It now wraps (measured in Chromium: 40 px high, nothing hidden; a line in E).

Deviations:

- The brief names `workflowFormulaIssues` and `treeIssues` for the browser's check. The first already holds the
  second, and neither gives `run_as_required`, `trigger_needs_type` and `missing_ref`: the server's procedure
  makes those itself, in protected code that does not export them. `browser-check.ts` therefore makes these
  three again, from `workflowRefs` and the draft (about 25 lines). This is a second copy of that part of
  `packages/server/src/procedures/workflows.ts`; the server test above fails when the two differ on its bodies.
  To have one copy, a later step that may change `packages/config/src` can move it there.
- Files outside "Owns": `NewWorkflow.tsx` (its name rule is now a function both use), `WorkflowList.tsx` (no
  marked row, the page takes the list's place), `helpers.tsx` and `section.test.tsx`, the new `fixtures.ts`
  (the test workspace, moved out of `helpers.tsx` so the server's test can import it) and the server test.
- `section.test.tsx`: assertions that read `aria-current` on the open row now read the page that opens, since
  the list is no longer on screen then; one step "Back to the list" was added before the row menu is used.
- Above the page the builder still prints the draft's raw issue (`objects.<id>: start_missing`). It is
  `Builder.tsx`, older than this step, and was left alone.

Existing code: nothing generic was written, so no package was searched; `Sheet`, `Dialog`, `Alert`, `Switch`,
`LocalizedTextEditor`, `RefusedNote`, `workflowTreeRemove` and `workflowUpdateOps` are used.

Skipped: none.
