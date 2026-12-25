No changes needed.

No product code, test or document was changed, so the full `pnpm verify` was not run again. The builder's log `.tmp/tas3/verify-TAS3S03b.log` ends with `VERIFY-END exit 0 in 1611 s`.

## Checked

- **One request from the body to the answer.** Session, feature and the month's quota (request path), then support session and preview, strict base64, `readSound`, language, the month with these seconds, the day, and only then the provider. Every refusal that can be known before the provider is asked comes before a second is counted.
- **Counters.** `voice_requests` is added before the call; the seconds only after an answer, whole and rounded up, and before the day is filled. The day filled is the day that was counted, also over midnight. A failure or a cancel leaves the day's seconds counted (decision line) and no `voice_seconds`.
- **Sinks.** Errors of the adapter carry a reason and a kind only; `ValidationError` a path and a code. The request path logs no body and there is no tracing in the server packages.
- **The tests notice faults.** Four were put into `voice/transcribe.ts` one at a time and removed again (the file is identical to the commit):
  - the base64 body written to the console: `nothing-kept.test.ts` fails;
  - the request's signal not passed on: three tests fail;
  - the day counted before the month's quota: the `enforce` test fails;
  - a database error that quotes the text heard, written to the console: `nothing-kept.test.ts` fails.
- **Reuse.** The counters, quota, sound reader, adapter, `decodeBase64`, `pickText` and the search of the sinks are the repository's own; no second implementation was found. The search moved out of `leak.test.ts` looks for the same as before, and that test passes.
- **Frozen contract files:** none changed. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Run

- `pnpm test packages/server/test/voice packages/server/test/limits packages/api-contract`: 320 passed, 1 skipped (the timed test, run below).
- `pnpm test packages/server/test/billing-stage packages/server/test/isolation/procedures.test.ts packages/server/test/connectors/leak.test.ts`: 974 passed.
- `ERP_KAS13=1 pnpm test packages/server/test/voice/latency.test.ts`: `KAS13 own share p95=42 n=200`.
- `pnpm check:contract`: ok, 660 procedures. `node tools/checks/quota-sites.mjs`: ok, 6 sites.
- `pnpm bundle:report`: client shell 319.73 kB gzip (limit 320,011 bytes).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

## Noted, not changed

- **A call the person cancels is answered 503 `AI_UNAVAILABLE`, so it goes to the error reporter and counts as `api_errors`.** The brief asks for this mapping. Once people use the microphone, cancels may look like provider failures there; TAS3S08 can decide whether `aborted` should be left out.
- **`docs/RUNBOOK.md`, "`AI_UNAVAILABLE`", explains `route` and `provider` but not the new `config`** (the speech key or region is missing or wrong). It fits the step that writes the speech documents (Q46.80).
- **A record type whose name in the asked language is an empty text gives no phrase**, instead of its English name (`pickText`). It only makes that one name harder to recognise.
