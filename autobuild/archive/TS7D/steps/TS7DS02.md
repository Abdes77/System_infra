# TS7DS02 · sendEnvelope, the seen-id store, readLimited and pnpm regions:keygen

## Outcome

`@erp/regions` can send a signed envelope (one POST, never a throw for an HTTP answer, a clean result on a network failure
or timeout), reads a bounded stream with `readLimited` (for the sender now and TS7E's receiving route later), gives receivers
the replay interface `SeenStore` with a memory store for tests, and `pnpm regions:keygen [--kid <id>]` prints one fresh
Ed25519 pair and stores nothing (design part 31, 2.21 and 4.2; spec Q31.21, Q31.23). Retries are the caller's (TS7E). The
signing code of TS7DS01 is reviewed and frozen: build on it.

Where this step needs care: the timeout must also cover reading the answer stream (an answer that sends its head and then
stalls ends as `timeout`); the answer's body is cancelled on a 3xx and when it is over the cap; `seen()` is atomic for two
concurrent calls with one id; `http:` only for a loopback host; nothing is sent for a body over 1 MiB.

## Read

- autobuild/steps/TS7D-contract.md sections 1, 2, 8 to 11 (the exact API and rules: this brief's interface)
- packages/regions/src/index.ts, src/sign.ts, src/keys.ts (the API you build on), packages/regions/tsconfig.json
- autobuild/steps/ts7d-checks.mjs, subcommands `send`, `keygen`, `allow`, `krg1 --seen`, `rules --s02` (the gate runs them)
- tools/checks/egress-allow.json (the pdf.ts and report.ts entries); tools/checks/egress-only.mjs lines 1 to 14
- tools/push/keys.mjs; root package.json, the line of `i18n:test-language`
- packages/server/src/adapters/push.ts lines 285 to 310; packages/server/src/workflows/hooks.ts lines 225 to 251 (readLimited)
- docs/HOWTO.md section "Write a test that runs beside the whole suite"; docs/DECISIONS.md, the TS7D section at its end

## Owns

- packages/regions/src/send.ts, src/seen.ts, src/read.ts (new), src/index.ts (re-exports), scripts/keygen.ts (new),
  tsconfig.json (`include` `["src", "test", "scripts"]`), test/send.test.ts, test/seen.test.ts, test/read.test.ts,
  test/keygen.test.ts (new)
- root package.json: the script `regions:keygen` only; tools/checks/egress-allow.json: the one entry of contract section 8
  (contract section 1 says how to edit and format it); docs/DECISIONS.md: new lines at the very end

## Do not change

- packages/regions/src/{envelope,keys,sign}.ts, test/{sign,keys,vector}.test.ts, test/vector.json, packages/regions/package.json
  (reviewed in TS7DS01; the gate puts them back and fails)
- .dependency-cruiser.cjs, tools/checks/{layout,egress-only,imports,lib}.mjs, tools/checks/index.json, tools/accept/**,
  vitest.config.ts, biome.json; every other package, apps/**, e2e/**, every document but docs/DECISIONS.md, autobuild/**

## Interfaces

- Consumes `signEnvelope`, `RegionMessageError`, `DEFAULT_MAX_BYTES`, `generateKeyPair` and the types of TS7DS01.
- Provides `sendEnvelope`, `SendResult`, `SendReason`, the three constants, `readLimited`, `SeenStore`, `MemorySeenStore`
  (contract section 2) with the rules of sections 8 to 10; `src/seen.ts`'s header comment states the store duty of section 11.
- Tests (each file starts with `// @vitest-environment node`, each case under 5 s, the whole package under 15 s; follow the
  HOWTO section named above; one listener per file on `127.0.0.1` port 0, and `afterAll` calls `server.closeAllConnections()`
  before `server.close()`): `send.test.ts` 200 (one POST, `content-type: application/json`, a body and header `verifyEnvelope`
  accepts with `expectFrom`), 401 and 503 with bodies (no throw, exactly one request each), no answer and an answer that stalls
  after its head with `timeoutMs` 200 (`timeout`), a closed port (`network`), a 307 (`redirect`, target never called), an answer
  over the cap (`too_large`), a body over 1 MiB (throws `too_large`, the listener receives nothing), `timeoutMs` 0 and 60001
  (`RangeError`), the invalid URLs including `http://example.test/`; every non-ok result checked with `JSON.stringify` to hold
  neither the query (`?token=…`) nor any part of the private key. `seen.test.ts`: the replay case of 5.2 (a verified envelope's
  id: `false`, then `true`) and two concurrent calls. `read.test.ts`: exactly the limit, one byte over (`null`), no body.
  `keygen.test.ts`: the pure part (lines, default kid with a fixed date, bad kid, unknown argument, the pair loads with
  `loadPrivateKey` and `loadPublicKeys` and signs and verifies).

Builder rule 14: `fetch`, `AbortSignal.timeout`, web streams and `node:crypto` are Node built-ins; add no npm package; say so in
the report; nothing from n8n. Builder rule 15: add under the TS7D heading at the very end of docs/DECISIONS.md, each starting
`- TS7DS02:` with its reason:

1. "reuse existing outgoing-call convention of the platform's own services (fetch with AbortSignal.timeout and redirect
   'manual' as push.ts, an entry in tools/checks/egress-allow.json as pdf.ts and report.ts) instead of port"; not
   `@erp/egress`: it is the gate for hosts a tenant's configuration chooses and by design refuses what region calls need
   (`http:` of the loopback stand-in: `scheme`; `localhost`: `host_blocked`; a host under `APP_DOMAIN`: `self_host`; any port
   but 443), and `@erp/regions` would have to be allowed to import it;
2. "reuse existing readLimited rule of packages/server/src/workflows/hooks.ts (at most one byte past the limit, null when
   larger) instead of port": the three copies on main (server/src/adapters/pdf.ts, adapters/fx.ts, workflows/hooks.ts) are
   private to `@erp/server`, which `@erp/regions` may not import, so this one is no duplicate in breach of rule 15; replacing
   those three with it is outside this track (CHAIN rule 7);
3. "reuse existing shape of pnpm push:keys (tools/push/keys.mjs) instead of port";
4. no seen-id store exists on main to reuse (the workflow hook receipts are tenant rows); no retry is built (`@erp/jobs`
   schedules them in TS7E); a body over 1 MiB throws `too_large` before sending, as a malformed envelope throws.

## Done when

- `pnpm verify` exits 0
- `time pnpm test packages/regions` passes in under 15 s wall clock
- `node --import tsx autobuild/steps/ts7d-checks.mjs send` and `node autobuild/steps/ts7d-checks.mjs keygen` print `ok`
- `node --import tsx autobuild/steps/ts7d-checks.mjs krg1 --seen` prints `KRG1: <n> of <n> …`
- `node autobuild/steps/ts7d-checks.mjs rules --s02`, `… allow` and `… vector` print `ok`
- docs/DECISIONS.md has the four `- TS7DS02:` lines at its end

## Out of scope

- Who sends what and when, receiving routes, the seen-id table, environment variables, retries (TS7E)
- Any change to signing or verifying (TS7DS01, frozen); documents but DECISIONS.md (TS7DS04)

## For the reviewer

Check that a result or thrown error can never carry the URL's query, a credential or the private key; that a redirect is not
followed and its body is cancelled; that the one timeout covers reading the answer; that `http:` is loopback only; that nothing
is sent for an oversize body; that `seen()` is atomic; that keygen stores nothing and prints the key only on stdout; and that
the allow entry's reason is true. A duplicate of existing importable code is a MUST finding (builder rule 15).
