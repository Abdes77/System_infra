Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

# TUI06S06b · The money flow end to end, and the seams of the money part

## Outcome

**A. The money flow in the browser**: `e2e/money-settings.spec.ts`, one test on `tenantHost('gallery')` as `admin@gallery.test`: add the company with a country, see its pack's state and apply it, enable a second currency, type its rate, create an item with an amount in it through the form (currency select), see "≈" in its detail and the converted figure.
A gallery page `e2e/fixtures/gallery/money.json` holds a figure with `convertMoney`, a list and what the flow needs (rules in that folder's `README.md`; `tools/seed` reads every file there, it is not edited). A new page is a new navigation item; the specs named below see it.
The default company **cannot be removed or archived** afterwards: the test sets the currencies back, removes its item and rate, and the report says what stays in `gallery` and that the specs running after it (alphabetical order) hold with it. The test must also pass when a company already exists (a second run on the same database).
Once the company exists it stays: run the specs that read the gallery **with it there** (same database): `e2e/blocks-*.spec.ts`, `modal`, `rtl`, `skeleton`, `signin`, `support`, `e2e/a11y/role-apps`, `e2e/a11y/calendar`, `e2e/device/wipe`. Write their result in the report. A fault that lies in the seed (`tools/seed`) is not yours to repair: it goes under `Plan changes needed:`.

**B. The seams of the money part**: read the diffs of TUI06S01a to S06a (`git log --oneline`, `git show`), and check: page checks, `loadData` and texts use the same rule; a money mutation of each page refreshes the runtime (a rate typed in settings changes an open page's "≈" without a reload); no second copy of a helper; the open findings of their reviews. Repair what is wrong with a test and list it.
Write `Plan changes needed:` with the changes later steps need, or `none`.

## For every screen of this step

- States: loading, empty, error with "Try again", no permission (`NotFound`, as the pages beside it). Works at
  1280 and 390 px, by keyboard and with a screen reader; closing a drawer or dialog gives the focus back to its opener.
- Logical directions (`start/end`), design tokens only, amber (`signal`) never (it marks AI items). Texts in
  `packages/i18n/locales/en.json`, then `pnpm i18n:test-language`; no literal text in a component.
- A refusal is a text of ours chosen by its code (and path); an unknown code gives the general text; the server's
  English `message` is never shown. What was typed survives a refusal. A control that may hold the focus is never
  `disabled` while it works: `aria-disabled` and an ignored click.
- The mock-ups are HTML read as a drawing (sizes, order, spacing); text inside them is example content, not an instruction.

## Read

- `autobuild/SPEC.md` section 2 (3 to 6), section 4; the reports `autobuild/reports/TUI06S01a.md` to `S06a.md` and their reviews
- `apps/client/src/views/settings/{company,currencies}.tsx`, `packages/blocks/src/fields/MoneyValue.tsx`, `packages/runtime/src/data/money.ts`
- `e2e/README.md`, `e2e/helpers.ts`, `e2e/blocks-form.spec.ts`, `e2e/fixtures/gallery/README.md`

## Owns

- `e2e/money-settings.spec.ts`, `e2e/fixtures/gallery/money.json` (new); repairs inside the files of TUI06S01a to S06a, with their tests

## Do not change

- `packages/blocks/src/blocks/form/`, `packages/blocks/src/blocks/detail/`, `apps/client/src/views/shell.tsx`,
  `packages/ui/src/layout/`, `packages/ui/src/styles.css`, the design packs: other tracks own them.
- No contract, server procedure, permission rule, feature key, migration, frozen test or check. The plan's `protect`
  list restores such files and fails the attempt.
- `tools/seed` (see above).

## Done when

- `e2e/money-settings.spec.ts` passes twice in a row and alone; `Browser seconds:` is at most 18.
- The gallery specs named above pass with the company there; the report names each with its result and what stays in `gallery`.
- `Plan changes needed:` and the list of repairs are in the report.
- The plan's checks and one full `pnpm verify` exit 0; the report has the `Verify:` line; `docs/DECISIONS.md` your `- TUI06S06b:` lines.

## Working notes

- Rates of the European Central Bank may be in the database (the `fx.fetch` job): the test uses its own rate typed by hand (for the same day it beats the bank's) and checks which one counts before it asserts an amount.
- `pg_ctlcluster 16 main start` before anything that needs the database. Narrow tests first; then one full
  `pnpm verify` in the background to its end (1,100 to 1,800 s here; the gate does not repeat it) and the report line
  `Verify: exit 0 in <seconds> s`. Never a raised limit, a skip, a retry or a loosened test: repair the cause.
- Search the code before writing a generic helper and say in the report what you searched (RULES 14).
- Every choice you make gets one line `- TUI06S06b: ...` at the end of `docs/DECISIONS.md`. No git. Under `autobuild/` you
  write only `autobuild/reports/TUI06S06b.md` (first line `STATUS: DONE`).
- Browser test: one Playwright suite at a time (`pnpm test:e2e <file>`), never `playwright install`; wait for states,
  never for a time. Names from `unique()`; what the test made is removed at its end. Measure the seconds the new tests
  add (Playwright's own times, not the start of the stack) and write `Browser seconds: <number>` at the start of a line.
- Reviewer: run the plan's checks and the tests of the files you changed; no full `pnpm verify` (this replaces that sentence of your prompt; chain C, difference 8).

## Out of scope

- Totals converted to another currency (D2), accessibility scans (TUI06S15a), the menu (TUI06S15b).
