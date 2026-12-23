STATUS: DONE

TADTS03 · Requests, answers, errors, refusals, cursors and amounts

Seven source files and the currency table in `packages/ads-wire-tiktok/src`. Nothing in `index.ts` uses them yet; the operations (TADTS04 on) do.

Verify: exit 0 in 1303 s

(`pnpm verify` in the background by the brief's script, nothing edited meanwhile; `.tmp/tadt/verify-TADTS03.json`: success, 1424 files, 50922 passed, 0 failed, 46 skipped.)

## Done when

1. The named tests pass; numbers, amounts and cursors run under happy-dom and node.
   - `pnpm test packages/ads-wire-tiktok` -> `Test Files 16 passed (16)`, `Tests 484 passed (484)`: request 28, errors 79, refuse 63, operation 9, cursor 33, amount 70, answer 28; cursor.node 33, amount.node 70, answer.node 28; the rest is TADTS02's. Each pair shares a `*-run.ts` and checks which environment it runs in.
2. Each code, each refusal and each rule has a test.
   - `errors.test.ts` reads the table "Error codes" of the research document (70 codes beside 0) and compares it with `ERROR_CLASSES` in both directions; each code's whole `WireError` is checked. 40050: class `conflict`, outcome `unknown`.
   - `refuse.test.ts`: each of the 28 codes gives a complete `cause`; no other code is accepted.
   - I read the error page and compared it with the research table: no difference found. `currency.json` was made by a script from TikTok's page (100 rows, 100 taken, no duplicate).
3. No credential through an input or a body.
   - `request.test.ts`, "no credential through an input": eight spellings of the placeholder, as value, in a list, nested, as a key, as a parameter name and in a header, are refused for GET and POST, and the refusal holds the field's name only. For other inputs with pieces of the placeholder, the finished request has it in the header `Access-Token` alone. The test uses a copy of the gate's pattern, because this package may not import `@erp/egress`.
4. The gate's commands exit 0.
   - `pnpm --filter @erp/ads-wire-tiktok typecheck` -> clean; `pnpm exec biome check packages/ads-wire-tiktok` -> `No fixes applied`.
   - `node tools/verify.mjs --only typecheck` -> `verify: ok in 1.0 s`; `--only lint` -> `ok in 4.1 s`; `--only check` -> `ok in 77.4 s`.
   - Beyond the brief: a one-off `tsc` over the package's tests was clean, and Node imports every file of `src` without a build step.
5. The three headings are below.

Not confirmed:
- Which code TikTok answers for no money, no way to pay or a used-up account quota. The page names none, so class `billing` is never given today (already open in the research document; line in `docs/HUMAN_TODO.md`).
- Whether a message names the wrong field in a fixed form. The pages show none, so `field` is null unless the operation names it (same line).
- No fixture and no `WIRE_NOTES` entry: this step builds no operation, and the notes are keyed by operation.

For the chain session:
- `toAmount` refuses 9,007,199,254,740,991 minor units with two decimals (`amount_precision`): the JSON number would be `90071992547409.9`, one cent less. TADTS13's test "the largest safe amount" must expect the refusal, or send the amount as text if TikTok's page takes text there.
- Names for the later steps: `readAnswer`, `readJson`, `at`, `textAt`, `idAt`, `listAt`, `wholeAt` (answer.ts); `errorOf`, `missing(field)`, `statusError`, `unreadable` (errors.ts); `test/refusal.ts` has `expectRefusal(run, code, field)`.
- `readAnswer` gives an error without `data` for 20001 (partly done). An operation that must read the entries of a part answer needs an addition here.

Rule 14: no search was made. JSON is read by the platform's own `JSON.parse` (`context.source`). The amount conversion is written here: it is small, bound to TikTok's precision table and our refusals, and `src` may import only the four listed packages (`@erp/money` is therefore out). Nothing was copied; `THIRD_PARTY.md` is unchanged.

Deviations:
- `readCursor(cursor, stages)` takes the stages with the kind of each value (`{ asset: ['id', 'whole', 'whole'] }`), not only names, so a wrong number or kind of values is refused in one place (DECISIONS).
- Other numbers that a double would change (`90071992547409.91`, `1e400`) also come back as text, not only whole numbers of 16 digits (DECISIONS).
- `readAnswer` gives the error as `{ ok: false, error }`, the form of `WireAnswer`, so a reader can return it as it is.
- `toAmount` has an optional third argument, the field's name for the refusal. A currency TikTok's table lacks is refused as `amount_precision` (DECISIONS).
- Also refused, because JSON or the URL would change or drop it silently: a number that is not finite or not safe, a value JSON has no form for, `null` in a query (all `not_supported`), and half a character (`text_not_supported`). A path not ending in `/` and an extra header that replaces `Access-Token` or `Content-Type` are `not_supported`.
- One helper beyond the listed test files: `test/refusal.ts`.

Skipped: none run here; the live check is TADT-5 in `docs/HUMAN_TODO.md` (`node tools/ads/live-tiktok.mjs`, built by TADT2).
