STATUS: DONE

TADTS03b · The account a request acts on, and the conformance test

`src/account-of.ts` with its line in `src/index.ts`; `test/account-of.test.ts`, `test/support.ts`, `test/conformance.test.ts`, `test/toy/**`; four lines in `docs/DECISIONS.md`.

Verify: exit 0 in 1326 s

(`pnpm verify` in the background by the brief's script, first run, nothing edited meanwhile; 1400 test files and 51076 tests passed, 0 failed, 46 skipped. No test failed, so the chain rule about a failing test outside the package, CHAIN_E difference 12, was not needed and `autobuild/FINDINGS.md` has no new row.)

## Done when

1. `test/account-of.test.ts` has at least twelve tampered requests that throw.
   - `pnpm test packages/ads-wire-tiktok` -> `Test Files 18 passed (18)`, `Tests 638 passed (638)`. More than sixty tampered requests throw, each with its reason checked: among them a repeated JSON key (either order, as bytes, escaped, nested, inside a query value), a repeated query key, and an id in query and body that differ. No message repeats an id or text of the request.
2. `test/conformance.test.ts` passes with all 28 names open and fails where it should.
   - With `--reporter=default` it prints the table and `KAD14 0/28 0.0 %`.
   - Toys that make it fail: without a fixture (each kind), without a note, with a secret in the body, with a wrong `account`, whose `parse` throws; a lead hook that accepts a wrong signature (accepts all, compares half, takes capitals, signs the decoded text). More than twenty other faults of an operation are tested too. Two good toy operations and a good toy hook pass.
   - The registration for real members was tried once by hand and undone: with `createAd` and `leadHook` replaced by the toys and out of `OPEN`, the conformance test passed unchanged and printed `KAD14 2/28 7.1 %`; with two names out of `OPEN` and nothing built it failed for both.
   - The slowest case took 0.4 s (limit 5 s).
3. The gate's commands exit 0.
   - `pnpm --filter @erp/ads-wire-tiktok typecheck` -> clean; `pnpm exec biome check packages/ads-wire-tiktok` -> `No fixes applied`.
   - `node tools/verify.mjs --only typecheck` -> `ok in 1.0 s`; `--only lint` -> `ok in 3.6 s`; `--only check` -> `ok in 69.4 s`. Full verify: see above.
   - Beyond the brief: a one-off `tsc` over the package's tests was clean.
4. The headings are below.

Not confirmed: none. This step states no new fact about TikTok, so `docs/HUMAN_TODO.md` has no new line.

For the chain session:
- `pnpm test` run by an agent hides the output of passing tests (vitest's own reporter for agents). To see the KAD14 table: `pnpm test packages/ads-wire-tiktok --reporter=default`. TADTS14 and TADTS15 need this.
- `accountOf` accepts only requests written as `get` and `post` of `src/request.ts` write them. An operation that writes its own URL or body, or sends `bc_id` or `library_id` on a path of an advertiser, throws there.
- `accountOf` of a transfer is the Business Center; nothing here compares the credited account with the tenant (TADTS13 says the same).
- The conformance test fixes `effect` by name: `list*`, `get*`, `find*`, `read*` and `videoState` are `read`, all others `change`. Only `listAccounts` may name another account than `ctx.accountId`.
- `accountOfNotBuilt` in `src/not-built.ts` is no longer used outside its test. It is outside this step's paths; TADTS14 deletes the file.

Rule 14: no search was made. Repeated JSON keys are found with the platform's own `JSON.parse` and `JSON.stringify`, comparison is vitest's `toStrictEqual`, the toy signature uses the installed `@noble/hashes`. The small random generator with a fixed seed (mulberry32, a few lines) is written in the test. No file was copied; `THIRD_PARTY.md` is unchanged.

Deviations:
- `accountOf` is stricter than the brief: it refuses every request not written exactly as this package writes it, a `bc_id` or `library_id` beside an advertiser, an account named only deeper inside, and an account on the two paths that name none (DECISIONS).
- A fixture may give the query as an object `query` beside `url` (DECISIONS).
- The conformance test also checks `effect`, the account against `ctx`, the status against the one asked, an answer whose code was changed to an error, the cursor, and plain personal data (DECISIONS), because it is frozen after this step. The changed code is 20001, 40002 and 50000 for changes, but only 50000 for reads and `sendResults`: TADTS12 must test 40002 itself.

Skipped: none.
