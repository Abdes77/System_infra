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

**Browser**: one test in `e2e/connections.spec.ts` as an admin of a seeded tenant, with the feature off: `?oauth=failed&code=…` in words, `?oauth=ok` with the neutral sentence, the address cleaned, a reload says nothing.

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
- `apps/client/src/views/settings/connections.tsx`, `apps/client/test/connections.test.tsx`, `e2e/connections.spec.ts`
- Measures: the section `Measures:` at the end of `autobuild/reports/TUI06S01a.md` (badge, table, states); no board, the page stands

## Owns

- `apps/client/src/views/settings/oauth-accounts.tsx` (new), its place in `connections.tsx`; `apps/client/test/oauth-accounts.test.tsx` (new), `apps/client/test/connections.test.tsx`
- One test in `e2e/connections.spec.ts`; `connectors:oauth.*` in `en.json`, `ar-XB.json`

## Do not change

- `packages/blocks/src/blocks/form/`, `packages/blocks/src/blocks/detail/`, `apps/client/src/views/shell.tsx`,
  `packages/ui/src/layout/`, `packages/ui/src/styles.css`, the design packs: other tracks own them.
- No contract, server procedure, permission rule, feature key, migration, frozen test or check. The plan's `protect`
  list restores such files and fails the attempt.
- `apps/client/src/router.tsx`, sign-in code, `tools/seed`, the standing tests of `e2e/connections.spec.ts`.

## Done when

- `oauth-accounts.test.tsx` proves each state of point 1, one failing status among several, each refusal of `start`, each text of points 3 and 4, an unknown code (general, not printed), `oauth=ok` with an old, a fresh and no `connectedAt`, a cleaned address with other parameters kept.
- With `connectors.oauth` off: no `oauth.*` call, no state, no button; a failure in words; `oauth=ok` gives the neutral sentence.
- An address that `start` answers and that is not `https:` is not opened.
- `e2e/connections.spec.ts` passes whole; `Browser seconds:` of the new test is at most 5.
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
- Reviewer: run the plan's checks and the tests of the files you changed; no full `pnpm verify` (this replaces that sentence of your prompt; chain C, difference 8).

## Out of scope

- A connector with OAuth, disconnecting without deleting a connection (no procedure), whether an account can renew itself (D6, a finding), the staff limits (TUI06S14b).
