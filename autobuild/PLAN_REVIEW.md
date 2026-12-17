# Plan review of track TS7D

Round 1, 17 December 2026. Three read-only critics, each on `opus` at `high` (Fable reviews wait for the owner,
autobuild/CHAIN.md, "Fable reviews wait for the owner"): completeness and architecture, step design, and model, effort and
cost. The orchestrator merged their findings into one list (A to Y); the planning agent applied them to `plan.json`, the four
briefs, the new shared contract `autobuild/steps/TS7D-contract.md` and the gate probe `autobuild/steps/ts7d-checks.mjs`, then
re-ran the probe against its scratch reference implementation.

## Applied

- A. `plan.models` is haiku, sonnet, opus (no Fable; as T08C, T07C, TPERF). TS7DS01 writes the DECISIONS line. `max_attempts` stays 4.
- B. A dropped review blocks closing. The `why` of TS7DS01 and TS7DS02 says so; `ts7d-checks.mjs accept` (gate of TS7DS03) fails
  unless `autobuild/reports/TS7DS01.review.md` and `TS7DS02.review.md` (where `ab.mjs` writes reviews) exist and are not
  empty. The orchestrator then runs one more fresh opus/high reviewer on the final diff, or the track closes as not finished.
- C. TS7DS03: a failure inside a run suite or a missing review report is `STATUS: BLOCKED` naming the suite and reading.
- D. TS7DS04 review stays opus/high; its `why` cites the owner rule of 17 December 2026 and the real reason (the THREAT_MODEL
  controls and HOWTO rotation must match the code).
- E. TS7DS01 "For the reviewer": the four review items of design 5.2 (signed bytes, header parsing, constant-time behaviour, key
  loading) each with a verdict and its proving test; plus no value in errors, the vector independent of `src`, the dependency
  rules, no duplicate of existing code.
- F. "Where this step needs care" under the Outcome of TS7DS01 and TS7DS02.
- G. `VerifyOptions.expectFrom`, checked after the recipient (both after the signature), new code `wrong_sender`; DECISIONS line;
  `krg1` cases (wrong sender, recipient before sender, wrong sender with a changed byte is `bad_signature`, `expectFrom`
  not a key id is a `TypeError`); TS7DS04 documents the per-region keys of design 2.29 and the sentence "A region's public key
  never goes into `CONTROL_PLANE_PUBLIC_KEYS`".
- H. `krg1` order cases with valid JSON (another recipient plus a changed byte, stale plus a changed byte, a bad shape not signed:
  `bad_signature`; another recipient under an unknown kid: `unknown_key`) and the string-length rule (over the limit by
  length; within by length but over in UTF-8 bytes).
- I. `readLimited(body, maxBytes)` exported from `src/read.ts` (TS7DS02), used by `sendEnvelope`; DECISIONS line on the three
  private copies in `@erp/server` (not importable; refactoring them is outside the track, CHAIN rule 7).
- J. Receiver duties (read at most `maxBytes + 1` bytes, `expectFrom` with the sender's list, ids kept `2 × maxSkewSeconds`, the
  id recorded in the same transaction) in contract section 11, the header comments of `sign.ts` and `seen.ts`, and the
  THREAT_MODEL section; the docs probe checks the words.
- K. `http:` only for a loopback host; `http://example.test/` and `http://10.0.0.1/` are `invalid_url` in the probe and tests.
- L. A signed body over 1 MiB throws `RegionMessageError('too_large')` before any request (chosen over a result reason: like a
  malformed envelope it is the caller's mistake); the probe proves the listener receives nothing. `signEnvelope` never caps;
  the probe's 1 MiB case signs with `node:crypto` and checks `signEnvelope` accepts a large body; every probe run is wrapped so a
  throw ends as a listed problem.
- M. `checkSend`: exactly one request for `/ok` and `/busy`; 307 with `reason: 'redirect'` and empty body; `/stall` (head plus
  bytes, then nothing) ends `timeout` within 3 s; `/big` is `too_large` with empty body; a 401 with a body; `timeoutMs` 0,
  60001 and 1.5 reject with `RangeError`; each call is raced against 5 s so a hanging send fails instead of hanging the gate.
- N. `checkKeygen`: stderr holds no 16-character piece of the private key; `--kid Bad!`, `--size 9` and a bare `--kid` exit 2
  with empty stdout.
- O. `krg1` reads `vector.json` through `src` (verify returns the envelope, sign gives exactly body and header); `checkVector`
  asserts the fixed fields (eu, na, tenant, `2026-12-17T12:00:00.000Z`, a nested object, a non-ASCII letter).
- P. `checkDocs` parses the THREAT_MODEL table (at least eight rows, every backticked proof an existing file) and requires the
  four numbered rotation lines in order (new public key added first, old one removed last).
- Q. The acceptance budget: 16,180 s + 20 s = 16,200 s of 16,200 s. The 20 s entry stays. Closing rule, in the TS7DS03 brief and
  its DECISIONS line: if at the merge of main main's sum plus 20 exceeds 16,200, the `regions-messages` entry is removed (the
  tests still run inside `pnpm verify`, and KRG1 stays proven by the `krg1` probe), recorded in docs/DECISIONS.md and told to the
  chain session; no limit is ever raised or shortened.
- R. DECISIONS line for the nullable `tenantId` (region-wide messages, design 2.29's `usage`); the ARCHITECTURE row names it.
- S. `checkAccept` compares tools/accept/suites.json with its version at the first commit `autobuild: plan for erp-final-TS7D`
  and fails on any difference but the new last entry (`checkAllow` does the same for the other allow entries).
- T. Protect lists: TS7DS01 protects tools/checks/{egress-only,egress-allow,imports,lib}, index.json, tools/accept,
  vitest.config.ts, biome.json, root package.json, packages/server, packages/server-admin; TS7DS02 protects the TS7DS01 files,
  packages/regions/package.json, the dependency and layout files, tools/checks/{egress-only,imports,lib}, index.json,
  tools/accept, vitest.config.ts, biome.json (not egress-allow.json or root package.json, which it must change).
- U. TS7DS02 tests follow docs/HOWTO.md "Write a test that runs beside the whole suite" and call `server.closeAllConnections()`
  before `server.close()` in `afterAll`.
- V. Hand-edited JSON: the keys and values in the given order, then `pnpm exec biome format --write <file>` (contract section 1).
- W. TS7DS03 DECISIONS line: nothing imports `@erp/regions`, so K3 to K7 cannot change; main's readings stand.
- X. KPI_LOG KRG1 row takes `<n>` from the probe and carries no seconds.
- Y. This file.

The interface moved out of the briefs into `autobuild/steps/TS7D-contract.md` (sections 1 to 11), which TS7DS01, TS7DS02 and
TS7DS04 read, so the briefs stay short and the two build steps cannot drift apart.

## Rejected

- `max_attempts` 3: autobuild/CHAIN.md, "A track session, step by step", step 3, sets 4.
- Lowering the TS7DS04 review below opus/high: the owner's rule for this track (17 December 2026) is "Reviews on Opus at high,
  never Fable".

## Warnings of `node autobuild/ab.mjs validate`

- No step of kind `harden`: the security pass is the independent opus/high review of TS7DS01 (design 5.2's four items, each
  with a verdict and a test) plus the planner-written `krg1` probe (60 cases), which runs at the gates of TS7DS01, TS7DS02 and
  TS7DS03; the package has no route, table or tenant data to harden yet (TS7E).
- The last step is `docs`, not `accept`: autobuild/CHAIN.md, step 3, orders the acceptance run first and the documents last.

## Probe against the scratch reference implementation

`krg1 --seen`: 60 of 60; `krg1` (no store): 59 of 59; `send`: ok; `keygen`: ok (through a temporary root script, reverted);
`vector`: ok on a generated vector, and refuses one whose body lost the nested object and the non-ASCII letter; `rules`: ok on
a temporary scaffold with the contract's dependency edits (reverted). Mutations caught: no size check, no recipient check,
JSON parsed before the signature, recipient checked before the signature, no sender check, `http:` to any host, an unbounded
answer read, no 1 MiB send cap, a timeout that stops at the head. `accept`, `allow` and `docs` fail as expected before
their files exist.
