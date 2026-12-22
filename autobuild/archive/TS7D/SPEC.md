# Spec of track TS7D: signed messages between the control plane and the regions

Part 31 of `docs/plan/BUILD_ORDER.md` (groups that wait for a trigger), work group S7, North
American part, of `docs/plan/ROADMAP.md`. The design is `docs/design/part-31.md`, section 2.21
(and 4.2, 5.2). Step ids `TS7DS01` to `TS7DS04`. No migration, no online step. Branch
`claude/final-build-ts7d`.

Words: an *envelope* is one message `{ v, id, from, to, kind, tenantId, issuedAt, body }`; the
*control plane* signs orders to the regions; a *region* signs what it sends back.

## Where the track starts

Needs nothing that is not merged: `main` holds the MVP, T00, TCI and T01C. The package stands
alone: no database, no other package of the repository but `@erp/db`'s `newId()` (or a copy of
its rule: time-ordered UUID v7), Node's `crypto` and `fetch`. Nothing in the platform calls it
until TS7E. The repository has no `packages/regions`; the dependency rules are in
`docs/ARCHITECTURE.md` section 2 and enforced by `tools/checks/imports.mjs` and the
dependency-cruiser configuration.

## Requirements

- **Q31.20 Package.** `packages/regions` (`@erp/regions`) with the files of design 4.2, listed in
  the workspace, typed, linted, and allowed by the dependency rules to be imported by
  `packages/server` and `packages/server-admin`; it imports no package of the repository except
  `@erp/db` for `newId`.
- **Q31.21 Keys.** `generateKeyPair({ kid })` (Ed25519), `loadPrivateKey(text)` (`<kid>:<base64url
  PKCS#8 DER>`), `loadPublicKeys(text)` (`<kid>:<base64url SPKI DER>`, comma-separated). A key id
  is `[a-z0-9-]{1,32}`; a malformed value throws `RegionKeyError` naming the variable, never its
  value. `pnpm regions:keygen [--kid <id>]` prints one pair and stores nothing.
- **Q31.22 Sign and verify.** `signEnvelope(envelope, privateKey)` returns `{ body, headers }`: the
  exact JSON body and `x-erp-region-signature: v1;kid=<kid>;sig=<base64url>` over
  `"erp-region-v1\n" + body`. `verifyEnvelope(rawBody, header, publicKeys, { expectTo, now?,
  maxSkewSeconds = 300, maxBytes = 1048576 })` returns the parsed envelope or throws
  `RegionMessageError` with `code` one of `malformed`, `too_large`, `unknown_key`,
  `bad_signature`, `stale`, `wrong_recipient`. The size is checked before parsing; the signature
  before anything in the body is trusted.
- **Q31.23 Send and replay.** `sendEnvelope(url, envelope, privateKey, { timeoutMs = 10000 })`: one
  POST with `content-type: application/json`; returns `{ ok, status, body }` and does not throw for
  an HTTP answer; a network failure or timeout returns `{ ok: false, status: 0 }` with a clean
  reason (no URL query, no key). `SeenStore` (`seen(id): Promise<boolean>`) and `MemorySeenStore`.
- **Q31.24 Proof.** KRG1: `packages/regions/test/` refuses every case of design 5.2 with its code,
  accepts a rotated key list, and checks a fixed vector (key pair, body, signature) committed in
  `packages/regions/test/vector.json`.
- **Q31.25 Documents.** Added lines only: `docs/ARCHITECTURE.md` (section 1: the package; section
  2: who may import it), `docs/HOWTO.md` ("Make and rotate the region signing keys"),
  `docs/THREAT_MODEL.md` (forged or replayed orders between the control plane and a region).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KRG1 tampering and replay refused | 100 % of the cases of design 5.2 | `pnpm test packages/regions` |
| K1, K2 | 0 leaks; 100 % (nothing changes) | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing.

## Frozen clauses changed

None.

## Out of scope

- Who sends what, the routes that receive, the seen-id table: TS7E.
- Encryption of the body (the transport is HTTPS; the body carries no secret).

## Decisions taken by default

- Ed25519 with key ids and several public keys, not a shared secret (design 2.21).
- The signature covers the exact body bytes with a fixed prefix; the timestamp and recipient are
  inside the signed body.
- Replay protection is the receiver's store; the package gives the interface.
- No retries in `sendEnvelope`; the caller schedules them.

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TS7DS01 | Envelope, keys, sign and verify | build | `packages/regions` with `envelope.ts`, `keys.ts`, `sign.ts`, `index.ts`; workspace and dependency rules; `test/sign.test.ts` (every refusal), `test/vector.json`. Proven by `pnpm test packages/regions`, `pnpm check` | opus, high | fable, high | Q31.20 to Q31.22, Q31.24 |
| TS7DS02 | Send, seen store, key command | build | `send.ts`, `seen.ts`, `scripts/keygen.ts` (`regions:keygen`); `test/send.test.ts` against a local HTTP listener (timeout, error answer, clean reasons). Proven by those tests | sonnet, high | opus, medium | Q31.21, Q31.23 |
| TS7DS03 | Acceptance: run and record | accept | The commands of "A track is finished when" (`autobuild/CHAIN.md`) and the KPI table through `pnpm accept:run` with the suite `regions-messages` added to `tools/accept/suites.json` | sonnet, medium | none | all |
| TS7DS04 | Documents | docs | The added lines of Q31.25 | sonnet, medium | sonnet, medium | Q31.25 |

Order: TS7DS01, TS7DS02, TS7DS03, TS7DS04.
