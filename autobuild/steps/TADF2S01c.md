# TADF2S01c · [free] Cases first: countries, the two names, the cap, what raises

## Outcome

Frozen expected results for four judgments that S04c, S04d and S08 build: which place needs the two European names, which names
are set, what limit of an account is asked for and how the answer is judged, and which operation can raise spending.

## Read

- `autobuild/steps/TADF2-common.md`
- `node autobuild/steps/tadf2-checks.mjs req Q41.1508.2 Q41.1545 Q41.1547 Q41.1548`
- `packages/ads-wire-meta/src/change.ts` from `capText` on; `src/accounts.ts` `readCap`; `src/money.ts`; the note `setAccountCap` in `src/notes.ts`; `node autobuild/steps/tadf2-checks.mjs fixtures setAccountCap getAccount`
- `packages/ads-wire-meta/test/entry.test.ts`, the case "the 34 places that want a payor and a beneficiary"

## Owns

- `PT/cases/countries.json`, `PT/cases/names.json`, `PT/cases/cap.json`, `PT/cases/raising.json`
- `PT/cases/judgments.ts` (types and readers)
- `PT/cases/judgments.test.ts`

## Interfaces

- `countries.json`: `{ "checked": "<day>", "how": "<text>", "countries": [{ "code", "name", "europe", "near", "km" }] }`, one line each, for
  every ISO 3166-1 country (249) and XK. `europe`: Meta's 34. `near`: not in `europe`, with land at most 80 km from land of one
  that is. `km`: the measured distance to the nearest of them, rounded down, `0` for a shared border, `null` over 300.
- `names.json`: `[{ id, origin, legalName, payerName, stands: { payor, beneficiary }, state, then }]`, `state` one of `same`,
  `missing`, `other`, `half`; `then` one of `{ "keep": true }`, `{ "set": { payor, beneficiary } }`, `{ "refuse": "<code>" }`.
- `cap.json`: `{ "ask": [...], "request": [...], "judge": [...], "start": [...] }`.
  `ask`: `{ id, currency, digits, spentMinor, moreMinor, writes, askedMinor }`: what the wire writes (`"23.50"`) and what that is
  in our minor units. `judge`: `{ id, askedMinor, wholeUnitMinor, usedSpentMinor, after: { amountMinor, spentMinor } | null, second:
  boolean, first: boolean, ownSpentMinor, sinceSetMs, then }`, `then` one of `"done"`, `{ "lookAgainMs": n }`, `{ "again": { spentMinor } }`, `{ "refuse": "not_confirmed" |
  "cap_unclear" }`. `request`: `{ id, currency, digits, before, ownSpentMinor, moreMinor, shareLeftMinor, atMost, belowUnitConfirmed, then }`, `then` `{ "spentMinor", "moreMinor" }` or `{ "refuse":
  "spent_unknown" | "share_unknown" | "cap_too_small" }`.
  `start`: `{ id, cap, shareLeftMinor, ok }`.
- `raising.json`: `{ "<operation>": "read" | "setup" | "lowers" | "raises" }` for all 36 (`manager.<name>` for the four).

**Settled**

- **The map.** Measure, do not remember: in the scratchpad folder, outside the repository, `npm pack world-atlas@2.0.2` (ISC, its
  data is Natural Earth, public domain) and `topojson-client`; take `countries-10m.json`, the least distance between
  outlines. France and Spain are one shape with their parts overseas: cut them by place into FR, GF, GP, MQ, RE, YT, and mind
  Ceuta, Melilla and the islets off Morocco and Algeria. What the map lacks (small islands) is measured from coordinates of a named
  page. Nothing of these packages comes into the repository; the numbers do. The list of codes comes from
  `Intl.DisplayNames`, without groups and retired codes. A country within 80 km that the spec's `NEAR_EUROPE` lacks is **added**; one
  the spec has and the map does not show stays in, with its distance (two names too many do no harm). Each difference is a line in
  `docs/DECISIONS.md`.
- **Asked** is what the wire writes, read back as our minor units, rounded down. Five
  currencies have other digits with us than at Meta: TWD and CRC (two; whole at Meta), BHD and JOD (three; hundredths), PKR
  (none; hundredths). In TWD an amount of 50 minor units is written as `"1"`, so asked is 100, not 50; in BHD 5 is written as
  `"0.01"`, asked 10; in PKR 0 is written as `"0.01"`, asked 0. The spec names only the amount 0.
- **`request`, stricter than the spec.** What was spent (Meta's number beside a cap, else our own, unknown: `spent_unknown`) plus the smaller of `moreMinor` and `shareLeftMinor` (null: `share_unknown`). `moreMinor` was
  fixed when the change was written, the share is reckoned when it is sent: spent 950, share 200, then 150 more spent: 1,100 plus 50, not plus 200. **Below one whole unit** the request asks for exactly one: whether Meta takes
  `"0.40"` for 0, "no limit", stands on no page. When the account's limit is one whole unit or lower already: `cap_too_small`, nothing is sent. With `belowUnitConfirmed` (a live point) small amounts go out as they are. `atMost` (for
  the second request, else null) is never passed.
- `judge`. The amount cannot be seen (no cap, one above asked, one below asked by more than `wholeUnitMinor`): `lookAgainMs` 60,000 while `sinceSetMs` is under 15 minutes, because the wire's note says that a cap works after about that
  time; from then on `not_confirmed` on the first look, `cap_unclear` on the second. The amount is right and `spentMinor` is below the one used: `again` with the new one at once on the first look, `cap_unclear` on the second.
  Both right: `done`, but after an account's **first** cap with own figures above 0 only from 15 minutes on; before, `lookAgainMs` is what is left of them. Exactly one whole unit lower, and `spentMinor` equal or higher, are right.
- `start`: false without a cap or without a share; true when the cap less spent is at most the share, or less than 5 % above it;
  false at exactly 5 % above.
- `names`: managed wants our own name as payor and the customer's as beneficiary, and changes other names; connected changes
  only when both are missing, and then to the legal name twice. Compared after trimming; 512 characters are allowed. A missing name
  is refused before anything else, but in a connected account only when it would be needed.
- `raises`: `setStatus`, `setBudget`, `setEndDay`, `setAccountCap`. `setup`: every other change. `lowers`: none by itself.

## Done when

- `judgments.test.ts`: 250 countries, codes unique; `europe` equals the 34 of Q41.1547 and `near` holds all of `NEAR_EUROPE`; `near`
  is true exactly where `km` is at most 80, apart from a named list of exceptions with a reason; 36 names in `raising.json`
- at least 20 cases of `names`, 14 of `ask` (USD, JPY, TWD, BHD, PKR; 0 and 0, below one unit, one unit, a large sum), 24 of
  `judge`, 18 of `request` and 10 of `start`, each edge on both sides; for every row of `ask` the test calls the wire's `setAccountCap.build`
  (imported by relative path, `../../../../../../ads-wire-meta/src/index.ts`) and compares the body with `writes`
- `node autobuild/steps/tadf2-checks.mjs tests packages/server/test/advertising/platforms/meta/cases/judgments.test.ts` passes
- `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S01c` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Map:` (how it was measured, every difference from the spec), `Not clear in the spec:`

## Out of scope

- The code of the judgments (S04c, S04d, S08).

## Review

By an agent that did not see the work: measure ten countries again in your own way (DM, LC, DZ, TN, LY, IM, AG, LB, SR and one of your
choice), and work out six cases of the cap on paper.
