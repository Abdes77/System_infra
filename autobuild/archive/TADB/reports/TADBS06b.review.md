# TADBS06b: review

Two small problems found, both repaired in `packages/ads-wire-microsoft`. No frozen contract file and no fixture was changed.

| # | Problem | Weight | Change |
| --- | --- | --- | --- |
| 1 | `createAd` took an address without a host when `?`, `#` or `:` followed the slashes (`https://?m=<marker>`), although `docs/DECISIONS.md` (TADBS06) says that such an address is `bad_url`. Microsoft wants a well-formed one | low | `src/create.ts`: the host must begin with a letter or a digit; three cases added in `test/create.test.ts`. By reading the old expression, it accepts all three; the tests were not run against it |
| 2 | An empty `targeting.languages` goes out as `All`, so the campaign reaches people of every language. The note of `createCampaign` did not say so to its caller | low | one sentence in `CREATE_NOTES.createCampaign`, asserted in the test of the notes |

## Read and found right

- Active campaign: `Status` is the constant `Paused`; no input reaches it. Ad groups and ads are `Active` only for the exact word.
- Amounts: `toVendor` works on the digits; null, 0, negative and broken amounts are refused, for the budget and for `TargetCpa`.
- Last day: always sent, not moved by a zone, refused before the start and from 2 January 2050 on. `UseCampaignLevelDates: false`,
  `Network`, `BiddingScheme`, `AudienceAdsBidAdjustment: -100` and `Settings` are always written out.
- Members of the three create inputs: compared with `wire.ts` one by one; each is sent, refused or named in the note, and the note names the
  operation that does it. The lists in the test are typed by the inputs' keys. The notes agree with `src/targeting.ts` (TADBS08).
- Answers: done only with an id at place 0 and no error; an id beside an error, neither, or an unreadable answer is `unknown`.
- Credentials: `{{secret:…}}` in a name or text is not replaced, because the contract has placeholders in the address and the headers only.
- Images: 76,800 bytes at most, no `maxRequestBytes`, the body stays under the normal limit.
- Microsoft's pages of campaign, ad group and responsive search ad were opened (REST documentation, read only): the last day is inclusive and
  in the campaign's zone, -100 stops audience ads, `UseCampaignLevelDates` false keeps the ad groups' dates, the rules for `FinalUrls`.

The two deviations of the builder's report (braces in the names of campaigns and ad groups are allowed; an ad's unsent `name` is not checked
for its marker) stand: neither text reaches a place where Microsoft replaces braces or where the ad is looked for.

## Run after the repair

- `npx vitest run packages/ads-wire-microsoft`: 17 files, 1938 tests passed
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0 each
- `tadb-checks.mjs` `changed`, `wire`, `scope`, `tests create.test.ts:18 media.test.ts:6`, `fixtures` of the four operations: ok

`src/create.ts` was changed after the builder's full `pnpm verify`. The full run was not repeated here: the brief leaves it to the builder and to
TADBS14b.
