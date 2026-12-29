No changes needed.

No product code, test or document was changed, so the full `pnpm verify` was not run again. The builder's log `.tmp/tas3/verify-TAS3S04.log` ends with `VERIFY-END exit 0 in 1819 s`.

## Checked

- **Markup.** I wrote 13 hostile texts of my own and sent them through the app and the real adapter, with a stand-in `fetch`: replacement patterns (`$&`), references escaped twice, tags split by control characters, references split by lone surrogates, tags with line ends inside, `<prosody>`/`<say-as>`, `<mstts:express-as>`, `]]>` in several forms, a parameter entity in a doctype, direction marks around a closing tag, JSON and URL escapes. Another XML parser than the tests use (expat, strict) read each body: one `speak`, one `voice`, no other element, and the text as sent without forbidden characters and outer spaces. The temporary test is removed.
- **One allowance.** Speaking and listening call the same `countVoice`, with one key per person and day and one month's quota. The month is checked first, then the day is taken, then the provider is asked. Every refusal comes before a second is counted.
- **Reuse.** Language, counting, refusals and error mapping are called, not copied; escaping is `escapeXml` of `@erp/einvoice`. No second implementation found. Listening behaves as before: same order, same codes, and no assertion of its tests was loosened when helpers moved to `calls.ts`.
- **Sinks.** `speak.ts` writes no log line and no row; its errors hold a path and a code, the adapter's a reason and a kind. `nothing-kept.test.ts` looks for the spoken marker in every form of `formsOf`, in the same sinks as for listening.
- **The tests notice faults.** Four, other than the builder's, were put in one at a time and removed again (`git diff` shows no change under `packages`):
  - a separate day for speaking: 8 tests fail, both allowance tests among them;
  - forbidden characters left in the text that is counted and checked for being empty: 2 fail;
  - `voice_seconds` not added: 6 fail;
  - control characters left in the request: 2 fail.
- **Contract, scope, files.** Input, output, feature, scope, effect and quota are as in the brief. No screen was built. No frozen contract file changed. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Run

- `pnpm test packages/server/test/voice packages/server/test/adapters/speech.test.ts packages/server/test/limits packages/api-contract`: 430 passed, 1 skipped (the timed test of listening, which runs only with `ERP_KAS13=1`; not run here).
- `pnpm test packages/server/test/billing-stage packages/server/test/isolation/procedures.test.ts`: 963 passed.
- `node tools/checks/quota-sites.mjs`: ok, 7 sites. `pnpm check:contract`: ok, 660 procedures.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (typecheck answered in 0.4 s, so probably from its cache).
- `pnpm bundle:report`: exit 0, client shell 319.73 kB gzip.

## Noted, not changed

- **A text of only direction marks or characters without a width is sent and counted**, not refused as `voice_text_empty`. The brief names only forbidden characters and outer spaces; the cost is one second.
- **The sound can last longer than the seconds counted.** The brief sets 15 characters a second, but digits and emoji are read out as words. The adapter's 4 MiB and 10 s bound one call. For TAS3S08, which looks at the bill.
- **A cancelled call is answered 503 `AI_UNAVAILABLE` and goes to the error reporter**, as noted for listening in `TAS3S03b.review.md`. For TAS3S08.
