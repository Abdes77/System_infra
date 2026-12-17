STATUS: DONE

# TINTS02: adapter interface, common code, adapter registry and the fake-vendor harness

## Done when

- `pnpm verify` exits 0. Full run: `verify: pnpm test ok in 749.3 s`, `verify: ok in 749.4 s`, `rc=0 wall=750s`.
  The wall time was **750 s (12.5 min)**. The suite as a whole took that long; the new tests are a few seconds of it. An earlier run failed `pnpm lint` on formatting in my new files and an assignment inside an expression in `fake-vendors.ts`. I fixed both and ran it again.
- `pnpm test packages/server/test/integrations/common.test.ts packages/server/test/integrations/registry.test.ts` gives `Test Files 2 passed (2)`, `Tests 32 passed (32)`. What the tests cover:
  - **Failure classes** (`common.test.ts` "failureOf" with `callConnector` results; `registry.test.ts` with real answers through the gate):
    - Refusals are lasting: `connection_missing`, `connection_disabled`, `connector_off`, `secrets_unavailable`, `invalid_input`, `self_host`, and gate codes. `connector_off` and `connection_missing` are also checked through the gate.
    - Transient gate failures are passing: `timeout`, `connect_failed`, `dns_failed`.
    - `http_408` is passing.
    - `http_429` is passing and carries the retry-after value, both from seconds (120) and from an HTTP date (58 to 61 s), through the real gate.
    - 5xx is passing.
    - 401, 404 and 422 (also 400, 403, 409, 410) are lasting with that code.
    - The error's code and message hold no vendor text.
  - **Upsert**:
    - updates a known id;
    - falls back to the search when the known id answers 404;
    - reuses an exact email hit (case and spaces ignored);
    - reuses an exact phone hit;
    - ignores a loose hit of another email or number;
    - creates otherwise;
    - a hit that lists no addresses counts only when the search is exact;
    - failures of search, update and create are thrown, and a create without an id is the passing `invalid_answer`.
  - **`splitPrefixed`** and `stringify`.
  - **The normalizers moved without a copy**: the inbox's exports are the same functions (`toBe`).
  - **Registry refusals**: duplicate key, unknown connector, a connector another adapter already uses, repeated object key, a parent that names a missing object, an invalid key. Lookups go through `adapters/index.ts`.
  - **The fake through the real gate**:
    - `failNext` is used once;
    - `setOffline` gives `connect_failed` (passing) and records no request;
    - `requestsTo` filters `TestServer.requests` by host and path, with the bearer injected by the gate and the idempotency key;
    - `seedExisting` and `objects` work.
  - **Call source**: `integrations` and `test` both reach `tenant.connector_calls.source`.
- `pnpm test packages/server/test/connectors/call.test.ts packages/server/test/connectors/leak.test.ts packages/server/test/inbox/leads-resolve.test.ts` gives `Test Files 3 passed (3)`, `Tests 45 passed (45)`. It includes the new case "reads retry-after of a 429 or 5xx answer (seconds or a date, 1 s to 6 h), never of a 404". That case needed one small server path, `/v1/retry/<status>?after=`, added to the test's `reply`.
- `node tools/checks/egress-only.mjs` prints `egress-only ok: 1931 files read, 630 server files checked …` (exit 0).
- `pnpm check:licences` prints `licences ok: 770 packages` (exit 0).

## What was built

- `packages/server/src/integrations/adapter.ts`:
  - the types `AdapterField`, `AdapterObject` (with `parent` and `maxCalls`), `AdapterConnection`, `PushPayload` and `IntegrationAdapter` (with `known` and `options.recovering`);
  - the class `IntegrationError(code, { lasting, retryAfterSeconds })`;
  - the factory `adapterConnection(db, actor, { connectionId, features, source, idempotencyKey })`. Its `call` is `callConnector` with those values bound.
- `packages/server/src/integrations/common.ts`: `failureOf`, `outputOf`, `stringify`, `splitPrefixed`, and `upsertByEmailOrPhone(conn, ops, payload, known)`. Its `EmailOrPhoneOps` names:
  - the email field and the phone fields;
  - `exactSearch`;
  - `search`, `hits`, `create`, `update` and `createdId`.
- `packages/server/src/integrations/registry.ts` provides `defineAdapter`, `getAdapter`, `adapterForConnector` and `adapters`. `packages/server/src/integrations/adapters/index.ts` is the one entry; it has no vendor imports yet.
- `packages/server/src/address-keys.ts` now holds `normalizeEmailKey` and `normalizePhoneKey`. `inbox/leads-resolve.ts` imports and re-exports them; the inbox tests are unchanged.
- `connectors/call.ts`:
  - The failure result gains an optional `retryAfterSeconds`. It is read from the cleaned answer's `retry-after`, only for 429 or 5xx, and is at least 1 s and at most 6 h.
  - It is added only when present, so the existing results look the same.
  - `retryAfterSeconds` is exported through `connectors/index.ts`. Nothing else in `callConnector` changed.
- `packages/server/test/integrations/fake-vendors.ts` provides `startFakeVendors(extra)`:
  - one `startTestServer` handler routed by the `host` header;
  - the real gate (`createTestEgress` with `connect`, `setEgressForTests`);
  - `requestsTo`, `failNext` (status, body, headers, `retryAfter`), `seedExisting`, `objects`, `setOffline`, `reset` and `close`;
  - the helpers `json`, `bodyOf` and `addConnection`;
  - an empty `ROUTES` table that TINTS05 to TINTS07 fill.
- `docs/DECISIONS.md` has the five lines the brief named and three more (see Deviations). `THIRD_PARTY.md` has three rows in the brief's format.

## Reuse and search (rules 14 and 15)

- Reused, not ported:
  - `defineConnector`, `callConnector` and the gate, instead of the source's `http.ts` and `net/*`;
  - `@erp/egress/testing`, instead of the source's fakes that inject `fetch`;
  - the registry pattern, instead of the source's `connectors/registry.ts`;
  - the moved normalizers, instead of `sameEmail` and `samePhone`.
- Ported from the source (commit 5e75fe36): `stringify`, `errorForStatus` (as `failureOf`), `retryAfterSeconds`, and the machinery of `fake-crms.ts`. `upsertByEmailOrPhone` generalizes the email-then-phone exact-match lookup in the source's `housecall-pro.ts` and `jobber.ts`.
- Not ported:
  - the OAuth half of `common.ts` (left to track TOAU);
  - `vendorJson`, `FetchLike`, `joinUrl`, `segment`, `redactVendorText`, `vendorMessage`;
  - `testing/payload.ts`, `testing/receiver.ts` and `testing/index.ts`.
- No npm search was needed: nothing generic was built, and the source plus the platform covered it.
- Vendor SDKs such as `@hubspot/api-client` cannot be used: every call must pass the gate, and the `egress-only` check bans other HTTP clients.
- No AI harness and no UI. `e2e/**` was not touched.

## Deviations

- `retryAfterSeconds` (the header parsing) lives in `connectors/call.ts`, not `integrations/common.ts`. `callConnector` reads it from the cleaned answer, and the connectors must not import the integrations. `failureOf` carries the value on.
- `adapterConnection` is async: it reads the connection's settings once. A missing connection throws the lasting `IntegrationError('connection_missing')`, the same code `callConnector` gives.
- Two refusals were added to `defineAdapter` beyond the brief's list:
  - a second adapter for the same connector, so `adapterForConnector` is never ambiguous;
  - an invalid adapter key (same pattern as connector keys).
- Exact matching uses the normalized key, or the trimmed text when a value does not normalize (for example a phone number with no country code). Two such spellings never match, so the step creates a new object rather than updating the wrong person. This is recorded in DECISIONS.
- `setOffline` points the gate at a closed port, which gives `connect_failed`, instead of the source's thrown fetch error. An offline vendor therefore records no requests. This is recorded in DECISIONS.
- `call.test.ts`: besides the new case, the test's `reply` has one extra path (`/v1/retry/<status>`) that returns the `retry-after` the case asks for. No existing case changed.

## Skipped

- None. No live check applies; every call runs against the local fake through the real gate.

## UI deferred

- None. This step has no screen.
