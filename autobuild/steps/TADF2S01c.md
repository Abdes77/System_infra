# TADF2S01c · [free] Cases first: countries, the two names, the cap, what raises

## Outcome

Frozen expected results for four judgments that S04c, S04d and S08 build: which place needs the two European names, which names
are set, what limit of an account is asked for and how the answer is judged, and which operation can raise spending. The cases of `order.json` that hold a rule changed since S01a are corrected; from the next step on that file is frozen again.

## Read

- `autobuild/steps/TADF2-common.md`
- `node autobuild/steps/tadf2-checks.mjs req Q41.1508.2 Q41.1545 Q41.1547 Q41.1548`
- `packages/ads-wire-meta/src/change.ts` from `capText` on; `src/accounts.ts` `readCap`; `src/money.ts`; the note `setAccountCap` in `src/notes.ts`; `node autobuild/steps/tadf2-checks.mjs fixtures setAccountCap getAccount`
- `packages/ads-wire-meta/test/entry.test.ts`, the case "the 34 places that want a payor and a beneficiary"

## Owns

- `PT/cases/countries.json`, `PT/cases/names.json`, `PT/cases/cap.json`, `PT/cases/raising.json`
- `PT/cases/judgments.ts` (types and readers)
- `PT/cases/judgments.test.ts`
- `PT/cases/order.json`, `PT/cases/order.ts`, `PT/cases/order.test.ts` (only the corrections named below)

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
  "cap_unclear" }`. `request`: `{ id, currency, digits, before, ownSpentMinor, moreMinor, shareLeftMinor, atMost, then }`, `then` `{ "spentMinor", "moreMinor" }` or `{ "refuse":
  "share_unknown" | "share_used_up" | "spent_unknown" }`.
  `start`: `{ id, cap, shareLeftMinor, wholeUnitMinor, ok }`.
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
- **Asked** is what the wire writes, read back as our minor units, rounded down. Some currencies have other digits with us than at Meta: TWD and CRC (two; whole at Meta), BHD and JOD (three; hundredths): 1,350.50 TWD is written as `"1350"`, asked 135000; 1.235 BHD as `"1.23"`, asked 1230.
  Every row of `ask` is one whole unit of its currency or more: less is never asked for (next point), so the smallest amount the wire puts in the place of 0 never leaves.
- **`request`, stricter than the spec.** What was spent (Meta's number beside a cap, else our own, unknown: `spent_unknown`) plus the smaller of `moreMinor` and `shareLeftMinor` (null: `share_unknown`). `moreMinor` was
  fixed when the change was written, the share is reckoned when it is sent: spent 950, share 200, then 150 more spent: 1,100 plus 50, not plus 200. **It is never more, not by a cent.** When the smaller of the two is less than one whole unit of the currency, 0 included: `share_used_up`, and no limit is changed,
  whatever stands there; the core then pauses the campaigns (S07). Looked at in this order: share unknown, share used up, spending unknown. `atMost` (for the second request, else null) is never passed. The second request follows the same rules: when the share was used up meanwhile, it is refused too.
- `judge`. The amount cannot be seen (no cap, one above asked, one below asked by more than `wholeUnitMinor`): `lookAgainMs` 60,000 while `sinceSetMs` is under 15 minutes, because the wire's note says that a cap works after about that
  time; from then on `not_confirmed` on the first look, `cap_unclear` on the second. The amount is right and `spentMinor` is below the one used: `again` with the new one at once on the first look, `cap_unclear` on the second.
  Both right: `done`, but after an account's **first** cap with own figures above 0 only from 15 minutes on; before, `lookAgainMs` is what is left of them. Exactly one whole unit lower, and `spentMinor` equal or higher, are right.
- `start`: false without a cap, without a share, **or with less than one whole unit of the share left**, also when the cap leaves no more than that (0 and 0); else true when the cap less spent is at most the share, or less than 5 % above it;
  false at exactly 5 % above.
- **Corrections of `order.json`** (written by S01a for the older rule "exactly one whole unit"), each with its id in the list of `order.test.ts`:
  - `set_account_cap.below_unit_higher_there` (0.40 spent, 0.30 left, a limit of 50.00), `.below_unit_none_there` (0 left, no limit) and `.below_unit_there_already`: only `cap_before:1` leaves, then `failed`, `share_used_up`.
  - New: `.one_unit_left` (an old limit of 500.00, exactly 1.00 left: spent plus 1.00 is asked for); `.below_unit_by_change` (the change says 0.30, the share is larger: refused); `.below_unit_before_again` (Meta counts anew and 0.40 of the share are left: after `cap_after`, `failed`, `share_used_up`).
  - New: `set_status.start_share_below_unit` (the limit leaves 0.40 and so does the share), `.start_share_zero` (0 and 0), both `failed`, `not_confirmed` after `check_cap`; `.start_one_unit` (1.00 and 1.00: the campaign is switched on).
  - New, Q41.1546, 5, which can be read two ways: `create_ad_group.end_day_none_there`: the campaign has ad sets, none has an end day, the change names one: `failed`, `end_day_unknown`, nothing sent. `.end_day_one_missing`: one of two has a day: the earliest of the known ones and the change's.
  - `order.test.ts`, "the amounts add up": without the smallest amount of one unit; before each request that sets a limit the smaller of the two is at least one whole unit; a case with less has no such request after that moment. Every other case of `set_account_cap` and `set_status` is read once for the older rule; the report names what was found.
  - No other case is changed or removed, and no check is loosened.
- `names`: managed wants our own name as payor and the customer's as beneficiary, and changes other names; connected changes
  only when both are missing, and then to the legal name twice. Compared after trimming; 512 characters are allowed. A missing name
  is refused before anything else, but in a connected account only when it would be needed.
- `raises`: `setStatus`, `setBudget`, `setEndDay`, `setAccountCap`. `setup`: every other change. `lowers`: none by itself.

## Done when

- `judgments.test.ts`: 250 countries, codes unique; `europe` equals the 34 of Q41.1547 and `near` holds all of `NEAR_EUROPE`; `near`
  is true exactly where `km` is at most 80, apart from a named list of exceptions with a reason; 36 names in `raising.json`
- at least 20 cases of `names`, 10 of `ask` (USD, JPY, TWD, BHD, PKR; one unit, a rest below Meta's unit, a large sum), 24 of
  `judge`, 18 of `request` and 10 of `start`, each edge on both sides; for every row of `ask` the test calls the wire's `setAccountCap.build`
  (imported by relative path, `../../../../../../ads-wire-meta/src/index.ts`) and compares the body with `writes`
- the corrections of `order.json` stand there; `node autobuild/steps/tadf2-checks.mjs tests packages/server/test/advertising/platforms/meta/cases/judgments.test.ts packages/server/test/advertising/platforms/meta/cases/order.test.ts` passes
- `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S01c` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Map:` (how it was measured, every difference from the spec), `Cases corrected:` (ids of `order.json`), `Not clear in the spec:`

## Out of scope

- The code of the judgments (S04c, S04d, S08).

## Review

By an agent that did not see the work: measure ten countries again in your own way (DM, LC, DZ, TN, LY, IM, AG, LB, SR and one of your
choice), and work out six cases of the cap on paper, one with 0.99 and one with 1.00 left among them.
