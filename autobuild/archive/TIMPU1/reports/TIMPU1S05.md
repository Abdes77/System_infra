STATUS: DONE

# TIMPU1S05 · E-mail

`packages/intake-docs/src/email.ts` reads an e-mail in the reading process: the subject as a heading line, the body as lines and found tables, and the attachments with their bytes. `src/core.ts` has one new entry and one import. `test/email.test.ts` has 32 tests.

## Done when

1. `email.test.ts` covers the listed cases. `pnpm test packages/intake-docs/test/email.test.ts`: `Test Files 1 passed (1), Tests 32 passed (32)`, `Duration 807ms` (limit 2 s).
   - Body: plain only, HTML only (with and without a table), both (with and without a table), hidden text in the HTML body.
   - Encodings: quoted-printable and base64, plain and HTML; å in ISO-8859-1 and UTF-8, Arabic in UTF-8 (ISO-8859-1 has no Arabic letters).
   - Attachments: 51 of them, over the size together, an attached message with an attachment of its own, an inline picture, file names with paths.
   - Remote pictures: all fixtures but the runner's own control go to one reading process that has the preloaded file (`--import`), which ends it on `net.Socket.prototype.connect` or `dns.lookup`; `runner.pids` has length 1. A control test shows that the preload ends a plain Node process (exit 97) for both calls.
   - A text cut inside base64 parts (five places): a `DocResult` each time.
2. Every made-up document of format `eml` (text-16 to text-20) has no wrong cell: text-17's found table equals the expected table and places; the other four give no found table, and their values stand in the expected lines.
3. The gate commands, each `exit 0`:
   - `node autobuild/steps/timpu1-checks.mjs guard TIMPU1S05`: `timpu1 guard: nothing out of bounds`
   - `node autobuild/steps/timpu1-checks.mjs tests TIMPU1S05`: `Speed start: 151 ms`, `Test time: 14.7 s of 100 s for 11 files` (600 tests passed)
   - `node tools/verify.mjs --only typecheck`: `verify: ok in 1.2 s`
   - `node tools/verify.mjs --only lint`: `verify: ok in 4.8 s` (no errors)
   - `node tools/verify.mjs --only check`: `verify: ok in 85.4 s`
   - `pnpm verify`: `Test Files 1413 passed | 26 skipped (1439)`, `Tests 51341 passed | 46 skipped`, `exit 0`; its JSON is `.tmp/timpu1-verify-TIMPU1S05.json`. No process was left running.

Verify: exit 0 in 1448 s

Rule 14: no new package and no copied code, so no row in `THIRD_PARTY.md`. The message is parsed by the installed `postal-mime` (MIT-0); its body is read by `html.ts` and `text.ts` of this package. From `packages/server/src/inbox/email/mime/parse.ts` only the option names were taken.

Deviations:
- `src/text.ts` is outside "Owns": its reading of a text is now also exported as `giveText` (as `html.ts` has `giveHtml`), so the plain body follows the same rules as pasted text. `readText` behaves as before and its tests are unchanged.
- The bodies come from the parser's `textMap`, which is not in its types, not from `email.text` and `email.html`. `email.text` turns an HTML part into text with its hidden text in it (tried: a mail with an HTML part and a plain footer), which D8 forbids. The test `HTML and then a plain footer` fails if an upgrade changes this.
- Choices the brief left open are in `docs/DECISIONS.md` (5 lines, `- TIMPU1S05:`).

Design gaps (nothing changed for them):
- Q40.406 takes the plain body when the HTML has no table. A person's mail program normally shows the HTML, so the plain part can hold text they never saw, and it is read.
- A picture that the HTML shows but that is not in a `multipart/related` part (some mail programs send it so) is handed on as an attachment.
- The parser decodes a part's character set without saying when bytes were wrong, so an e-mail gives no `encoding_guessed`.
- An attachment of type `text/calendar` is handed on as the parser rewrites it (UTF-8, one line end at its end), not byte for byte.

Skipped: none.
