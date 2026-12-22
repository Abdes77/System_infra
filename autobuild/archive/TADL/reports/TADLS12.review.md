# TADLS12 · review

Two problems found and repaired in the reading of LinkedIn's refusals. The requests, the hashes and the fixtures were right as built.

Changed after the full run:

- `packages/ads-wire-linkedin/src/results.ts` (`namedErrors`: how `type`, `field` and `message` are taken out of a refusal)
- `packages/ads-wire-linkedin/test/results.test.ts` (one table of five cases added)

The full `pnpm verify` was not run again (contract, section 1). No fixture changed; the sums in the builder's report still match. No frozen contract file changed in the step, and no file was copied from elsewhere.

## Problems

1. **Low to medium (personal data), repaired: part of an e-mail address could stand in an error of `sendResults`.** `namedErrors` cut a value at its first odd sign and masked it afterwards. `type=jane@example.com` gave the code `jane`, and `field=jane,doe@example.com` the field `jane`: the cut took away the `@` by which the mask knows an address. A value now goes on to the next member or to the end, and is masked whole. LinkedIn gets only hashes from us, so it could hardly repeat a plain address; the brief asks for the mask all the same. The generated test did not see it because its refusals always have `type=BAD` and no comma in the field.
2. **Low, repaired: a message with a line separator (U+2028) was not read as one.** The error then held the whole entry instead of its message. The same pattern took time that grew with the square of the length: 47 s for a made-up answer of about 900,000 characters, now under 0.1 s.

Four of the five new cases fail without the repair; the fifth (a field in brackets) passed before too.

## Open

- **For TADC:** key, click id and lead id leave as they are, and the form of Q41.1024 allows bare digits. A caller that built one from a phone number's digits would send them in plain. The generated test leaves this case out and the builder's report says so; `WIRE_NOTES.sendResults` warns. The wire cannot tell such digits from an id, so I left it.
- **For the live check:** the page shows no body for the 201, and none is read. A refusal of a single entry inside a 201 would go unseen.
- `tadl-checks.mjs package` still expects `maxResults` 250. Only the gate of TADLS02 uses it, so nothing later fails; running it by hand now does.

Fable owed: TADLS12: second look at hashing and the proof that no plain personal data leaves

## Checked

Pages opened: (22 December 2026, `?view=li-lms-2026-11`) https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversions-api, https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversions-api-schema

- Fixtures against the pages: methods, addresses, `q=account`, `autoAssociationType`, `BATCH_CREATE`, all field names, `QUALIFIED_LEAD`, `PURCHASE`, `CONVERSIONS_API`, `LAST_TOUCH_BY_CAMPAIGN`, the windows 90 and 30, `urn:lla:`, the three `idType` words, 201 with `x-restli-id`, 201 for a batch, and the 400 and 422 texts. All agree. The empty batch is marked `confirmed: false`.
- Hashes: both values computed again with `openssl`; the phone's is the one of the page. What goes into them (lower case, no white space, E.164 without `+`) is as the page says.
- `build` and `parse` ask the same function; the index counts the entries sent; 200, 202, 204, 408, 5xx, an index outside and no index are as the brief says. No exception holds a value of the input.
- The search in the generated test finds planted values in each form, and most generated results are really sent with a hash.
- `maxResults`: 826 bytes an entry, 317 fit, 300. The notes and the `docs/DECISIONS.md` lines are there.

Commands, after the changes:

- `node autobuild/steps/tadl-checks.mjs` with `fixtures` and `notes` for the three operations, `limit`, `scope`, `contract`: each ok
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts results.test.ts results-generated.test.ts max-results.test.ts`: `Plain personal data in a request: 0 of 2400`, `KAD14 23 of 28`, `1419 tests passed`, `tadl tests ok`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0
