No changes needed.

The code, the tests and the documents of the step stay as they were built. The only line added is the one the brief asks for in `autobuild/FABLE_OWED.md`.

## What was checked

- **TikTok's pages**, opened again on 22 December 2026 (docs 1806817494948930, 1810521739537409, 1759978341579777, 1739092028876801, 1739047132614722):
  - The leads page names `X-Open-Signature`, HMAC-SHA256 of the payload with the app secret, lower-case hex, over the escaped form. The other page names `Tiktok-Signature: t=…,s=…` and shows an event of a TikTok account. Code, note and fixtures say the same, and the points still open are `confirmed: false`.
  - The bodies of the fixtures have the fields and types of the two lead samples; `object` 11 is a change of report figures, as the fixture says. The leads page's own sample is not valid JSON (a misplaced quote and a trailing comma); the fixture has it corrected.
- **Fixture signatures**, calculated again with `node:crypto`: the two `valid: true` are right; the three `valid: false` do not match the header that is read; the `tiktok-signature` one is a right signature of the other form.
- **`verify`, attempts to get `true` without the secret** (a script, not kept): every other hex character at each of the 64 places, upper case, line ends, a zero byte, characters that share the low byte, lists, objects with `toString`, `String` objects, a symbol, null and a value of 1 MB. None gave `true` and none threw. An empty secret and an inherited header are refused. The comparison runs over all 64 characters. A body of 1 MB took 10 ms.
- **`read`, bodies up to 1 MB** (same script): 500,000 numbers, long digits, zeros and fractions, many keys, repeated keys, integer keys, about 30,000 routes, nesting from 1,000 to 500,000 deep, `__proto__`, random bytes. No throw; the slowest took 423 ms, and `read` is meant for a body that `verify` has passed. Only ids come out, never an answer of the person.
- **Tests against "Done when"**: 200 bodies against `node:crypto`, 29 refused headers, the re-serialised body both ways, ids of 19 digits as number and text, the page's sample. They assert whole results and mock nothing.
- **Scope**: no frozen file changed (`src/wire.ts`, `test/support.ts`, `test/conformance.test.ts`, `test/account-of.test.ts`, `packages/*/test/contract/**`, `docs/contracts/**`). No copied file, so no `THIRD_PARTY.md` row is due. `leadHookNotBuilt` stays in `src/not-built.ts` because tests outside this step import it; the build report says so.

## Commands

All exit 0: `pnpm --filter @erp/ads-wire-tiktok typecheck`, `pnpm exec biome check packages/ads-wire-tiktok`, `pnpm test packages/ads-wire-tiktok` (39 files, 1846 tests), `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The full `pnpm verify` was not run in this review, as the brief says; the builder's log ends with `VERIFY-END exit 0 in 1155 s`.
