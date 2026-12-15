STATUS: DONE

# TINBS10: test channel and POST /api/inbox/hooks/test

## Done when

- `pnpm verify` exits 0. Ran in full: `verify: ok`, `Test Files 677 passed | 15 skipped (692)`, `Tests 25603 passed | 24 skipped (25627)`, `EXIT 0`.
- `pnpm test packages/server/test/inbox/hooks-test.test.ts packages/server/test/inbox/channels/test-channel.test.ts` passes: `Test Files 2 passed (2)`, `Tests 27 passed (27)`. It passed again after the database reset described below, run together with the records plan test: `Test Files 3 passed (3)`, `Tests 45 passed (45)`.
- `pnpm kpi:k1 --gate` passes. Ran in the background on the final code: `K1: 0 leaks (1163 cases, 0 failed; tenant tables covered 47 of 47; tenant procedures covered 88 of 88; tenant jobs covered 18 of 18)`, `EXIT 0`.

## What was built

- `packages/server/src/inbox/channels/test/webhook.ts`: the wire format, plus `signTestWebhook`, `buildTestWebhookRequest` and `verifyTestWebhook`. The signature is HMAC-SHA256 over `<timestamp>.<body>`. The window is 300 s on both sides, and the comparison uses `timingSafeEqual` on buffers of equal length.
- `packages/server/src/inbox/channels/test/adapter.ts`: `createTestChannelAdapter` with `verify`, `parse`, `send`, `sendTyping`, `markRead` and `fetchAttachment`. The secret is the channel's own, passed in `ChannelContext.credentials.secret` and at least 16 characters long. The parser reads messages (sender id, display name, `email` and `phone`), reactions, statuses and signals. `testChannelAdapter` is the registered adapter (it sends to `testChannelTransport`, in memory). It is registered in `channels/registry.ts`.
- `packages/server/src/inbox/signals.ts`: `applyStatuses(db, channelId, statuses)`. Each status is one `commitChange` over `applyDeliveryStatus`. A status that changes nothing is rolled back, so it writes no audit row or event. The function returns counts per outcome.
- `packages/server/src/routes/inbox-hooks.ts` and its line in `routes/index.ts`. The route works in this order:
  - The body is limited to 1 MiB (`413`). It is read as bytes and kept only if it is valid UTF-8.
  - The account is read from the unproven body only to call `inbox_route_find('test', account)`. Then the route opens `getTenantDb`, reads the channel row and opens its secret box.
  - The signature is checked. When the account, the channel or the secret is unknown, a fixed dummy secret is checked instead. All of these answer the same `401`.
  - After the signature is proven, a channel that is not `active`, a tenant that is not active, or a tenant without `inbox.core` and `inbox.test` also answers `401`.
  - The body is parsed (`400` if unreadable). Messages are staged with `stageInbound`, statuses are applied, and the route answers `204`. It answers `503` with `retry-after` for a status that arrived while a send was under way.
- Tests:
  - `packages/server/test/inbox/channels/test-channel.test.ts`: the source's `adapter.test.ts`, plus the edges of the time window, a change outside ASCII, a short or missing secret, the email and phone keys, and the registration.
  - `packages/server/test/inbox/hooks-test.test.ts`:
    - `413`.
    - The same `401` for a bad signature, a changed body, an old or future timestamp, a missing signature, an unknown account, a body with no account, a body that is not JSON or not UTF-8, and tenant B's secret on tenant A's account. Each also shows that nothing is written: staged rows, audit and outbox are unchanged.
    - `401` for a tenant without `inbox.test` and for a paused channel.
    - `204` and a staged message on any host. Only the account's own tenant is touched.
    - A repeated delivery is staged once, with one audit row.
    - `400` for a body that cannot be read.
    - The walking skeleton: a signed webhook, then `runJobsUntilIdle`, then the stored message, conversation and lead records, then a member's reply with their own store, then `runJobsUntilIdle`, then the part recorded by `testChannelTransport` (key `inbox.send:<id>:0`) and the message `sent`.
    - Statuses only move forward: delivered, then sent stays delivered, then read stays read against delivered, failed and sent. A no-op or an unknown id writes nothing. A status during a send answers `503`.
- `THIRD_PARTY.md`: six rows (the four source files and the two tests). `docs/DECISIONS.md`: three TINBS10 lines.

## Deviations

- The adapter takes its secret per call, from the channel context, not once at construction as in the source. This is the platform's contract shape (design 11; secrets are opened just in time). A missing or short secret is `rejected` (`no_secret`) instead of a thrown error.
- The secret's name in the box is `secret`. TINBS11's create for kind `test` should require it (recorded in DECISIONS).
- The route needs `inbox.core` as well as `inbox.test`, and an active tenant. `inbox.core` is the key of the ingest job that writes the records.
- Two answers are outside the brief's list of `413`/`401`/`204`:
  - `400` for a proven but unreadable body, as in the source.
  - `503` with `retry-after: 5` when `applyDeliveryStatus` answers `retry` (TINBS18's decision: a status arriving during a send is redelivered by the provider). Recorded in DECISIONS.
- The source's signals (`human_reply`, `revoked`) are parsed, but the route does not apply them. TINB2 adds signals beside `signals.ts`.
- `testAccountIdFor` was not ported, because a test channel's account id is chosen when the channel is created (TINBS11).
- Environment, not code: the first full `pnpm verify` failed only in `packages/records/test/index-plan-statements.test.ts` ("a walk at the first size is one statement"). That file is untouched by this step, and it also failed when run alone.
  - Cause: the local `erp_test` database had built up about 50,000 test tenants from earlier runs (`prune-test-tenants` closes them but does not delete them). With those statistics the planner picked `record_index_pkey` over `record_index_v_num_idx`.
  - Fix: I dropped the local `erp_test` database and recreated it with `pnpm db:setup` and `pnpm db:migrate --target test`, the same fresh state CI uses. The test then passed, and so did the full `pnpm verify` above.
  - That test will start failing again on a machine whose test database keeps growing.

## Skipped

- None. No live check: the test channel has no provider.

## Use of existing code (rules 14 and 15)

- Ported from the owner's repository (`Abdes77/customer-support`, branch `claude/autobuild`, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`, local copy at `/home/user/abdes77/customer-support`):
  - `packages/channels/test/src/{adapter,webhook,adapter.test}.ts`
  - `packages/pipeline/src/ingest/webhook.ts`
  - `packages/pipeline/src/ingest/signals.ts`, the `applyStatuses` part only
- HMAC uses `node:crypto`. Nothing generic needed a registry search.

## UI deferred (rule 16)

- No screen was in scope. The test-channel console is TINBS11's row in `autobuild/SPEC.md`.
