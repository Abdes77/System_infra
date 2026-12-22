STATUS: DONE

# TADLS06 · Structure and `findByMarker`

Verify: exit 0 in 1541 s (1420 test files, 50992 tests)

Rule 14: no new search (contract, section 2: TADLS01 made the track's one search). Nothing copied, no package added.

Fixtures first: the 7 new cases were written from the vendor's three pages (opened on 22 December 2026) before `src/objects.ts`; unchanged since.
No fixture of TADLS03 was changed.

```
97f76e5d4cf078c5c5feed33cd0a3addffc93e959f191a497336450bffaf4c6e  packages/ads-wire-linkedin/test/fixtures/listObjects/answer-ad-draft.json
869548eaf8cd83eff6d6c34f1888fe94a92a60bd5098b0e274ddeb1c1460bab8  packages/ads-wire-linkedin/test/fixtures/listObjects/build-ad-whole-account.json
7ca16632a54af361e93de406d7c193913eb4fde1115cd669d34d39b49922d024  packages/ads-wire-linkedin/test/fixtures/getObject/answer-campaign.json
f917efaa0dee962eaf964142b143f21845f4629ab52b07b6bd428c6d7a739b12  packages/ads-wire-linkedin/test/fixtures/getObject/build-ad-group.json
826f4ad743912dfeae0d5a774177b175531df1289ce8a321f64a052cf6146537  packages/ads-wire-linkedin/test/fixtures/getObject/build-campaign.json
510919456178eec33fb248d4712d0c8b227b4ff37550ddecabc376d312328a39  packages/ads-wire-linkedin/test/fixtures/findByMarker/answer-ad.json
f25afa546a6f1e50bccede945bea057f3104f49feccbf35fdf3719eed241a4a1  packages/ads-wire-linkedin/test/fixtures/findByMarker/build-ad.json
```

## Done when

- `node autobuild/steps/tadl-checks.mjs fixtures listObjects getObject findByMarker`: `tadl fixtures ok`;
  `notes listObjects getObject findByMarker`: `tadl notes ok`
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts objects.test.ts`: `KAD14 6 of 28`, `508 tests passed`, `tadl tests ok`.
  `test/objects.test.ts` has the tables: every status word and unknown ones (for all three kinds), every review word and an unknown one,
  budgets in another currency and with too many decimals
- `scope`: `tadl scope ok`; `contract`: `tadl contract ok` (and `words`: `tadl words ok`)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `node autobuild/steps/tadl-checks.mjs save TADLS06`: `tadl save ok`, the line at the top (first run). Nothing changed after it but this report.

Beyond the list: 15 deliberate breaks of `src/objects.ts`, one at a time (for example an unknown status read as `paused`, no `CANCELLED`, the
end day without the millisecond, an empty marker accepted in `parse`), each made the tests fail.

## For the reviewer and the later steps

- **Open risk, the size of an answer.** The three list requests carry no `maxResponseBytes`, as the fixtures of TADLS03 fix them, so the
  gate's 1,048,576 bytes hold for a page of 100. That is about 10 KB an object. An existing LinkedIn campaign with a very long targeting list
  can be larger; a page of many such campaigns would be refused by the gate, and the account could not be listed. Not measured: nothing was sent
  to LinkedIn. The way out is `maxResponseBytes` (the contract allows 8,388,608) in `listRequest` and in the build fixtures of `listObjects` and
  `findByMarker`; that changes fixtures of TADLS03, which this step may do only with a sentence of the vendor's page, and no page has one.
- A list never holds an ad's landing address, so `findByMarker` finds an ad by its name only. TADLS08 must send `name` with the marker.
- `getObject` reads a 404 as null, as the brief says. LinkedIn's error page says a restricted interface of its ads can answer 404 too;
  `WIRE_NOTES.getObject` says so.
- `servingHoldReasons` of a creative is asked for (the fixture fixes the `fields`) and not read: the brief takes the reasons of an ad from
  `rejectionReasons` only.

Deviations:

- `src/accounts.ts` (TADLS05): `oneOf` is exported now, with a comment, so the filter is not written twice. `src/ids.ts` needed no addition.
- An end that is no instant up to the year 9999, and a parent that cannot be read, are null and do not make the answer `unknown` (line in
  `docs/DECISIONS.md`).
- `parse` with an empty marker or the kind `keyword` is class `unknown`, because `parse` never throws; `build` throws the `TypeError`.
- Size: about 890 changed lines, over the contract's "about 770": 258 of code, 342 of tests, 265 of fixtures, the rest wiring and notes.

Skipped: none. Nothing was sent to LinkedIn's API.
