# TS7DS01 · Package @erp/regions: envelope, keys, sign and verify, KRG1 tests and test vector

## Outcome

A new server-only package `packages/regions` (`@erp/regions`) holds the authentication of every later order between the
control plane and a region (design part 31, 2.21; decision 004): Ed25519 key pairs with key ids, an envelope, a signature over
the exact body bytes, and a verifier that refuses each case of design 5.2 with its code, plus `wrong_sender` for design 2.29's
per-region keys. Nothing imports it yet (TS7E); the dependency rules already let `packages/server` and
`packages/server-admin` import it. No migration, UI, tenant data or frozen contract. Sending, the seen-id store,
`readLimited` and `pnpm regions:keygen` are TS7DS02's.

Where this step needs care: the order of checks (size before any parsing, the signature before anything in the body is
trusted); canonical base64url for the signature and for keys; a `Uint8Array` body is verified as given, a string by its UTF-8
bytes (its `length` over the limit is `too_large` first); no message ever carries a value or the text of a caught error.

## Read

- autobuild/steps/TS7D-contract.md sections 1 to 7 and 11: the exact API and rules (they are this brief's interface)
- autobuild/SPEC.md; docs/design/part-31.md lines 516 to 538, 725 to 736 (2.29), 1017 to 1025, 1112 to 1120
- autobuild/steps/ts7d-checks.mjs, subcommands `vector`, `rules`, `krg1` (the gate runs them)
- packages/egress/package.json, packages/print/tsconfig.json, packages/db/src/id.ts; packages/tax/test/imports.test.ts line 1
- .dependency-cruiser.cjs lines 1 to 150; tools/checks/layout.mjs lines 1 to 35; docs/DECISIONS.md, last 5 lines
- conventions to follow, not to import or copy: packages/server/src/workflows/hook-signature.ts;
  packages/server/src/connectors/secret-box.ts lines 1 to 60; packages/egress/src/types.ts lines 50 to 80

## Owns

- packages/regions/** (new): `package.json`, `tsconfig.json`, `src/{envelope,keys,sign,index}.ts`,
  `test/{sign,keys,vector}.test.ts`, `test/vector.json`
- .dependency-cruiser.cjs and tools/checks/layout.mjs: the edits of contract section 1, nothing else
- pnpm-lock.yaml (by `pnpm install`); docs/DECISIONS.md (new lines at the very end); THIRD_PARTY.md only for a rule 14 row

## Do not change

- packages/server/**, packages/server-admin/** (TS7E adds the dependency), other packages, apps/**, e2e/**, root package.json
- vitest.config.ts, biome.json, tools/test/**, tools/accept/**, every file of tools/checks/ but layout.mjs (egress-allow.json is
  TS7DS02's; never touch egress-only.mjs, imports.mjs, index.json, lib.mjs)
- packages/*/test/contract/**, docs/contracts/**, every document but docs/DECISIONS.md, autobuild/**
- No `src/send.ts`, `src/seen.ts`, `src/read.ts` or `scripts/` (TS7DS02).

## Interfaces

- Provides: every name of contract section 2 from `src/envelope.ts`, `src/keys.ts` and `src/sign.ts`, re-exported by
  `src/index.ts`, with the rules of sections 3 to 6. TS7DS02 builds on them unchanged (they are frozen for it); TS7E calls them.
- The header comment of `src/sign.ts` states the receiver duties of contract section 11.
- Test vector: contract section 7. `vector.test.ts`: `verifyEnvelope` of `body` and `header` returns `envelope`;
  `signEnvelope` of `envelope` gives exactly `body` and `header`; plain `crypto.verify` agrees. If a check ever flags the file,
  report BLOCKED; never change a check.
- Tests: `sign.test.ts` every case of 5.2 (changed byte in body and signature, unknown key, kid naming another key, other
  recipient, other sender, skew both ways and smaller, over 1 MiB and over `maxBytes`, a string over the limit by length and one
  over it only in UTF-8 bytes, two signatures, the malformed headers and shapes), the order cases with valid JSON (another
  recipient and a changed byte, stale and a changed byte, a bad shape not signed: `bad_signature`; another recipient under an
  unknown kid: `unknown_key`), the rotated list, the exact skew boundary, a null `tenantId`; `keys.test.ts` every key rule (the
  message has the variable, no part of the value).

Builder rule 14: Ed25519 through Node's built-in `crypto` is the standard; add no npm package (say so in the report); nothing
from n8n. Builder rule 15 (owner 15 December 2026): add under a new heading `## Final build, track TS7D` at the very end of
docs/DECISIONS.md one line each, starting `- TS7DS01:`, with its reason:

1. "reuse existing newId of @erp/db/id instead of port" (no copy of the UUID v7 rule; `regions -> db (/id only)` as blocks,
   runtime and builder have);
2. "reuse existing conventions of packages/server/src/workflows/hook-signature.ts instead of port" (header cap before parsing,
   300 s, refusals with a code and no value; its HMAC code is not imported or copied: design 2.21 needs key pairs, and
   `@erp/regions` may not import `@erp/server`);
3. "reuse existing keyring rules of TENANT_SECRETS_KEYS (secret-box.ts) instead of port" (its parser is private to
   `@erp/server` and reads symmetric base64 keys);
4. "reuse existing Node codecs (Buffer base64url, KeyObject DER loading, Ed25519 sign and verify) instead of port" (the strict
   base64url helpers of packages/server/src/device/key.ts and packages/runtime/src/device/crypto.ts are private or browser-only);
5. `wrong_sender` and `expectFrom` extend the spec's code list for design 2.29's per-region public keys;
6. `tenantId` may be `null` for a region-wide message (design 2.29's `usage` batch spans tenants);
7. the plan lists haiku, sonnet and opus only (Fable reviews wait for the owner, as T08C and T07C): the review design 5.2 gives
   to Fable runs on Opus at high by an agent that did not see the work; the Fable look is owed.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/regions` passes, with the cases above, in under 10 s
- `node autobuild/steps/ts7d-checks.mjs rules` and `node autobuild/steps/ts7d-checks.mjs vector` print `ok`
- `node --import tsx autobuild/steps/ts7d-checks.mjs krg1` prints `KRG1: <n> of <n> …`
- `grep -rl --exclude-dir=node_modules 'test-vector-1:' packages` lists only packages/regions/test/vector.json
- docs/DECISIONS.md ends with the `## Final build, track TS7D` heading and the seven `- TS7DS01:` lines

## Out of scope

- Sending, the seen-id store, `readLimited`, the key command (TS7DS02); routes, the seen-id table, variables (TS7E); body
  encryption; documents (TS7DS04)

## For the reviewer

You are the independent review of design 5.2 (Opus at high in place of Fable, owner 9 and 17 December 2026) and did not see
the work. Your report lists each review item of design 5.2 with a verdict and the test that proves it:
1. signed bytes: prefix plus the exact received bytes, nothing re-serialised before verifying;
2. header parsing: the grammar, the length cap, canonical base64url, two signatures refused;
3. constant-time behaviour: `crypto.verify` is the only signature check, no string comparison of a signature or header, no
   data-dependent early exit besides the kid lookup, and the refusal order of contract section 5 is fixed;
4. key loading: type, curve, canonical base64url, one private entry, repeated kid.
Also check: no error, log or test output carries a key, a value or the body; the vector is independent of `src` and marked a
test vector; the dependency rules allow exactly contract section 1. A duplicate of existing importable code is a MUST finding
(builder rule 15); private or browser-only code followed as a convention is not, when its DECISIONS line says so.
