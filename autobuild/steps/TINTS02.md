# TINTS02 · Adapter interface, common code, adapter registry and the fake-vendor harness

## Outcome

One interface every vendor implements and the delivery job calls, built on the platform's
connectors (`autobuild/SPEC.md` Q37.70; `docs/design/part-37.md` M2, section 10):

- `packages/server/src/integrations/adapter.ts`:
  - `AdapterField { key, labelKey, type: 'text'|'email'|'phone'|'number'|'money'|'date'|'dateTime'|'boolean', required? }`;
  - `AdapterObject { key, labelKey, fields: AdapterField[], customTargets?: string /* anchored pattern of extra vendor field names */, match: 'email_or_phone' | 'external_id', parent?: { prefix: string; object: string }, maxCalls: number }`.
    `maxCalls` is the most vendor calls one push of the object makes (its parent's included); the
    vendor steps set each operation's `policy.timeoutMs` so `maxCalls × timeout ≤ 15 s`.
    `parent` is the one way a compound push is described (a deal, opportunity or lead that
    needs its contact or customer first): targets `<prefix>.<field>` belong to the parent object
    and are validated against its fields (TINTS03), the adapter upserts the parent first;
  - `AdapterConnection { id, settings: JsonObject, call(operation, input): Promise<ConnectorCallResult> }`
    and its one factory `adapterConnection(db, actor, { connectionId, features, source:
    'integrations' | 'test', idempotencyKey })`: `call` is `callConnector` with those values
    (never a second HTTP path); the source is a parameter so `integrations.rules.test` (TINTS11)
    records `test`;
  - `PushPayload = Readonly<Record<string, string | number | boolean>>` (the mapped vendor fields);
  - `IntegrationAdapter { key, connector, objects: AdapterObject[], push(conn, object, payload, idempotencyKey, known?: { externalId: string }, options?: { recovering: boolean }): Promise<{ externalId: string; created: boolean }> }`;
    `recovering` is true when the journal row was claimed before (an earlier attempt may have
    created the object without our hearing): only then may an adapter adopt an object it finds
    by a recovery search (a deal by name, an open opportunity or lead), never on a first push;
  - `IntegrationError { code, lasting: boolean, retryAfterSeconds: number | null }` (a class),
    thrown by `push` for every failure. Codes are short and safe: never a vendor's text, a value
    of the record, or a secret.
- `packages/server/src/integrations/common.ts`, ported from the source's
  `connectors/common.ts` and the error half of `http.ts` (`errorForStatus`,
  `retryAfterSeconds`), adapted to `ConnectorCallResult`:
  - `failureOf(result)`: a refusal of `callConnector` (`connection_missing`,
    `connection_disabled`, `connector_off`, `secrets_unavailable`, `invalid_input`, `self_host`,
    a gate code) is lasting; `transient: true`, `http_408`, `http_429` and `http_5xx` are passing;
    other `http_4xx` are lasting with that code;
  - `upsertByEmailOrPhone(conn, ops, payload, known)`: with `known` it updates that id, and when
    the vendor answers `http_404` for it (deleted there, or another account) it goes on as if
    unknown; else it searches by email, then by phone, and reuses a hit only on an exact match,
    else creates; returns `{ externalId, created }`;
  - `splitPrefixed(payload, prefix) → { own, parent }` for objects with a `parent`;
  - `stringify(value)` as the source has it.
- **Normalizers moved, not copied**: `normalizeEmailKey` and `normalizePhoneKey` move from
  `packages/server/src/inbox/leads-resolve.ts` to a neutral module
  `packages/server/src/address-keys.ts`; `leads-resolve.ts` imports and re-exports them, so the
  inbox and its tests are unchanged (design M1: integrations never import the inbox's folder).
- `ConnectorCallResult`'s failure (`packages/server/src/connectors/call.ts`) gains an optional
  `retryAfterSeconds`: read from the cleaned answer's `retry-after` header (seconds or an HTTP
  date, at least 1, capped at 6 hours: the source's `retryAfterSeconds`) for a 429 or 5xx answer.
  Nothing else of `callConnector` changes; its existing tests stay as they are, one case added.
- `packages/server/src/integrations/registry.ts`: `defineAdapter(adapter)` (throws for a
  duplicate key, a connector `getConnector` does not know, a repeated object key, a `parent` that
  names no object of the adapter), `getAdapter(key)`, `adapterForConnector(connectorKey)`,
  `adapters()`; and `packages/server/src/integrations/adapters/index.ts`, which imports the vendor
  files (none yet; TINTS05 to TINTS07 add one line each). Production code reaches the adapters
  only through `adapters/index.ts` (imported by `integrations/jobs.ts` and
  `procedures/integrations.ts` later); tests import that entry too.
- `packages/server/test/integrations/fake-vendors.ts`: the source's `testing/fake-crms.ts`
  machinery (`requestsTo`, `failNext` with status, body and `retry-after`, `seedExisting`,
  `setOffline`, objects kept per vendor) rebuilt as a `TestHandler` routed by the `host` header,
  served by `startTestServer` and reached through `createTestEgress` with `connect` for each
  vendor host (as `packages/server/test/connectors/support.ts` does), installed with
  `setEgressForTests`. The request log is `TestServer.requests` (`packages/egress/src/testing.ts`),
  filtered: no second log. Vendor routes come in TINTS05 to TINTS07; this step proves the
  machinery with a connector and adapter defined only in the test (`defineConnector` in a test
  file, as `call.test.ts` does).

## Port (source: `git clone --depth 1 --branch claude/autobuild https://github.com/Abdes77/customer-support` into a scratch folder outside the repository; commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`)

- Copy and adapt: `packages/integrations/src/connectors/common.ts` (`stringify`), the error and
  retry-after parts of `http.ts`, `testing/fake-crms.ts` (machinery only). Each copied file gets a
  `THIRD_PARTY.md` row: `| <file> | https://github.com/Abdes77/customer-support branch claude/autobuild, packages/integrations/src/<path> | 5e75fe36b576617e6b0c1c77781239d5c18196c1 | owner's own code | <changes> |`
  (every later step uses this row format).
- Drop, because main has it: `http.ts`'s `vendorJson`, `FetchLike`, `joinUrl`, `segment`,
  timeouts and redirect refusal (the gate and `callConnector`), `redactVendorText` and
  `vendorMessage` (no vendor text is kept: codes only), `net/*` (the gate), the source's
  `connectors/registry.ts` (`createConnectorRegistry`, `ConnectorApps`: the platform's
  `defineConnector` registry and `defineAdapter` follow it), `testing/payload.ts`,
  `testing/receiver.ts` and `testing/index.ts` (lead payload and webhook receiver: not ported),
  and the OAuth half of `common.ts` (`tokenRequest`, `OAuthCredentials`, `oauthExpiresSoon`,
  `jwtExpiry`: track TOAU).
- Write at the end of `docs/DECISIONS.md` (one line each):
  `- TINTS02: reuse existing connector registry, callConnector and the outgoing-call gate instead of port of the source's http.ts and net/*`,
  `- TINTS02: reuse existing @erp/egress/testing (startTestServer, createTestEgress, TestServer.requests) instead of port of the source's fetch-injected fakes`,
  `- TINTS02: reuse existing defineConnector registry pattern instead of port of the source's connectors/registry.ts`,
  `- TINTS02: reuse existing normalizeEmailKey and normalizePhoneKey (moved to address-keys.ts) instead of port of the source's sameEmail and samePhone`,
  and one plain line that the OAuth parts of `common.ts` are left to TOAU and `testing/{payload,receiver,index}.ts` are not ported.

## Rules for this step

- Reuse before port (builder rule 15): extend `callConnector`, do not wrap a second HTTP client;
  a duplicate of existing code is a MUST finding for the reviewer. Builder rule 14: vendor SDKs
  (for example `@hubspot/api-client`) cannot be used, every call must pass the gate (check
  `egress-only`); say so in the report. No own AI harness (none is needed). No UI (rule 16);
  `e2e/**` untouched. Quote the wall time of your `pnpm verify` run in the report.

## Read

- `docs/ARCHITECTURE.md` "Outgoing calls and connectors (track T08A)"; `packages/server/src/connectors/{registry,call}.ts`, `types/{slack,index}.ts`
- `packages/server/test/connectors/support.ts`, `call.test.ts` lines 1–120; `packages/egress/src/testing.ts` lines 100–140; `packages/server/src/inbox/leads-resolve.ts` lines 1–90

## Owns

- `packages/server/src/integrations/{adapter,common,registry}.ts`, `packages/server/src/integrations/adapters/index.ts`, `packages/server/src/address-keys.ts`
- `packages/server/src/inbox/leads-resolve.ts` (the move: import and re-export only)
- `packages/server/src/connectors/call.ts` (the `retryAfterSeconds` addition), `packages/server/src/connectors/index.ts` (exports)
- `packages/server/test/integrations/{fake-vendors,common.test,registry.test}.ts`; one case in `packages/server/test/connectors/call.test.ts`
- `THIRD_PARTY.md`, `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file; `packages/egress/**`; the inbox's tests; `e2e/**`.

## Interfaces

- Provides all of the above to TINTS03 to TINTS12; `adapter.ts` is an interface TINT2 relies on
  (`docs/design/part-37.md` section 10).

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/integrations/common.test.ts packages/server/test/integrations/registry.test.ts`
  passes: each failure class (refusal, transient, 408, 429 with `retry-after` in seconds and as a
  date, 5xx, 401, 404, 422) maps as listed; upsert updates a known id, falls back when the known
  id answers 404, reuses an exact email hit, reuses an exact phone hit, ignores a loose hit of
  another address, creates otherwise; `splitPrefixed`; the registry refusals; the fake's
  `failNext`, `setOffline` and recorded requests through the real gate; the source `test` reaches
  the call record
- `pnpm test packages/server/test/connectors/call.test.ts packages/server/test/connectors/leak.test.ts packages/server/test/inbox/leads-resolve.test.ts` passes, with the new `retryAfterSeconds` case; `node tools/checks/egress-only.mjs` and `pnpm check:licences` exit 0

## Out of scope

- The mapping (TINTS03); the vendors (TINTS05 to TINTS07); the jobs (TINTS08, TINTS09).

## For the reviewer

Check `callConnector`'s change reads only the cleaned answer and changes nothing else; the
normalizers moved without a copy; no second HTTP path; codes carry no vendor text. Flag any
duplicate of existing code as a MUST. Always write `autobuild/reports/TINTS02.review.md`, even
with no findings.
