# TINB2S05 review

## Problems found

1. **Minor (correctness): a blank `name` hid the Instagram `username` in `profileName`.**
   `packages/server/src/inbox/messenger/adapter.ts` took `text(name) ?? text(username)`. An empty
   or whitespace-only `name` is not nullish, so it won over the username. It was then trimmed to
   nothing, and the new identity stayed nameless even though Meta had returned a username.
   Fixed: the name is now the first of `name` and `username` that is not blank.
   Test added in `packages/server/test/inbox/messenger/adapter.test.ts` ("names a new person from
   the Graph's profile…"): `{ name: '  ', username: 'sheena.roofs' }` now gives `sheena.roofs`.

No other problems found.

## What was checked

- **Fixtures against the source.** I diffed `webhook.ts` against the source's `webhook.ts`. The
  logic is unchanged: messages, quick replies, postbacks, reactions, stickers, shares, story
  replies and mentions, standby, deliveries and reads. The changes are renames, `compact` reused
  from WhatsApp, the `policy_enforcement` case moved to `events.ts`, and a per-entry parser added.
  The adapter test keeps the source's expected results. It has 46 cases: 36 of the source's 37
  `it` blocks, plus cases added by the step.
- **The echo app-id rule.** It matches the source line for line:
  - our app id is skipped;
  - our marker with no contradicting app id is skipped;
  - another app's id is `external` (with `META_APP_ID` set, or for the Page inbox ids);
  - otherwise the echo is `unverified`.
  The tests cover a spoofed marker sent with another app's id, and an Instagram echo without an
  app id.
- **The `HUMAN_AGENT` tag.** It is only sent when `sentByHuman` is true and the standard window
  is closed. The bot is never tagged. A window without an end is decided by `window.open`; this
  differs from the source and is recorded in `docs/DECISIONS.md`. It is the safer choice while
  the send job passes `{ open: true, closesAt: null }`.
- **The ingest profile call** (`ingest.ts` `withProfileName`). It runs only when all of these
  hold: the message has no name, the channel has a `connection_id`, the adapter has
  `profileName`, and the identity is new. That last part is one read on
  `inbox_identities`, which finishes before the call.
  - No transaction or advisory lock is held during the call. Step 2's locks come later, in
    `assignIds`.
  - Every error, including `tenantFeatures`, is caught and leaves the name empty. Nothing is
    retried.
  - In the `RecordGone` loop of `ingestStaged`, the identity already exists on later rounds, so
    no second call is made.
  - `profile.test.ts` covers a failing call (500) and a refusal (an unknown person).
- **Tokens.** No token appears in a log or an error. `MetaMessagingCallError` carries only the
  code, and failure messages are catalog text. `send.test.ts` checks that the token is not in the
  outbox, connector_calls or audit rows.
- **Duplicates (MUST).** None found. The WhatsApp `connectorSendFailure` (now with a catalog
  prefix), `ConnectorTransport`, `stageInbound`, `resolveLead`, `GraphId`, `compact`,
  `optionsAsText` and the connector's `RESPONSE`/`HUMAN_AGENT_TAG` are all reused. The test fake
  reuses WhatsApp's `graphTransport`. There is no `connections.ts`.
- **The id model.** The channel's `external_id` is the Page id or the Instagram account id;
  `pageId` and `instagramAccountId` are in the connection's settings. The connector reads
  `pageId` for both kinds.
- **The guard.** It is a pure function with no AI code, and it is unit tested.
- **Text limits.** They come from `CHANNEL_CAPABILITIES` (2,000 and 1,000).
- **Scope and licences.**
  - `THIRD_PARTY.md` has rows for every copied file. The source files carry no copyright notice.
    Nothing was copied from n8n or the SPEC section 4 projects.
  - `docs/DECISIONS.md` has the required reuse line.
  - No frozen contract file changed (`packages/*/test/contract/**` and `docs/contracts/**` are
    untouched).
  - The changes outside Owns are the wiring the report lists: an optional catalog prefix,
    `tenantFeatures` exported, catalog texts, and an optional connector for the test fake. They
    are backward compatible.

## Commands run

- `pnpm test packages/server/test/inbox/messenger packages/server/test/inbox/ingest.test.ts`:
  4 files, 66 tests passed, before my fix. After the fix, `adapter.test.ts` passed (46 tests).
- `pnpm check:no-crm-code`: `no-crm-code ok: 963 files`.
- `pnpm verify`, after the fix: `Test Files 901 passed | 18 skipped`,
  `Tests 32618 passed | 32 skipped`, `verify: ok in 806.5 s`, exit 0. That is under the 900 s
  limit. The builder's first run took 908.5 s, which is machine timing; the new test files take
  about 2 s in total.
