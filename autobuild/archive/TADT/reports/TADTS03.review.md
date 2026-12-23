No changes needed.

TADTS03 · Requests, answers, errors, refusals, cursors and amounts

Checked:

- **Error table.** Fetched TikTok's page 1737172488964097 again and compared by script: 71 codes with 0; the 70 others are all in `ERROR_CLASSES`, and it has no code the page lacks. I read each class against the page's words and agree. 40050 is `conflict` with outcome `unknown`; 40016 is `rate`.
- **Currency table.** Fetched page 1772544628718594 again and compared by script: 100 rows, all equal, none extra.
- **Numbers.** 400,000 random JSON numbers (up to 21 digits before the point, 22 after, with exponents), compared by integer arithmetic: none came out of `readJson` changed, and every plain whole number of 16 digits and more came back as its own text. `fromAmount` gave the exact result, rounded up and down, with 0, 2 and 3 digits. `toAmount` was right for 300,000 random amounts in USD, HUF, BHD, KWD and JPY. Run in plain Node without the `Buffer` global.
- **Credential.** 600,000 random requests built from pieces of the placeholder (keys, values, nested, escapes, percent codes): none of the 530,644 accepted ones matched the gate's pattern in the URL, the decoded URL or the body. The pattern in `request.test.ts` is the one in `packages/egress/src/request.ts`.
- **Refusals and errors.** A refusal holds the code and a field name only; a text that is no name becomes `input`. Errors made here do not quote the answer's body or a thrown text. 100,000 random cursors read back unchanged.
- **Tests.** They assert whole values, the error test reads the research table itself, and the three `*.node` files check which environment they run in. I found no "Done when" item without a test.
- **Scope.** Only paths under "Owns", the helper `test/refusal.ts` (named in the step report) and the orchestrator's files changed. Document lines stand at the end of their sections. No frozen contract file changed, no file copied from a third party, no secret.

Run by this review:

- `pnpm test packages/ads-wire-tiktok`: 16 files, 484 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run again, as the brief says; the builder's log ends with `VERIFY-END exit 0 in 1303 s`.

For later steps (no defect here):

- The top-level names given to `get` and `post` are repeated in a refusal when they look like a field name. An operation must write them itself and never take one from its input.
- A message of TikTok with half a character written as an escape (`"\ud83d"` in the JSON) keeps it: the contract removes control characters only. PostgreSQL refuses such text in `jsonb`, so TADTS14 (hostile answers) should decide about it, for messages and for names.
