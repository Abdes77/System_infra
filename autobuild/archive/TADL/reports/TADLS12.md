STATUS: DONE

# TADLS12 · Results with hashing

Verify: exit 0 in 1681 s (1518 test files, 57046 tests)

Fable owed: TADLS12: second look at hashing and the proof that no plain personal data leaves

Rule 14: no new search. Used from the table `## What this package reuses`: the row "SHA-256, HMAC, hex" (`@noble/hashes` 2.4.0, MIT: `sha256`, `bytesToHex`, `utf8ToBytes`) and the row "Seeded generator" (`mulberry32`, already in `test/random.ts`). Nothing copied, no package added.

Fixtures first: written from the vendor's pages by 10:39:37 UTC on 22 December 2026, before any change in `src`. The sums were taken then and still match.

```
59611d4961356552b7ba406c265fa47d88029a0db57de6c12b1d1c6bd08bb0df  packages/ads-wire-linkedin/test/fixtures/listConversions/answer.json
b1371326645a81d82836e552fc6c6e522a560fa09eeb22f788ff0a813be08547  packages/ads-wire-linkedin/test/fixtures/listConversions/build.json
24010fb42838f3e1191e56b6797e6747a9019e6c78cc8abb3b28f02a8a75fd97  packages/ads-wire-linkedin/test/fixtures/listConversions/error.json
985b9e00c2fd0b5ec884f0b22473e9b15813814d098d392f22883605018e0230  packages/ads-wire-linkedin/test/fixtures/createConversion/answer.json
d0e6dd5c29bd57b55c9c5bc27d6de6307a7be0c4370d54e4bb63bd6b6f7febd7  packages/ads-wire-linkedin/test/fixtures/createConversion/build-won.json
84690b26a955668fb50a52677ecb701a09bc9f197b8161036338e55cfd899411  packages/ads-wire-linkedin/test/fixtures/createConversion/build.json
4416c227c6a617a11af99f71fae0afdbd497b18af8809e13deb6fda3288bf75a  packages/ads-wire-linkedin/test/fixtures/createConversion/error.json
4626e4e6f1efc1acb5a6c07f0f8256e26ab9e81dfa0bff167a882919f68603b9  packages/ads-wire-linkedin/test/fixtures/sendResults/answer-batch-refused.json
ed1c3b4ffacd42ced358ca38d07ce37d32bee117bf4c4f7d3fb83f133c6f09f4  packages/ads-wire-linkedin/test/fixtures/sendResults/answer-nothing-sent.json
07ae62bd64bf7b78cd85ea8611e21f3843f8a58a7b73f629bcc4b3e28cd7aebe  packages/ads-wire-linkedin/test/fixtures/sendResults/answer.json
0dc1ba7da9321c3c5179da1eed8569bdefa247467758eab4fb0f3088279a304c  packages/ads-wire-linkedin/test/fixtures/sendResults/build-lead-only.json
488ef241640a0f6201fecf463bda3a48caf0d6423d63077fdc74a00940f4d572  packages/ads-wire-linkedin/test/fixtures/sendResults/build-nothing-to-send.json
5fceab4aaeb4472b3459a72d0ae496ccae6bd4641148aeabe5d6132cb0bb82fd  packages/ads-wire-linkedin/test/fixtures/sendResults/build.json
9b324f56f86a7d07fc51cfd0406bb395468aec345ec3c6200af4a50c5db4f55c  packages/ads-wire-linkedin/test/fixtures/sendResults/error-disabled-rule.json
82ade52763347470bab7e22ac94629292f7c3e489fea4de9166af910745a4da6  packages/ads-wire-linkedin/test/fixtures/sendResults/error.json
```

Fixtures changed: none.

## Done when

- `node autobuild/steps/tadl-checks.mjs fixtures listConversions createConversion sendResults`: `tadl fixtures ok`; `notes` with the same three: `tadl notes ok`
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts results.test.ts results-generated.test.ts max-results.test.ts`: `Plain personal data in a request: 0 of 2400`, `KAD14 23 of 28`, `1414 tests passed`, `tadl tests ok`
  - The search looks for each address (also its part before the `@`) and each number (also its digits alone) as it is, percent-encoded, JSON-escaped and in base64 at each of the three offsets. A test of its own shows that it finds a value planted in each of these forms.
  - 25 deliberate faults were put into `results.ts` and `hash.ts`, one at a time. 22 were caught at first; three tests were added, and then all 25 were. The files were put back.
- `limit`: `tadl limit ok`. `max-results.test.ts` prints `Bytes per result: 826; results that fit in 262144 bytes: 317`, so `maxResults` is 300.
- `scope`: `tadl scope ok`; `contract`: `tadl contract ok`; this report has `Fixtures first:`, `Fable owed:`, `Rule 14:`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0. After them only the types and the last `map` of `check()` in `results.ts` were tidied, with the same behaviour; the tests, `limit`, `lint` and the full run came after that.
- `node autobuild/steps/tadl-checks.mjs save TADLS12`: the `Verify:` line above, then `tadl save ok`. First run, no test failed.

Pages opened: (22 December 2026, `?view=li-lms-2026-11`) https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversions-api, https://learn.microsoft.com/en-us/linkedin/marketing/integrations/ads-reporting/conversions-api-schema

## For the reviewer and later steps

- **What the hashing does not cover.** The key, the click id and the lead id are sent as they are. A value with `@`, `+` or a blank is refused there, but bare digits have the form Q41.1024 allows. A caller that put a phone number's digits into one of them would send them in plain. The generated test leaves that case out on purpose; `WIRE_NOTES.sendResults` warns never to build a key from an address or a number.
- Not confirmed by any page: the body of the 201 (none is shown, and none is read, so a refusal of a single entry inside a 201 would go unseen) and an empty `elements`. The two fixtures about an empty batch are marked `confirmed: false`. Nothing was tried against LinkedIn.
- A result exactly 90 days old is sent, as the brief says. If it is older than that when it reaches LinkedIn, LinkedIn refuses the batch: that result gets `invalid`, the others `batch_rejected`, and they can be sent again without it.
- A 400 of class `billing` stays one error for the whole answer, also when it names an index.

Deviations:

- `listConversions` sets `maxResponseBytes` 8,388,608, which the brief does not name: there is no paging, so a large account would fail on every try. In `docs/DECISIONS.md`.
- An address with nothing before or after its `@` is left out too. In `docs/DECISIONS.md`, with the order of the reasons and the inputs that throw beyond the brief's list (a time that is no UTC instant, a value below zero or not whole).
- Small additive changes in files of earlier steps: `clean` in `errors.ts` and `masked`, `withoutContactData` in `leads.ts` are now exported. The masking of TADLS11 is used as it is; it also takes out seven or more digits with blanks, dots or dashes between them.
- `ids.ts` has the new `isReference` and `leadUrn` for the wider form of Q41.1024. The general form of a lead's id did not change.
- The step is over the contract's guide of about 770 lines: 906 lines of fixtures, 734 of tests, 270 in the two new source files.

Skipped: no live check belongs to this step. No line was added to `docs/HUMAN_TODO.md`.
