# Review of TADCS09a

No fault found in `match.ts`, `people-table.ts` or `value.ts`; none of them was changed. Three things were mended in the tests, and
`Plan changes needed:` of the builder's report is incomplete: the full list, to be used instead of it, is below.

## Found and mended

1. **Medium, `chain.test.ts`: the made-up `qualified` chose its origin by the wrong instant.** The chain asked `originFor` with the made-up instant (one
   second before `won`). Default 7 says "with the origin of `won`", and `madeUpInstant` of TADCS09b, made for this seam, was used nowhere. An
   origin within that second would have been passed over for an older one, or have given `no_origin`, for both kinds. TADCS09d would copy the
   chain. It now asks with the instant of `won` and then takes `madeUpInstant(wonAt, origin.at)`. New test: "gives a made-up good one the origin of the won
   one, also from within that second".
2. **Low, `match.test.ts`: the end at more than 1,000 hits had no test.** Added on the real table: 1,000 hits are found, 1,001 are `ambiguous`, also
   when none of the records has the number now.
3. **Low, `people-table.test.ts`: nothing proved that an older reading of the same address leaves `seen_at` alone.** Without that, a third reading from
   between would take a newer address away. Assertion added.

Changed after the full run: `packages/server/test/advertising/results/chain.test.ts`, `packages/server/test/advertising/results/match.test.ts`,
`packages/server/test/advertising/results/people-table.test.ts` (no full run was made before this review; the next one covers them)

## Plan changes needed: (replaces the list of the builder's report)

- **TADCS12a, `lookAtBatch` (missing, the most serious).** `personAround` can also answer `{ kind: 'look' }` for a sale that has a row: a sixth lead of the
  address came, or the address went. That answer has no `deniedBy`: the sixth lead may be the one that said no. Add: "`{ kind: 'look' }` never means that nobody said
  no: nothing is claimed for that row. `ambiguous` ends as default 13 says; `no_lead` and `no_address`: `skipped` with that word, in question `unsure`. A test
  each, the sixth lead with a `denied`." Q41.1713 and the defaults do not name the ends for `no_lead` and `no_address`: this is my
  proposal, the strictest reading, and it needs its DECISIONS line. For a row in question it is one more cause of `unsure`, to be counted in TADCS16a
  (default 11).
- **TADCS12a, `claimBatch` (missing).** `personAround` returns no hash and does not say which keys it asked. Add: "for the kept 'no' `findDenied(tx, hashes)` is asked again in the
  claim, with `keyHash` of `personKeys(addressesOf(…))` of the sale and of every record in `noLeads`, `others` and `personRecord`, computed in the look and kept in memory only."
- **TADCS09d (missing).** Add: "for a moment with `madeUp`, `originFor` is asked with the instant of `won`; `won_at` of the row is then `madeUpInstant(wonAt, origin.at)`."
- **TADCS09c, `origins.ts` (missing).** The brief has only `originsOf(tx)`. `personAround` reads records between its calls, so it needs an `OriginsOf` with a short read of its own for
  each call. Add: "`originsOf` exists over a `TenantDb` (for `personAround`) and over a transaction (for the claim)."
- **`phones` of `mayLeave`: right for TADCS09d and TADCS12a, but TADCS13a is missing** (its daily slice asks `mayLeave` again: defaults 23 and 34). For all three: "`phones` are
  those of the sale and of every record in `noLeads`, `others` and `personRecord`, by `addressesOf`. A record that cannot be read any more between the match and this
  read is not one without a number: the sale is matched again."
- **`amountOf`: right for TADCS09d and TADCS12a, TADCS13b is missing**: "the new amount of a correction goes through `amountOf`."
- **Lock order: too narrow in the builder's report** (section "For the writers", and the sentences for TADCS09c and TADCS13a). It names rows of `ads_results` only. TADCS09c moves
  the cursor in `ads_result_settings` in the transaction of the people rows, so for TADCS09c, 09d and 13a: "`putPerson`, `dropPerson`, `putDenied` and `liftDenied` are called before **any** row of an
  `ads_result*` table is locked or changed, `ads_result_settings` included."
- TADCS09c: "keys by `personKeys(addressesOf(…))`; `seenAt` is the instant before the record was read": right as it stands.
- TADCS09d: "`{ kind: 'ambiguous' }` gives a look with `ambiguous`, never a row" and "an origin of `amazon`: a look `no_origin`, no older origin in its place": both right. `platform` and
  `origin_at` of `ads_results` are `not null`, the check on `platform` has no `amazon`, and `why` of `ads_result_looks` accepts both words.
- "Read" of TADCS09d needs `people-table` and `value` too, that of TADCS12a `people-table`.

## Changes outside "Owns"

- `value.ts`, `amountOf`: needed (a record holds `amount`, `resultValue` reads `valueMinor`), small, tested; `resultValue` still judges what it gets. Right place.
- `support.ts`, `resultsTenant`: used by two test files; the store it reads with is that of the bound role, through `principalOf`. Nothing existing in it was changed.

## What was checked

- **Somebody who said no, under another name.** Walked: person, sale, named lead, chains by e-mail and phone, a stale copy met again later, others, a lead deleted before and during the search, the
  kept "no" of every key looked up, the origins of the person record and of the sale. No path the brief asks for is left out. What the search cannot see, by the spec and not by this code: a
  number stored without its country code is no key; a record that has no origin is not in the people table, so it does not link two leads.
- **Another person who becomes the origin.** Only the named lead, leads with the person's own address (at most 5), or one single lead by the person's own number; never one of a later round, a person or a sale.
- **Leaks.** No hash, address or number in what comes back or in an error text of these files; `keyHash` is the only export that returns a hash.
- **Passing by `mayLeave`.** `resultPayload` refuses a forced refusal; `originFor` never answers null; a consent word that is none of the three counts as a "no". The one hole is the `look` in TADCS12a above.
- **Tenants.** Every statement names `tenant_id` and runs in the tenant's transaction; a hash of tenant A finds and lifts nothing in tenant B.
- **Honest tests.** 20 faults were put into `match.ts` and `people-table.ts` one at a time and taken out again. 19 were found by the tests as they are now, the 1,000 limit among them by the
  new test; the last one (`seen_at`) was found after the assertion of point 3.
- `THIRD_PARTY.md`: nothing copied. No frozen contract file, attack case, oracle or `planted.json` was changed.

| Command, after the last change | Result |
| --- | --- |
| `node autobuild/steps/tadc-checks.mjs free` | exit 0 |
| `... tests packages/server/test/advertising/results` | exit 0, 18 files, 579 tests |
| `... attacks --free` | exit 0, 430 tests |
| `... attacks TADCS09a` | exit 0, 48 tests |
| `... scope TADCS09a` | exit 0 |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |

The full `pnpm verify` was not run (TADC-common section 1).
