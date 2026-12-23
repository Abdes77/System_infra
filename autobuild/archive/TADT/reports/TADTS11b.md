STATUS: DONE

Verify: exit 0 in 1155 s

Built `leadHook.verify` and `leadHook.read` in `packages/ads-wire-tiktok/src/lead-hook.ts`, wired it into `src/index.ts`, wrote `WIRE_NOTES.leadHook` (`confirmed: false`), and took `leadHook` out of `test/open.ts`. `verify` believes only `X-Open-Signature`: HMAC-SHA256 over the raw bytes in lower-case hex, compared over all 64 characters.

## Done when

1. Fixture check: build, answer and error fixtures with page and day, a complete note, out of `test/open.ts`.
   - `pnpm test packages/ads-wire-tiktok`: `Test Files 39 passed (39)`, `Tests 1846 passed (1846)`.
   - The conformance table says `leadHook 2 5 5 yes built` (build, answer, error, note, state), and `leadHook withstands 2000 damaged notifications` passes.
   - 12 files in `test/fixtures/leadHook/`. Their signatures were made with `node:crypto`, not with the code under test.
2. `verify` agrees with `node:crypto` over 200 made-up bodies: `test/lead-hook.node.test.ts` (more than 150 of them are not UTF-8, lengths 0 to 1 MB, secrets that are not ASCII or are longer than a hash block).
3. Refused headers: `test/lead-hook.test.ts` has 29, each false, among them a right `tiktok-signature` alone. A signature over the same JSON with other spaces is false, both ways (also fixture `error-reserialised.json`).
4. Ids of 19 digits as numbers and as text come out alike (both test files). The page's sample body is read: `answer-sample.json` gives `[]`, because its only lead is a direct message; `answer.json` is the same body as an Instant Form lead and gives the id.
5. Gate commands, all exit 0: `pnpm --filter @erp/ads-wire-tiktok typecheck`, `pnpm exec biome check packages/ads-wire-tiktok`, `pnpm test packages/ads-wire-tiktok`, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. Full verify, first run: `verify: pnpm test ok`, `Tests 57430 passed | 48 skipped`, `VERIFY-END exit 0 in 1155 s`. No file changed after it started, apart from this report.
6. The three lines below.

Speed of a 1 MB input, measured once by hand (not a test): `verify` at most 11 ms; `read` at most 390 ms (500,000 numbers in one list); no throw for deep nesting, long ids or bytes that are not UTF-8.

Not confirmed:
- Which signature header comes with a lead notification and the exact form of its value. TikTok's two pages disagree (docs 1806817494948930 and 1759978341579777).
- Whether the body arrives already with escaped unicode. The raw bytes are checked, so an unescaped body would be refused.
- Whether the entry of a lead in a form library has an `advertiser_id` of 0 or none. Both are read as a lead of the form.
- All three stand in `docs/HUMAN_TODO.md` as TADT-5 lines and in the fixtures and `WIRE_NOTES.leadHook`.

For the chain session: none.

Rule 14: the HMAC and hex code come from the installed `@noble/hashes`. The constant-time comparison is three lines written here: `src` may not import `node:` modules (so no `timingSafeEqual`). No registry search and no copied file.

Deviations:
- The signature differs from Q41.917 (`tiktok-signature: t=…,s=…`), as the brief says; the `docs/DECISIONS.md` line "TADTS11b plan check" already records it.
- `leadHookNotBuilt` stays in `src/not-built.ts`: `test/members.test.ts` and `test/not-built.test.ts` import it, and the file is not one this step owns.
- Three choices the brief left open have new `docs/DECISIONS.md` lines: one entry per route with repeated lead ids kept; a direct-message entry is left out before it is checked; an id that is not digits or is only zeros counts as none.

Skipped: live check of the notification (no TikTok account): `docs/HUMAN_TODO.md`, the two lines `TADT-5, leadHook`; command `node tools/ads/live-tiktok.mjs` (built by track TADT2).

UI: nothing deferred by this step.
