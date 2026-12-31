Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

# TUI06S14a · Connected accounts on the Connections page

## Outcome

Connected accounts on `/settings/connections` (`autobuild/SPEC.md` QU06.18, QU06.19). Only the calls `oauth.status` and `oauth.start`, the state of the account and its buttons need the feature `connectors.oauth`: without it none of them is made or shown and the list looks as today. Reading and cleaning `oauth` and `code` and showing the texts (point 3) never depends on it.
No connector in main has OAuth yet: everything is built and tested against a stand-in (fake API answers), and no account state appears until a connector declares it. `connectors.oauth` is **not** switched on in the seed.

1. **State** per connection, from `connections.oauth.status` (one call each, side by side; a failure shows in its own row and does not hide the list; `oauth: false` shows nothing):
   - flow `code`, not connected: "Not connected" and "Connect with <vendor>" (the connector's name): `oauth.start { connectionId }`, then `window.location.assign(url)`; the button says "Opening …" and works once; only an `https:` address is opened;
   - connected: "Connected since <day>. Renewed by itself."; `expiresAt` is **not** shown as an end; only when `refreshFailedAt` is set: "Access until <time>" while it is ahead;
   - lost (`refreshFailedAt` set and access over, or `connected: false` after a `connectedAt`): "The connection to <vendor> was lost", the reason of `refreshFailedCode` in words, "Connect again";
   - flow `client_credentials`: its state in words, never a button.
2. **Refusals of `start`** (`connectionId`): `oauth_not_configured` "{{product}} has not set this up yet" (the product's name as other texts get it), `connection_disabled`, `connector_off`, `oauth_off`, `oauth_flow`, `secrets_unavailable`, `oauth_state_limit` ("Too many sign-ins were started. Wait ten minutes."), general.
3. **Coming back** to `/settings/connections?oauth=ok` or `?oauth=failed&code=<code>`, for **everyone the page lets in, whatever the feature**: the page reads the address itself (the route in `router.tsx` stays), takes `oauth` and `code` out with `history.replaceState` (other parameters stay; a reload says nothing twice) and shows the text. With `connectors.oauth` it reads the statuses again; without it no OAuth call is made and `oauth=ok` gives the neutral sentence. Anybody can write that address:
   - `oauth=ok`: "Connected to <vendor>" only when a status has `connected: true` and a `connectedAt` of the last ten minutes; else "The sign-in is finished. The state of your connections is shown below.";
   - `oauth=failed`: a text for `oauth_not_signed_in`, `oauth_wrong_user`, `oauth_no_grant`, `tenant_locked`, `connector_off`, `oauth_state_invalid`, `oauth_bad_code`, `oauth_off`, `oauth_not_configured`, `connection_missing`, `connection_disabled`, `secrets_unavailable`, `oauth_vendor_error`, `oauth_error`, `oauth_access_denied` ("You did not allow the access"); the general one for every other; the code is never printed.
4. `refreshFailedCode`: texts for `oauth_no_refresh_token`, `oauth_refresh_failed`, `oauth_bad_answer`, `oauth_not_connected`, `oauth_refresh_busy`, `oauth_not_configured`, `secrets_unavailable`, the gate's codes as one text ("<vendor> could not be reached"); check them against `packages/server/src/connectors/oauth/`.
All of it in a file beside the page (`oauth-accounts.tsx` with `useOAuthReturn`, `AccountState`), one small place in `connections.tsx`. **No sign-in or permission rule changes**: the server decides everything, the page only shows it.

**Browser**: the last leg of the one test of `e2e/data-from-outside.spec.ts` (TUI06S11, S13), with the feature off: `/settings/connections?oauth=failed&code=…` says the failure in words, the address is cleaned, a reload says nothing; the state with the message is scanned once. `oauth=ok` and every other state are component tests. `e2e/connections.spec.ts` stays as it is and must pass.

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

- `autobuild/SPEC.md` section 2 (10), QU06.18, QU06.19; `packages/api-contract/src/contract/connections.ts` (`oauth`); `packages/server/src/connectors/oauth/{start,callback,flow,store,refresh}.ts`
- `apps/client/src/views/settings/connections.tsx`, `apps/client/test/connections.test.tsx`, `e2e/connections.spec.ts`, `e2e/data-from-outside.spec.ts`, `e2e/journey.ts`
- Measures: the section `Measures:` at the end of `autobuild/reports/TUI06S01a.md` (badge, table, states); no board, the page stands

## Owns

- `apps/client/src/views/settings/oauth-accounts.tsx` (new), its place in `connections.tsx`; `apps/client/test/oauth-accounts.test.tsx` (new), `apps/client/test/connections.test.tsx`
- Your leg in `e2e/data-from-outside.spec.ts`; `connectors:oauth.*` in `en.json`, `ar-XB.json`

## Do not change

- `packages/blocks/src/blocks/form/`, `packages/blocks/src/blocks/detail/`, `apps/client/src/views/shell.tsx`,
  `packages/ui/src/layout/`, `packages/ui/src/styles.css`, the design packs: other tracks own them.
- No contract, server procedure, permission rule, feature key, migration, frozen test or check. The plan's `protect`
  list restores such files and fails the attempt.
- `apps/client/src/router.tsx`, sign-in code, `tools/seed`, `e2e/connections.spec.ts`, the other legs of the journey.

## Done when

- `oauth-accounts.test.tsx` proves each state of point 1, one failing status among several, each refusal of `start`, each text of points 3 and 4, an unknown code (general, not printed), `oauth=ok` with an old, a fresh and no `connectedAt`, a cleaned address with other parameters kept.
- With `connectors.oauth` off: no `oauth.*` call, no state, no button; a failure in words; `oauth=ok` gives the neutral sentence.
- An address that `start` answers and that is not `https:` is not opened.
- `e2e/connections.spec.ts` passes unchanged and `e2e/data-from-outside.spec.ts` whole; `Browser seconds:` (what your leg adds) is at most 3.
- The report says plainly that no real vendor was tried.
- The plan's checks and one full `pnpm verify` exit 0; the report has the `Verify:` line; `docs/DECISIONS.md` your `- TUI06S14a:` lines.

## Working notes

- `pg_ctlcluster 16 main start` before anything that needs the database. Narrow tests first; then one full
  `pnpm verify` in the background to its end (1,100 to 1,800 s here; the gate does not repeat it) and the report line
  `Verify: exit 0 in <seconds> s`. Never a raised limit, a skip, a retry or a loosened test: repair the cause.
- Search the code before writing a generic helper and say in the report what you searched (RULES 14).
- Every choice you make gets one line `- TUI06S14a: ...` at the end of `docs/DECISIONS.md`. No git. Under `autobuild/` you
  write only `autobuild/reports/TUI06S14a.md` (first line `STATUS: DONE`).
- Browser test: one Playwright suite at a time (`pnpm test:e2e <file>`), never `playwright install`; wait for states,
  never for a time. Names from `unique()`; what the test made is removed at its end. Measure the seconds the new tests
  add (Playwright's own times, not the start of the stack) and write `Browser seconds: <number>` at the start of a line.
- This step may add **3 s** to the browser suite and no more; the whole track has 60 (`autobuild/SPEC.md` section 4). Measure the test's own time before and after your change. Over it: fewer page loads, data through the API, no wait for a time. A scan is never dropped and an existing test never shortened; if it still does not fit, end `STATUS: BLOCKED` with the numbers.
- Reviewer: run the plan's checks and the tests of the files you changed; no full `pnpm verify` (this replaces that sentence of your prompt; chain C, difference 8).
- Before the full `pnpm verify`, and before a time-limit failure is called "load" (orders 165, 166): with no test run or server active, rebuild the
  LOCAL test database (drop the local `erp_test`, `pnpm db:setup`, `pnpm db:migrate`); it grows with every run and slows the tests. The report says how
  long verify took after it (without a rebuild: 2,033 to 2,123 s here). Do not start verify when it would run across midnight UTC: `packages/db/test/registry/sealed-path.test.ts` 5b fails then.
- Every promise in test code is awaited or returned (main's lint refuses others); the rule is never silenced.
- A procedure whose last name is `bind`, `valueOf`, `toString` or `toJSON` is never sent by the oRPC client (`api.x.bind()` looks like success): none of ours may be called so.
- Every `@erp/ui` part a lazy page uses lands in the first load today; chain A repairs it (`packages/ui/package.json` stays untouched). When you use a part that no
  page used before, name it in the report with the bytes `pnpm kpi:k6` shows for it (copy `autobuild/kpi.json` before and put it back after).
- `DialogContent` and `Switch` of `@erp/ui` are repaired for right-to-left (TUI01's commit 651779442 is in this branch): a dialog needs no `rtl:translate-x-1/2` of its own.
- **The `Verify:` line comes only from this step's own run**: its files are named after the step (`verify-<step id>.log`, `.done`), the `.done` file is deleted before the start and read only after
  the log ends with `verify: ok in ... s`. A scratch folder is shared with earlier steps and holds their old files (S03's first report quoted the run of the step before). Never copy a file from there into the tree unless you wrote it in this step. You wait for the end of verify yourself: when you end, it is killed.
- Learned in S03's review: a dialog stays open while its call runs, so that a refusal is seen; it never stays on "Loading…" after a refusal; after each change the list is read again.
- First load (order 213): every page and heavy part stays behind a lazy import. After the last change run `pnpm kpi:k6` once, put `autobuild/kpi.json` back, and write `First load: <kB> kB` in the report (main 3dc414200: 331.47 kB, limit 350).
- **Reviewer (order 231)**: RUN the step's own tests and TRY TO BREAK them: at least one planted fault in the step's code that a test must catch, taken out again (`git diff` proves it). Follow every new or changed function, hook, procedure and setting to ALL its callers and readers. End the review report with two lists: "Ran" (commands and results) and "Read" (files). A review that ran nothing does not count.
- Shared since S06b, not to be written again: `views/settings/parts/controls.ts` (`usePhone`, the classes of a native select and of a table's head) and the names of a country and a currency in `parts/countries.ts`.
- **Reviewer (order 330), for every form or settings panel of this step**: RUN these two and write the result. (1) Open it for a NEW thing and save without touching anything optional: is what it sends exactly what the server would do by itself without the form (no empty limit, no `null` or `false` in place of the server's default)? (2) Open it for an EXISTING thing and save untouched: nothing is written, no default over a stored value, no empty text over a limit. (3) On the server side: a missing or empty limit, switch or option is not read as "no limit". A test whose expectation holds such a fault is itself wrong. Builder: the same before you report.

## Out of scope

- A connector with OAuth, disconnecting without deleting a connection (no procedure), whether an account can renew itself (D6, a finding).
- Order 139: on GitHub the browser suite runs in three parts, each with a fresh database, and a spec file lands in any of them. A spec of ours needs no row, company, feature switch or saved sign-in that another spec FILE made: it makes its own, and the shared signed-in state of `e2e/journey.ts` is made anew when it is missing or no longer valid. Prove it: the file passes alone on a fresh `erp_e2e`.
- Reviewer (order 143): in every file of `e2e/` this step changed, each `page.`, `locator.` and `expect(locator)` statement is awaited; one without `await` proves nothing and stays green, and no lint sees it. Builder: the same before you report.
