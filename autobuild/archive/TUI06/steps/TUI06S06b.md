Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

# TUI06S06b · The money flow end to end, and the seams of the money part

## Outcome

**A. The money journey in the browser**: `e2e/money-settings.spec.ts`, **one** test on `tenantHost('gallery')`: add a company with a country, see its pack's state and apply it, enable a second currency, type its rate, then on one gallery page type an amount in the form (currency select) and see "≈" beside the value and the converted figure with a currency left over.
Everything that is no part of the way (a third currency, the record without a rate, the clean-up) goes through the API. It scans four states as it passes them: company drawer, pack dialog, rate drawer, the gallery page with field, value and figure together.
The gallery page `e2e/fixtures/gallery/money.json` holds the form, the value, a figure with `convertMoney` and a list, so that one page and one scan show them all (rules in that folder's `README.md`; `tools/seed` reads every file there, it is not edited). A new page is a new navigation item; the specs named below see it.
The default company **cannot be removed or archived** afterwards: the test sets the currencies back, removes its item and rate, and the report says what stays in `gallery`. It must also pass when a company is there already, whose currency is then the base (read `money.context`): `e2e/a11y/data-in.spec.ts` (TUI06S15a) will make one before it.

**Shared by the browser tests of the track**: `e2e/journey.ts` (new).
- `adminOfGallery(browser)`: a page signed in as `admin@gallery.test`. The first call signs in and saves Playwright's `storageState` under `.tmp/`; a later file of the same run opens it, asks `me.get` once and signs in anew when it is refused (every run starts from a new database, `playwright.config.ts`).
- `scanState(page, label)`: waits until the page's running animations have finished (reduced motion on, `document.getAnimations()`), not for a time, then `findings` of `e2e/a11y/scan.ts` with `expect.soft`, as `scan` does; `scan.ts` is not changed.
- `ensureCompany(page)`: through the API, one company with a country when there is none.

Once a company exists it stays: run the specs that read the gallery **with it there**: `e2e/blocks-*.spec.ts`, `modal`, `rtl`, `skeleton`, `signin`, `support`, `e2e/a11y/role-apps`, `e2e/a11y/calendar`, `e2e/device/wipe`. Every start of Playwright makes a new database, so it has to be made in the same run, before them: a temporary spec that calls `ensureCompany` and runs first (see the order in the list reporter), not kept.
Write their result in the report. A fault that lies in the seed (`tools/seed`) is not yours to repair: it goes under `Plan changes needed:`.

**B. The seams of the money part**: read the diffs of TUI06S01a to S06a (`git log --oneline`, `git show`), and check: page checks, `loadData` and texts use the same rule; a money mutation of each page refreshes the runtime (a rate typed in settings changes an open page's "≈" without a reload); no second copy of a helper; the open findings of their reviews. Repair what is wrong with a test and list it.
**One repair is certain** (`fields/MoneyControl.tsx`, S05's report "For the reviewer"): an amount typed for a **new** value before `money.context` has answered is stored in `USD` and stays so, also in a workspace whose base is SEK: a wrong currency nobody chose. This replaces the
sentence of S05's brief that asked for it. When the context arrives, a value that this input itself made while waiting, with no `props.currency`, no stored value before and no currency chosen by the person, is read again from the typed text in `context.baseCurrency` (the same `reread` as choosing a currency: nothing rounded, too many
decimals give the issue and the text stays). A value that came from outside, or a currency the person chose, is never changed; a failed or missing context changes nothing. Tests: SEK, JPY with "12.50", a stored USD value, a `props.currency`, a context that fails, and focus and caret stay while it happens. If a save can still be sent before
the context is there, say so in the report (the `form` folder is not ours).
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
- `apps/client/src/views/settings/{legal-entities,currencies}.tsx`, `packages/blocks/src/fields/MoneyValue.tsx`, `packages/runtime/src/data/money.ts`
- `e2e/README.md`, `e2e/helpers.ts`, `e2e/a11y/scan.ts`, `e2e/blocks-form.spec.ts`, `e2e/fixtures/gallery/README.md`

## Owns

- `e2e/money-settings.spec.ts`, `e2e/journey.ts`, `e2e/fixtures/gallery/money.json` (new); repairs inside the files of TUI06S01a to S06a, with their tests

## Do not change

- `packages/blocks/src/blocks/form/`, `packages/blocks/src/blocks/detail/`, `apps/client/src/views/shell.tsx`,
  `packages/ui/src/layout/`, `packages/ui/src/styles.css`, the design packs: other tracks own them.
- No contract, server procedure, permission rule, feature key, migration, frozen test or check. The plan's `protect`
  list restores such files and fails the attempt.
- `tools/seed` (see above).

## Done when

- `e2e/money-settings.spec.ts` passes twice in a row, alone, and with a company there before it; its four scans have 0 serious or critical findings; `Browser seconds:` is at most 16.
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
- This step may add **16 s** to the browser suite and no more; the whole track has 60 (`autobuild/SPEC.md` section 4). Measure the test's own time before and after your change. Over it: fewer page loads, data through the API, no wait for a time. A scan is never dropped and an existing test never shortened; if it still does not fit, end `STATUS: BLOCKED` with the numbers.
- Reviewer: run the plan's checks and the tests of the files you changed; no full `pnpm verify` (this replaces that sentence of your prompt; chain C, difference 8).
- Before the full `pnpm verify`, and before a time-limit failure is called "load" (orders 165, 166): with no test run or server active, rebuild the
  LOCAL test database (drop the local `erp_test`, `pnpm db:setup`, `pnpm db:migrate`); it grows with every run and slows the tests. The report says how
  long verify took after it (without a rebuild: 2,033 to 2,123 s here). Do not start verify when it would run across midnight UTC: `packages/db/test/registry/sealed-path.test.ts` 5b fails then.
- Every promise in test code is awaited or returned (main's lint refuses others); the rule is never silenced.
- A procedure whose last name is `bind`, `valueOf`, `toString` or `toJSON` is never sent by the oRPC client (`api.x.bind()` looks like success): none of ours may be called so.
- Every `@erp/ui` part a lazy page uses lands in the first load today; chain A repairs it (`packages/ui/package.json` stays untouched). When you use a part that no
  page used before, name it in the report with the bytes `pnpm kpi:k6` shows for it (copy `autobuild/kpi.json` before and put it back after).
- `DialogContent` of `@erp/ui` sits off centre in right-to-left: a dialog of yours takes the class `rtl:translate-x-1/2` as `views/settings/legal-entities.tsx` has it (said in the report; the shared part is not changed here).
- **The `Verify:` line comes only from this step's own run**: its files are named after the step (`verify-<step id>.log`, `.done`), the `.done` file is deleted before the start and read only after
  the log ends with `verify: ok in ... s`. A scratch folder is shared with earlier steps and holds their old files (S03's first report quoted the run of the step before). Never copy a file from there into the tree unless you wrote it in this step. You wait for the end of verify yourself: when you end, it is killed.
- Learned in S03's review: a dialog stays open while its call runs, so that a refusal is seen; it never stays on "Loading…" after a refusal; after each change the list is read again.
- First load (order 213): every page and heavy part stays behind a lazy import. After the last change run `pnpm kpi:k6` once, put `autobuild/kpi.json` back, and write `First load: <kB> kB` in the report (main 3dc414200: 331.47 kB, limit 350).
- **Reviewer (order 231)**: RUN the step's own tests and TRY TO BREAK them: at least one planted fault in the step's code that a test must catch, taken out again (`git diff` proves it). Follow every new or changed function, hook, procedure and setting to ALL its callers and readers. End the review report with two lists: "Ran" (commands and results) and "Read" (files). A review that ran nothing does not count.

## Out of scope

- Totals converted to another currency (D2), the scans of the pages themselves (TUI06S15a), the menu (TUI06S15b).
- Order 139: on GitHub the browser suite runs in three parts, each with a fresh database, and a spec file lands in any of them. A spec of ours needs no row, company, feature switch or saved sign-in that another spec FILE made: it makes its own, and the shared signed-in state of `e2e/journey.ts` is made anew when it is missing or no longer valid. Prove it: the file passes alone on a fresh `erp_e2e`.
- Reviewer (order 143): in every file of `e2e/` this step changed, each `page.`, `locator.` and `expect(locator)` statement is awaited; one without `await` proves nothing and stays green, and no lint sees it. Builder: the same before you report.
