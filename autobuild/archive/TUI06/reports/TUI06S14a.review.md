# TUI06S14a review · Connected accounts on the Connections page

Two problems found and repaired, both in `useOAuthReturn` of `apps/client/src/views/settings/oauth-accounts.tsx`. One open point on the wording of the brief, not changed.

## Found and repaired

1. **Medium: the sentence of `oauth=ok` went away and could change.** It was worked out anew at every render from the statuses. Every "Test", edit or removal reads `['connections']` again, so "Connected to <vendor>" vanished during the read and came back (a page jump, a new announcement in a screen reader), and turned into the neutral sentence once the sign-in was ten minutes old. It is now decided once. Test: "what was said stays while the connections are read again" (failed before the repair).
2. **Low: "Connected to <vendor>" could name a connection nobody signed in to.** A client-credentials connection gets its `connectedAt` by itself at its first token, so with one made in the last ten minutes an `oauth=ok` address named that vendor. Only a connection of the flow `code` counts now. Test: "oauth=ok with client credentials: the neutral sentence" (failed before the repair).

Added without a code change: a test that the button works again when "back" restores the page from the browser's cache (`pageshow`); this was not covered.

`docs/DECISIONS.md` has one line `- TUI06S14a review:`.

## Open, not changed

- A `code` connection whose renewal was refused, with access still ahead, shows "Connected since <day>. Renewed by itself." and under it "Access until <time>". The brief asks for these texts, but the first is not true then: `refresh.ts` never asks again after a refusal of a `code` connection until a new sign-in. Neither the reason nor "Connect again" is offered until the access is over. No connector in main has OAuth, so nobody sees it today; it should be decided before the first one is added.

## Order 330

No form or settings panel in this step. `start` sends `{ connectionId }` only.

## Frozen contract files

None changed by the step or by this review.

## Not verified

- No real vendor was tried, and the account states were not seen in a real browser: no connector has OAuth.
- No full `pnpm verify` (the brief says so for the reviewer). The `Verify:` line in the step's report is the builder's run, from before these repairs.

## Ran

- `pnpm test apps/client/test/connections.test.tsx apps/client/test/oauth-accounts.test.tsx packages/i18n`: 90 passed before, 93 passed after the repairs.
- Six planted faults in `oauth-accounts.tsx`, one at a time, each caught by `oauth-accounts.test.tsx`: any address but `javascript:` opened; the ten minutes ignored; `code` left in the address; statuses read without the feature; the button not working once; the code's text looked up without the list. All taken out: `git diff` of the source holds only the two repairs.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.
- `pnpm test:e2e e2e/connections.spec.ts e2e/data-from-outside.spec.ts`: 3 passed (8.2, 2.3 and 20.2 s); `e2e/connections.spec.ts` is unchanged.
- The plan's greps (no `waitForTimeout`, the words in the test file, `Browser seconds:`, `Verify:`, the `DECISIONS` line): all hold.

## Read

- The step's diff: `oauth-accounts.tsx`, `connections.tsx`, `oauth-accounts.test.tsx`, `e2e/data-from-outside.spec.ts` (every `page` and `expect(locator)` statement of the new leg is awaited), `en.json`, `docs/DECISIONS.md`, the step's report.
- `packages/server/src/connectors/oauth/{start,callback,refresh,store}.ts`, `vendorErrorCode` and `readTokenAnswer` in `flow.ts`, the `oauth` handlers of the connections procedures, `packages/api-contract/src/contract/connections.ts`: every code of `start` has its text; the return codes match the brief (the gate's codes give the general text there); `GATE_CODES` equals `EgressErrorCode` (`packages/egress/src/types.ts`).
- Callers and readers: `useOAuthReturn` and `AccountState` are used by `connections.tsx` only; the other readers of the key `['connections']` (`views/settings/imports/queries.ts`, `imports/ScheduleDrawer.tsx`) use other keys than the statuses. Also `api.ts` (`queryClient`), `page-data.ts` (`loadFresh`), `parts/problem.ts`.
