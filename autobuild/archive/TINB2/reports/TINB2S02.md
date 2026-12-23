STATUS: DONE

# TINB2S02 · Feature keys, catalog and the Meta shared code

## Done when

- `pnpm verify` exits 0 within 900 s:
  `pnpm verify` → `verify: pnpm typecheck ok in 59.2 s`, `pnpm lint ok in 3.8 s`, `pnpm check ok in 52.5 s`,
  `pnpm test ok in 848.9 s`, `verify: ok in 849.0 s` (exit 0). A one-line hardening of `graphUrl` (query
  values may not hold `{{`) and its test assertion were added while that run was in its test phase; after it
  `pnpm typecheck` (exit 0), `pnpm lint` (exit 0), `pnpm check` (exit 0; `literal-text ok`, `env-example ok:
  121 variables declared`, `feature-keys ok: 41 feature keys`, `licences ok`) and the tests below were run again.
  Note: the whole run at 849 s is close to the 900 s limit; the new tests add about 10 ms of it.
- `pnpm test packages/server/test/inbox/meta/meta.test.ts packages/config/test/loader packages/config/test/templates`
  → `Test Files 5 passed (5)`, `Tests 53 passed (53)`; with `packages/api-contract/test/contract.test.ts`
  added: `Test Files 6 passed (6)`, `Tests 67 passed (67)`. `meta.test.ts` holds **24 cases** (verbose run:
  `Tests 24 passed (24)`), each 0–3 ms; the file takes about 10 ms of tests (2.2 s with import and transform).
- `.env.example` holds the three `META_*` lines: `META_APP_ID=`, `META_APP_SECRET=`, `META_WEBHOOK_VERIFY_TOKEN=`,
  each with a comment (no Meta app in `docs/ACCOUNTS.md`; without `META_APP_SECRET` every Meta POST is refused).

## What was built

- `packages/config/src/features.ts`: `inbox.whatsapp`, `inbox.meta`, `inbox.widget` after `inbox.test` (off
  unless granted).
- `packages/server/src/inbox/locales/en.json` (namespace `inbox`): the kind names were already there; added
  `error.inbox_window_closed` (with the template hint, beside the existing `error.window_closed`),
  `inbox_template_not_approved`, `inbox_template_params` (`{expected}`, `{given}`), `inbox_connection_invalid`,
  `inbox_account_unproven`, `inbox_media_refused`, `inbox_media_too_large` (`{max}` MB), `inbox_widget_refused`,
  `inbox_widget_limited`, `widget.greeting`, `message.attachmentNotStored`.
- `packages/server/src/inbox/meta/signature.ts`: the GET handshake (verify token compared in constant time,
  an empty token refuses every handshake), `X-Hub-Signature-256` over the exact bytes (string or bytes) with
  `sha256=` prefix, fixed shape, 32-byte `timingSafeEqual`; an empty secret refuses every POST;
  `metaWebhookSecretsFromEnv`.
- `errors.ts`: `classifyGraphError`, `regainAccessSeconds`, `usageHeaderOf`, `graphFailureKind`
  (`connection_revoked` / `window_closed` / `passing` / `lasting`), `graphFailure` (judges a received answer).
- `media.ts`: `cleanMimeType` (on `normalizeContentType`), `MediaInfo`, `declaredBytes`, `checkDeclaredSize`
  against `MAX_ATTACHMENT_BYTES` (25 MiB), `mediaTypeOf`.
- `graph.ts`: `DEFAULT_GRAPH_API_VERSION = 'v27.0'`, `graphUrl`, `graphRequest`, `messagesRequest`,
  `mediaInfoRequest`, `templatesListRequest`, `secretPlaceholder`, `readGraphAnswer`. Pure builders of
  `EgressRequest`: no fetch, no client, no retry; the token only as `Bearer {{secret:<name>}}` in the header.
- `THIRD_PARTY.md`: 5 rows (the four source files and the test). `docs/DECISIONS.md`: the reuse line the brief
  asks for and five more. `docs/HUMAN_TODO.md`: 9.TINB2-1, check the Graph API version.

Rule 14/15 search: nothing generic to search for on npm. The code is the owner's port (source at
`/tmp/claude-0/s/303743912175/scratchpad/src/cs`, commit 5e75fe36). Reused from main: `callConnector` and the
gate (no client ported), `ConnectorInputError`, `normalizeContentType` (`files/detect.ts`),
`MAX_ATTACHMENT_BYTES`, `WebhookRequest`/`WebhookVerification` of `inbox/channels/contract.ts`.

## Deviations

- `packages/api-contract/test/contract.test.ts` (not in Owns, not frozen): its feature-keys test lists every key
  in FEATURES in its title and body, so the three new keys were added there. Without that the test fails. This
  only extends the expected list; nothing was loosened. The test's name changes as it did for earlier keys.
- `safeEqual` hashes both strings with SHA-256 and compares the digests. The source instead compared a buffer
  with itself when the lengths differed. Neither the time nor an early return now depends on the length.
- The source's `GraphApiError` class became the plain `GraphFailure` value. `callConnector` does the call and
  returns results rather than throwing, so this module only judges the answer. `readGraphAnswer` treats a 2xx
  answer of the wrong shape as a lasting failure (`meta_unexpected` / `meta_unreadable`).
- No `index.ts` barrel: later steps import the four modules directly.
- Note for TINB2S03/TINB2S04: today `callConnector` returns only `http_<status>` for an error answer, without
  the body. `graphFailure` needs the body to see Meta's error code, so the connector or its call will have to
  pass the error body or the Graph code through. That is the connector step's work, not changed here.

Skipped:
- The Graph API version cannot be checked against Meta's changelog from this machine. `docs/HUMAN_TODO.md`
  item 9.TINB2-1: "Check the Graph API version `v27.0` in `packages/server/src/inbox/meta/graph.ts` against
  Meta's changelog".

UI deferred: none (this step builds no screen).

Reviewer note: per the brief, the review of the signature, handshake and error classes is done on Opus at high,
and a line is owed in `autobuild/FABLE_OWED.md` with this step's commits. Writing it is the reviewer's or
orchestrator's job after commit; this builder does not write under `autobuild/` except this report.
