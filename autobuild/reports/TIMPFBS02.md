STATUS: DONE

# TIMPFBS02: Attack cases first

`packages/server/test/isolation/kept-files.test.ts` holds 197 tests: 187 red because the parts are not built, 10 green (case 59 and `importers:`).
The four modules under `packages/server/src/kept-files/` hold the types and signatures of design 4.2. Every function body is only the contract stub `throw new Error('kept-files: not built (TIMPFBS0x)')`. The plan asks for these stubs; they are not finished work.

## Done when
- `node autobuild/steps/timpfb-checks.mjs cases red 60 61a 61b 62 63 75 76 77a 77b 78 79 80`: `(197 tests): ok`, exit 0.
- Every row of the table has a test with that result: counts per label below.
- `node autobuild/steps/timpfb-checks.mjs neighbours`: 52 files, 2516 tests passed, `neighbours (48 isolation files): ok`, exit 0 (250 s).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0. Check was run again after the DECISIONS line.
- `node autobuild/steps/timpfb-checks.mjs scope`: `scope: ok`, exit 0 (`world.ts` +32/-0, `types.ts` +6/-0, `DECISIONS.md` +1/-0).
- The lines `Rule 14:`, `Red cases:` and `World:` follow. The full verify was not run, as the brief says.

Rule 14: no new library and no copied file; no registry search, since the step is tests of platform-specific code. Reused: `createTestEgress`, `startTestServer` and the certificate of `packages/egress/src/testing`; `formsOf`/`foundIn` of `test/connectors/needles.ts` for the search in case 80; `createWorld`, `asTableOwner`, `fingerprint`, `leaksOf`, `callAs`; the real object store and scanner with counted calls. New is one small `https` server for endless bodies, which `startTestServer` cannot send, after the pattern of `vendor-http.test.ts`.

Red cases:

| Label | Tests | Turned green by |
| --- | --- | --- |
| 60 | 10 | TIMPFBS04 |
| 61a | 1 | TIMPFBS03 |
| 61b | 2 | TIMPFBS04 (one of them also calls `scanKept` of TIMPFBS03) |
| 62 | 34 | TIMPFBS05 |
| 63 | 1 | TIMPFBS05 |
| 75 | 18 | TIMPFBS03 |
| 76 | 3 | TIMPFBS03 |
| 77a | 5 | TIMPFBS04 |
| 77b | 4 | TIMPFBS03 |
| 78 | 35 | TIMPFBS05 |
| 79 | 4 | TIMPFBS05 (the HTML page test also calls `keepBytes` of TIMPFBS03) |
| 80 | 70 | TIMPFBS05 |

Green now: 59 (9 tests), `importers:` (1 test).

World: `keptFileId` in `TenantIds`, in the world's ids and in `ownIds`: a clean `intake_file` of the owner that no record holds, inserted with `asTableOwner`, its bytes written with `objectStore()`. It is no swapped K1 input. `isolation-inputs/files.ts` is unchanged.

## Can the cases go green?
The tests are frozen for the next steps, so they were tried against a throwaway implementation written after the design. It is not in the tree; the stubs were put back before the checks above ran.
- All 197 tests passed with it.
- 19 single faults were planted in it, one at a time (an owner check removed, `>=` for `>`, a redirect followed, the gate's error passed on, a header added and so on). 17 were caught by the case meant for them.
- 2 were not caught: a host compared by its ending, and the user-name check removed. The gate behind `fetchLink` refuses both itself, with the same answer and 0 lookups, so these tests cannot tell them apart. The reviewer of TIMPFBS05 should read those two comparisons in the code.

Deviations:
- "A held file" in 77b is an attachment a record holds, the only held state the product can make. For case 60, held and detached rows are of kind `intake_file`, so that the record is the only thing wrong with them.
- Case 80, an error of the gate that is no `EgressError`: the test accepts a refusal or a new error, because the design names only what it must not hold. It asserts that the gate was called, that the answer is no file, and that the error is not the gate's own. TIMPFBS05's brief asks for a new error, which passes.
- Both choices have one line in `docs/DECISIONS.md`.
- The parameters of the stubs start with `_` because nothing uses them yet; the types are those of the design.

Skipped: none.
