# TSCH2S09a · The staff page Connectors keeps its keyboard access with the two calendar rows

> **Reviewer, before your first command:** the step's commit holds the builder's report. Read the diff with `-- . ':!autobuild'` and open
> nothing in `autobuild/reports/` until your own findings are written down.

## Outcome

`e2e/admin/connectors.spec.ts` passes again. The acceptance run found it red (axe `scrollable-region-focusable`): this track's rows
`google_calendar` and `microsoft_calendar` make the page's table wider than its container. `main` has the repair already: the cells of
hosts and operations wrap.

Take **main's version of that one file, unchanged**: `git fetch -q origin main`, then `git show
origin/main:apps/admin/src/routes/connectors.tsx > apps/admin/src/routes/connectors.tsx`. Look at the diff first: it must be only
`className="whitespace-normal"` on two cells and their line breaks. If main's file has changed in any other way by then, make only that
change by hand and say so. Builder rule 16 allows this: it is an existing screen that this track broke, not a new one.

Add at the end of `docs/DECISIONS.md`: `TSCH2S09a: reuse existing repair of main for the Connectors page instead of a second one`. In
`autobuild/FINDINGS.md`, mark `TSCH2-09-2` as repaired.

## Read

- `autobuild/steps/TSCH2-common.md`; `autobuild/FINDINGS.md` line `TSCH2-09-2`; `e2e/admin/connectors.spec.ts`

## Owns

- `apps/admin/src/routes/connectors.tsx`; `docs/DECISIONS.md` (a line at the end); `autobuild/FINDINGS.md` (that line)

## Do not change

- Everything else, above all `e2e/**`, the axe scan and `packages/ui/**`.

## Done when

- `pnpm exec playwright test --trace off e2e/admin/connectors.spec.ts` passes; no server is left running
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass
- `git diff --quiet origin/main -- apps/admin/src/routes/connectors.tsx` is empty (or the report says why not)
- no full `pnpm verify` here: TSCH2S09b runs it right after, on this code (this replaces the shared page's rule for this step)

## Out of scope

- The acceptance run (TSCH2S09b).

## For the reviewer

Check that the file is main's, that nothing else changed and that the test was not touched.
