# TINBS10 review: test channel and POST /api/inbox/hooks/test

No changes needed.

I worked out my findings before reading `autobuild/reports/TINBS10.md`. The step changed no frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`).

## What was checked

**Mapping to the tenant (`packages/server/src/routes/inbox-hooks.ts`)**
- The tenant id comes only from `platform_api.inbox_route_find('test', account)`. That is a security-definer lookup on `platform.inbox_routes`.
- The account is read from the unproven body for that call and for nothing else. It is capped at 200 characters, and U+0000 is refused.
- The channel row is then read through `getTenantDb(route.tenantId)`. It must have kind `test` and match the account's `external_id`. Its box is opened with `openChannelSecrets`, which is bound to the tenant, the channel id, the kind, the external id and the settings.
- No other tenant data is read, and nothing is written, before the signature is proven.
- `tenant_runtime` (status and features) and the channel's `status` are checked only after the proof. On failure they answer the same `401`.

**Unknown account versus bad signature**
- Every refusal goes through the same `errorResponse('UNAUTHENTICATED')`, so status and body are the same. This covers:
  - an unknown account, a missing channel, a missing, short or unopenable secret
  - a body that is not JSON, not UTF-8 or names no account
  - a bad, stale or future signature
  - another tenant's secret
- In each case the HMAC is checked, against a fixed dummy secret when there is no channel secret.
- Signing with the dummy secret (it is in the source) is refused, because `channel === null || channel.secret === null` is checked after `verify`.
- The test compares the answer bodies with each other.

**Signature (`packages/server/src/inbox/channels/test/webhook.ts`)**
- HMAC-SHA256 over `<timestamp>.<body>`. The timestamp must be 1 to 12 digits.
- The window is enforced on both sides with `Math.abs(skew) > 300`, and both edges are tested.
- The comparison uses `timingSafeEqual` on buffers of equal length; a signature of a different length is refused before comparing.
- This matches the source at commit `5e75fe36…`.

**Exact bytes**
- The body is read with `arrayBuffer()` under `hono/body-limit` at 1 MiB (`413`), with a second length check.
- It is decoded with `TextDecoder({ fatal: true, ignoreBOM: true })`, so valid UTF-8 encodes back to exactly the received bytes before it is hashed. A body that is not valid UTF-8 is treated as unknown (`401`).
- Both JSON parses read the same text, so duplicate `accountId` keys resolve the same way in the lookup and in the parse.

**After the proof**
- An unreadable body answers `400`.
- An item naming another account answers `400`, as a defensive check: the adapter always stamps the body's `accountId`.
- Messages are staged with `stageInbound` (once per provider id).
- Statuses go through `signals.ts`: one `commitChange` per status over `applyDeliveryStatus`, scoped to that channel's outbound messages. A no-op is rolled back, with no audit row or event.
- `503` with `retry-after` when a send is under way. Both the `400` and the `503` are recorded in DECISIONS.
- Nothing of the body or the secret is logged; the error log uses `scrubError`.

**Tests**
- `hooks-test.test.ts` covers every case the brief lists:
  - `413`
  - `401` for a bad signature, an old or future timestamp, an unknown account, another tenant's secret, a paused channel and a missing `inbox.test`, each with a snapshot showing nothing was written in either tenant
  - `204` with the staged payload, including email and phone
  - a repeated delivery staged once, with one audit row
  - statuses only moving forward, with the event count checked
  - the walking skeleton end to end: webhook, jobs, records, the member's reply, jobs, the test transport, `sent`
- `test-channel.test.ts` ports the source's `adapter.test.ts`.
- No test is weakened, and no frozen file or earlier step's test was changed.

**Ports and licences**
- `THIRD_PARTY.md` has six rows with the source URL, branch, commit and the licence "owner's own code".
- Nothing is copied from n8n or from the projects in SPEC section 4.

## Minor observations, not changed

- **Timing (low):** an unknown account skips the tenant channel read and the AES open that a known account does. The status, the body and the order of the checks are the same, as the brief asks. Only the latency could hint that an account id exists, and test account ids are not secret. Making the work equal would mean a fake tenant query, which I judged not worth adding.
- **Test title (cosmetic):** the `400` test is titled "...or naming another account in its events", but it only exercises an unreadable body (empty `events`). The other-account branch cannot be reached through the adapter.

## Commands run

- `pnpm test packages/server/test/inbox/hooks-test.test.ts packages/server/test/inbox/channels/test-channel.test.ts`: 2 files, 27 tests passed.
- `pnpm verify`: `Test Files 677 passed | 15 skipped (692)`, `verify: ok`, exit 0.
- `pnpm kpi:k1 --gate` (in the background): `K1: 0 leaks (1163 cases, 0 failed; tenant tables covered 47 of 47; tenant procedures covered 88 of 88; tenant jobs covered 18 of 18)`, exit 0.

## Other

- As the brief asks, I appended the TINBS10 row to `autobuild/FABLE_OWED.md`.
