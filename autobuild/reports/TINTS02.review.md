# TINTS02 review

## Problems found

1. **Duplicate of existing code (MUST, fixed).** `packages/server/test/integrations/fake-vendors.ts`
   `addConnection` wrote its own `insert into tenant.integration_connections` with a hand-built
   box owner and sealing (`boxOwner`, `hostOf`, `sealSecrets`, `commitChange`). That copies what
   the connector store's `createConnection` already does, with its checks. Every vendor step
   (TINTS05 to TINTS07) will use this helper, so a column change would break it or let it drift
   from the store.
   Change: `addConnection` now calls `createConnection` with the connector's own feature. For
   `status: 'disabled'` it then calls `updateConnection`. The signature is unchanged.
   Test: a new case in `registry.test.ts` ("refusals are lasting") adds a disabled connection
   through the helper. It shows that a push through it is the lasting `connection_disabled` and
   that no request reaches the fake. Before this change, no test covered `connection_disabled`
   through the real path, or the helper's `status` option.

## Checked, no change needed

- `callConnector`: the only change is the optional `retryAfterSeconds` field. It is read from
  `res`, which is the answer after `cleanResponse`, and only for a transient status (429 or 5xx).
  The field is added only when the header has a value, so every earlier result has the same
  shape. The parsing matches the source's `retryAfterSeconds` (1 s to 6 h, seconds or an HTTP
  date). The new `call.test.ts` case covers seconds, 0 raised to 1, the 6 h cap, a date, a
  missing header, a header that is not a time, and a 404 that sends the header.
- The normalizers were moved, not copied. `address-keys.ts` holds the only definitions.
  `leads-resolve.ts` imports them and re-exports them. A test checks that the inbox and the new
  module export the same function. The inbox tests were not changed.
- There is no second HTTP path. `adapterConnection.call` is `callConnector` with the connection,
  features, source and idempotency key bound. `egress-only` passes.
- Failure codes carry no vendor text. `IntegrationError` messages hold only the code. The
  integration test checks that the vendor's error text never appears in the error.
- `failureOf`:
  - Refusals and gate codes are lasting.
  - `transient` failures, 408, 429 and 5xx are passing, and only passing failures keep the wait.
  - Other 4xx codes are lasting.
  - `callConnector` marks only `timeout`, `connect_failed` and `dns_failed` as transient, so no
    refusal can become passing by mistake.
- `upsertByEmailOrPhone`:
  - It follows the brief: update a known id; on 404, go on as if the id were unknown; search by
    email, then by phone; reuse only an exact match; otherwise create.
  - The worst case is 4 calls.
  - Comparing a value that does not normalize by its trimmed text is cautious. It is recorded in
    DECISIONS.
- Registry:
  - All four refusals from the brief are present.
  - The two extra refusals (a second adapter for one connector, an invalid key) are recorded as
    deviations.
  - `adapters/index.ts` is the reading entry.
- `stringify` is the same as the source.
- The three `THIRD_PARTY.md` rows use the brief's format.
- The five DECISIONS lines from the brief are present.
- Nothing was copied from n8n or from the projects in SPEC section 4.
- No frozen contract file was changed. `packages/egress/**`, `e2e/**` and the inbox tests were
  not touched.
- No UI was added and no AI harness was written.

## Commands run

- `pnpm test packages/server/test/integrations/common.test.ts packages/server/test/integrations/registry.test.ts`
  passed (32 tests, after the fix).
- `pnpm test packages/server/test/connectors/call.test.ts packages/server/test/connectors/leak.test.ts packages/server/test/inbox/leads-resolve.test.ts`
  passed. This ran together with the two files above: 77 tests in total.
- `node tools/checks/egress-only.mjs` exited 0, and `pnpm check:licences` exited 0.
- `pnpm verify` exited 0 in 753 s, after the fix (891 files and 32483 tests passed).
