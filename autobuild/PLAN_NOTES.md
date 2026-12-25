# TADF2: notes on the plan

Written by the planning agent on 23 December 2026, for the chain session and for TADF2S05a, corrected the same day after review round 1; replanned on 25 December 2026 while S01a to S04a were done (the wire's currencies, spending by country, the United States only). Paths: `P` and `PT` as in
`autobuild/steps/TADF2-common.md`; `wire` is `packages/ads-wire-meta`.

## Shape

36 steps, 14 of them free and two (S04i, S04g) that need only what `main` has since fccd63fb6 (TADH, TADK). The spec's outline has 21; the split (after review round 1, `autobuild/PLAN_REVIEW.md`):

| Spec | Here | Why |
| --- | --- | --- |
| S01 | S01a, S01b, S01c | order; attacks, errors and `fields`; judgments: each about a step's size |
| S02 | S02a, S02b | the wire's extras; the dependency lines, the Page operations and the `fields` tests, which read `PT/fields.json` in `packages/server` |
| S03, S04 | S03a, S03b, S04a, S04b | 7 reads and the frame; 11 for changes and media; 9 for figures, leads, results; the manager, the extras, errors, planted faults |
| part of S08, S09, S10 | S04c, S04d [free] | pulled forward, below |
| (new) | S04e, S04f [free] | the wire's currencies (board orders 477, 502, 508); spending by country (517, 529); both change the wire package, so they stand before S04b, which speaks all 37 operations |
| (new) | S04h [free] | a Page's notices are read before `leadgen` is written; right after S04b, because the speaker follows |
| part of S05 | S04g [after TADH, in main] | the door that is in `main` over all our requests; the text limits. After a merge of `main` by the chain session |
| (new) | S04i [after TADH, in main] | the door reads a lead id of 16 or 17 digits; before S04g, whose first run found it. A change of `transport/` in a step of its own (spec, part A1), opus, read again in S18 on Fable |
| S05 | S05a, S05b | comparing (documents only, then the replan); the speaker's types and the door's test |
| S09 | S09a, S09b | about twice the size of a step |
| S10 | S09c, S10, S07 | the cases of the limit are corrected under TADS's merged rule before the steps are built; S07, a proof only, stands after S10 |

**What is free.** S01 to S04 are free, as the spec's writer says: they need the wire in `main` and types quoted in the spec. **Pulled forward:** `P/countries.ts`, `P/names.ts`, `P/fresh.ts`, `P/person.ts` (the table of Q41.1553, 4), `P/pages.ts` and `P/cap.ts`. They take plain values and no planned type, so they
stay as they are; each brief says who calls them later. `P/cap.ts` is a step of its own on opus: since 25 December 2026 it holds the looks over 15 minutes, the second request and the check before a start; how much may be spent is TADS's.
**Not pulled forward:** `raising.ts` (its shape is read by TADR's live frame and import test, not yet written; its expected content is frozen in S01c), `live.json` (TADR's `readLive` decides its form), `onError` (its types are TADS's), `nextStep` (needs `defaultStep`).

**Unused code.** `pnpm check` has no check for files without an importer (no orphan rule in `.dependency-cruiser.cjs`, no knip), and a new folder below `packages/server/src` needs no entry in a list. So the pure files may stand without an importer.

**Side by side, only in separate checkouts** (two builders in one tree break each other's `scope`, log and full verify; the tool itself runs steps in list order, and a full `pnpm verify` always has its container alone): S01a, S01b, S01c; after S04a the row S04e, S04f, S04b, S04h; then S04c, S04i, S04g, S04d. Later: S06 beside S08; S14 and S15 beside S13;
S16 beside any after S10; S18 beside S19.

**The gate.** `skip_verify` everywhere. `verified` asks for the line `Verify: exit 0` and reads the end of the builder's own log `.tmp/tadf2-verify-<step>.log`, which may not be older than the newest change of code. The acceptance step's gate does not run `pnpm verify`: it takes longer than 1,000 s, and that limit is never raised. It reads the
record of the builder's run (`fullrun`) from a copy, because every `verify.mjs --only` empties `.tmp/verify`; after the review the age is not compared any more. The KPIs of S21 are run once by the builder and compared with their record (`kpis`). S05a changes documents only and has no full run; S05b runs it over the merged `main`.

**`protect`.** `ab.mjs` hashes the protected paths with one `git add`: if one of them does not exist, nothing is protected and nothing is said. When the plan is changed, list only paths that exist when the step starts.

**`scope`** reads the paths in backticks under "## Owns" of the brief (`P/`, `PT/`, globs). Correcting a brief corrects the check. `docs/DECISIONS.md` and `autobuild/FINDINGS.md` may always gain lines.

**`autobuild/RULES.md`** says that no host but npm and GitHub is reachable; Meta's pages are. `TADF2-common.md` says so. RULES.md was not edited.

## Warnings of `validate`

- "milestone M1 has 16 steps but no integrate step": S04b runs the whole speaker and gathers its open points, S04d closes the free half in its report, and S05a, the first step after the pause, is the `integrate` step that corrects the later briefs.
- "protect names paths that do not exist now" (`P/cap.ts`, `P/texts.ts`, `P/live.json`; seven steps after the pause): right, S04d, S04g and S08 make them before those steps start.

## Departs from the spec

`autobuild/SPEC.md` is unedited. Where the plan goes beyond or against it, always to the side where less can be spent:

1. **What a limit asks for** (Q41.1548, 2 and 4: spent plus `moreMinor`). **Meta's count at the last complete reading plus `moreMinor`** (`facts.cap`, TADS's contract section 12; order of 25 December 2026), never a live count plus the rest. 950.00 at the reading, 200.00 more, 150.00 spent since: 1,150.00. By the spec, and by our own earlier plan while the figures had not seen the 150.00, it was 1,300.00. The share, the fee and the room of other accounts are the core's.
2. **`cap_before` once for each reading** (before: again after 60 seconds). It no longer decides the amount; it shows a count that started anew and a limit that would leave nothing.
3. **When a limit counts as not set** (Q41.1548, 3: the one read right after it). The wire's note says that a cap works after about 15 minutes. It is looked at every 60 seconds for 15 minutes before `not_confirmed`; and after an account's first limit with spending before it once more at 15 minutes, because the count may start anew late. The change stays in flight
   all the while, so no start slips in.
4. **Less than one whole unit** (Q41.1548, 3: 0 is written as 0.01; a decision of the chain session, 23 December 2026). With less than one whole unit in `moreMinor`, 0 included, no limit is sent (`share_used_up`): whether Meta takes `"0.40"` stands on no page, and 0 means "no limit". The core pauses the campaigns of the account (its rule 6, cause `funds`); the pause with a cause of our own is gone.
5. **A failed limit and a launch** (Q41.1548, 8: the start waits while one is open). It waits until one is applied, and 15 minutes after the first; a start whose `check_cap` says no waits too. All of it is TADS's since 25 December 2026; S07 proves it with our binding.
6. **What is cancelled** (Q41.1548, 7): the core's rule. Not one that is under way, because its looks back must end.
7. **`listLeads` without the Page's token** is answered 190 by the speaker, though Meta's guide does not demand the token there: Q41.1551, 1 wants it, so its absence must show.
8. **`readDsaDefaults`** takes an answer only with the `id` of its account; the spec names no such check.

9. **Accounts we pay for show ads in the United States only** (a rule of the chain session, board orders 484, 517 and 529; the spec allows every place). Reason: the location fee, below. Creating a campaign or an ad set and starting one is refused with `place_not_allowed` before any request, by the places of the plan and again by Meta's own place data after the search. A circle needs its
   centre in a coarse box of the 48 states, Alaska or Hawaii and at most 80 km (the kernel's and the wire's limit). The boxes let Toronto, Montréal, Vancouver, Monterrey, Nassau and others pass (TADR lists them); accepted as "coarse". Connected accounts are not touched. Q41.1547 (payor, beneficiary) is built in full, for connected rows and for the day the rule is lifted: its 25 managed cases of `order.json` run with `managedPlaces` `any`. **The rule is held once, in TADR's `platforms/managed-places.ts`, which wraps every binding (order 616); this track writes no copy.** Ours are `isUsPlace` in our entry of the list (S04c, `P/countries.ts`; S08) and the cases of `order.json`, played through the wrapped binding (S08, S09a, S09b). **Starting** is added here to "create and change": a campaign from before the rule would spend too; so are a higher budget and a later end day. What pauses, removes, cuts or ends is never asked for places, also when nobody knows the plan. One constant
   (`MANAGED_PLACES`, TADR's) holds the rule; the shared start registers no binding without it, and S05a ends BLOCKED when a raise abroad could leave. It lowers the danger and does not end it: Meta also reaches people elsewhere.
10. **An unknown currency is never an amount** (orders 477, 502, 508): stricter than Q41.710 as built, where the wire let one pass. S04e.
11. **PKR: Meta's count is rounded down** (the chain session's strict line). Meta counts hundredths, we whole rupees. `getAccount` rounds what was spent up, so "spent plus 20" let 20.60 out. `readAccountCounter` (S04h) rounds down: 10,040 hundredths are 100, the limit 120.00, and 19.60 are left. The unit taken off and the least share of two rupees are gone, and `pkr_share_1` is right as it was.
12. **No text that either check refuses** (order 577): a main text above 1,024 characters is refused with `text_too_long` before an upload, though Q41.1550 and `checkPlan` (2,200) let it pass. S04c (cases), S04g (`P/texts.ts`), S09a, S12. It is S09a that makes ads, not S09b.
13. **The bell for leads** (Q41.1551, 1; Q41.1556, 1: `subscribeLeads` "names only `leadgen`"). That can take away the messages, comments and mentions other parts of the product get through the same app. S04h: read first, write what was read and `leadgen`, nothing after an unclear answer, never a DELETE. The contract's type stays; the operation throws without the reading.
    Q41.1556, 1 says "our app cannot take the inbox's messages away": true for two apps only. With one app the binding already registers no `subscribeLeads` (Q41.1556, 2); the posts (part 47) are a third user nobody named.
14. **Our own payer name above 512 characters goes to staff** (review of S04c; the table of Q41.1553, 4 sends every `dsa_name_too_long` to the tenant). `our_name_too_long`: `staff`, `our_name`, `wait`. S04d, because nothing calls the pieces before S08.
15. **A zip Meta files under `US` that lies elsewhere** (review of S04c). Puerto Rico and Guam: no fee in Meta's table, no European names, so it costs nothing if `isUsPlace` takes them; as `PR` and `GU` they stay refused. What could matter are zips of military post (096.. in Italy, 098.. in Türkiye). The dearest rate is held back whatever the plan names, so the money is covered; live point `us_zip_abroad` (S08, S16), nothing is built before its answer.
16. **The door is changed after all** (Q41.1552, 3: "no entry is added to the door"). No path is added, but the door could not read a bare `lead_id` above 9,007,199,254,740,991, which Meta's page asks for and the wire sends. S04i. The planning run and the door's own test had read the written fixture, where the number stands as `{"$int": ...}`, and not the request that is built. Q41.1552, 1 names the dataset alone for `sendResults`: the lead ids belong there too.

## The location fee

Source: Meta, "About location fees for ads on Meta technologies", https://www.facebook.com/business/help/1238737454289085, read on 24 and again on 25 December 2026. "Your ad budget or spend cap doesn't cover any location fees"; "the fee is added after your ads are delivered"; 100 dollars of ads shown in Italy are billed as 103. Austria 5 %, France 3 %, Italy 3 %, Spain 3 %,
Türkiye 5 % through 31 December 2026, then 2.5 %, United Kingdom 2 %. It goes by where the ad is delivered, not by the advertiser's address, and leaving a country out is no guarantee. The list may change.

**Not confirmed, two facts:** (1) whether `amount_spent` and the daily figures hold the fee; (2) how VAT on top is reckoned (on the ads, or on ads and fee). No tool can ask: both show on a bill only. TADF2-9 of `docs/HUMAN_TODO.md` (written by S04e). S16 prints the spending by country beside the account's figures.

**Whose work.** TADS holds one dated table of rates per platform, and `shareLeft` and the funds hold back the **dearest rate of the table, whatever the plan names**: by the plan's countries it would be 0 % for every managed plan (100.00 left is a limit of 95.23 more). Orders 494 and 517 say "of the plan's countries"; the chain session corrected that on 25 December 2026. While surcharges are our cost, the fee stays out of the customer's `bookSpend`. Looked for on 25 December 2026 in the briefs and code of the tracks of TADS, TADM and TADY: nothing yet, and again nothing in `claude/final-build-tads-e` at b302a2a51. S05a ends BLOCKED when it is missing. The binding reckons nothing; the wire gives it
`metaAds.readSpendByCountry` and `splitByCountry` (S04f), in the shape of TikTok's track (`claude/final-build-tadt2`, 13b1a1a93, TADT2S02b). `known` is false in every row until `country_served` is confirmed by a bill (`COUNTRY_IS_SERVED`, TADF2-10). Two places differ from there: for the day the constant is true, `known` comes from the list of ISO 3166-1, not from two letters; and `differs` leaves out what rounding explains.

## What of S05a and S08 to S10 could come forward (looked at on 25 December 2026, after TADH and TADK landed)

- **Taken:** the door over all requests, the ids it wants, the text limits, the proof that `PlanPlace` fits our pure files (S04g).
- **Not taken:** `nextStep` with `defaultStep` and `refuse` (S08 to S10: TADS's), `raising.ts`, `live.json` and the registration (TADR's `raising-list`, `live-file`, `index`: planned, not merged), `onError` (TADS's types), the speaker's types (TADR's TADRS01a, in work). Each would be written again.
- **The rule of the United States** (order 616, decided 25 December 2026): `P/us-only.ts` and `raisesSpending` were taken out of S04c before it was built. What stays with us is `isUsPlace`.

## Does not fit

Where the spec does not fit the code in `main` (or the contracts of the other tracks as read on their branches), and what the plan does.

1. **"Asked" of a cap, Q41.1548, 3.** The spec makes one exception, the amount 0. `wire/src/change.ts` (`capText`) writes the smallest unit for **every** amount that rounds down to 0 in Meta's unit. That happens above 0 where Meta's unit
   is coarser than ours: TWD, CRC (whole at Meta, two digits with us), BHD, JOD (hundredths, three digits): 50 minor units of TWD go out as `"1"`, read back 100. By the spec's words that is "higher than asked", so a right cap would end as `not_confirmed`.
   Since departure 4 less than one whole unit is never asked for, so the case cannot arise any more. What stays: "asked" is what the wire writes, rounded down in TWD, CRC, BHD and JOD; S01c freezes that, and S04d reads it from the wire's own request, without a second table of currencies.
2. **`cap: null` has two meanings.** `wire/src/accounts.ts` (`readCap`) gives null for "no cap" and for a currency Meta does not list. Q41.1548, 1 reads it as "first cap". Harmless: `setAccountCap` throws for such a currency and no start is allowed. S04d says it.
3. **A count that starts anew late**, after the change is `applied` (more than 15 minutes after the first limit): caught by `check_cap` before each start and by the core's next complete reading (about an hour), which writes a lower limit; until then a campaign that runs is held by the guard alone. Departure 3 closes the first 15 minutes. A case in S04d, a question in S19.
4. **Our own figures.** (The first limit rests on Meta's own count since 25 December 2026, `readAccountCounter`; the figures still decide the share, which comes out too large when they are too low.) Q41.1519 wants `spentMinor` from "our own figures"; TADS's brief TADSS16 (c96fa22df) still takes "campaign sums of the account plus `spent_archived_minor`". The wire's note `readFigures` says that sums of campaigns lose deleted objects, and Q41.1555, 1 counts money at the account. With a campaign
   deleted at Meta the sum is too low, Meta refuses the limit, and the first limit fails every day. S05a ends BLOCKED when it is still so.
5. **Codes of rights, Q41.1553, 4.** "Compares the number after `100/` or alone" misses what Meta sends for rights: `wire/src/errors.ts` (`vendorError`) writes `<code>/<subcode>`, so 200 with a subcode is `200/1870034`. Done: S01b and S04c compare 10 and 200 to 299
   before the slash, the long numbers on either side.
6. **"Each fixture is heard as its own `input`", Q41.1504.** `unheard.json` holds members that are never sent. Meta's requests also hold members in another form or only sometimes: the cap is one sum of two members (`change.ts`), `sales` and `visits` are one goal (`campaign.ts`), `max_clicks` and
   `max_conversions` one strategy (`bid.ts`), e-mail and phone are hashes (`results.ts`), `startDay` is left out for today (`create.ts`, `runOf`), languages are dropped when one has no number (`targeting.ts`). Done: a local list `HEARD_AS`, each entry with its reason, and names for a single
   fixture in `unheard.json` (S03a, S03b). An ask of TADR.
7. **`hear(request, { asPage })` knows no account, Q41.1503.** A request that names only an object (`setBudget`, `wire/src/change.ts`) says neither currency nor zone, so its amount cannot be heard in minor units. Done: `metaSpeaker(look)`, a function that gives a `Speaker` with a look-up of the world. Fits TADR's type; `runWith`
   must hand over the world first.
8. **A refused Page call, Q41.1551, 2.** `Speaker` can throw or translate a result, but the simulated platform acts in between: a form asked for without the Page's token would exist there. Done: `refusalOf(heard, look)`, asked before the world acts (S04a, S11). An ask of TADR.
9. **Lists without their marker.** `findByMarker` and `findAccounts` send no marker (`wire/src/objects.ts`, `manager.ts`); the wire filters by itself. The simulated platform must answer such a `Heard` with all objects, archived ones too. An ask of TADR.
10. **Is there a cap on the bid now, Q41.1549 (`bid_no_way_back`).** Nothing at Meta says it: `WireObject` has no bid (`wire/src/wire.ts`), and the kernel's `set_bid` holds only the new one (`packages/ads/src/change.ts` in `main`). Done: the last applied bid of our journal (S09b); unknown or changed by a person: refused. Harmless while `bid_unit`
    is open, because every amount is refused.
11. **Rounded budgets.** In TWD, CRC, BHD and JOD a budget reads back lower than set. TADS has it now in both places: the read-back (TADSS17) and `changes/outside.ts` (TADSS14b, "the fraction a currency loses"). S05a looks. **Not** there: a lead ad reads back `https://fb.me/` as its address (`wire/src/ad.ts`, `FORM_LINK`), which Q41.1550, 4 says is no change
    by a person.
12. **Fixtures of the extras, Q41.1544.** `wire/test/conformance/run.ts` calls every folder it does not know a problem, and `account-of.test.ts`, `runner.test.ts` count 31. Q41.1504 wants the extras in the same `test/fixtures/`. Done: a second run for the extras; the line "31 of 31", which `docs/HOWTO.md` names, stays (S02a).
13. **`META_EXTRA_NOTES` "in the same file"**: one list for two objects in two files. Done: `src/extra-notes.ts` (S02a). And `createAdOnInstagram` "is the request of `createAd`" needs one shared inner function in `src/ad.ts`, which the spec does not list among the changed files (S02b).
14. **Key of the first read of names**: the table of Q41.1545 has `dsa_read:<n>`, Q41.1547, 2 starts with `dsa_read:2` for the second. Settled: `dsa_read:1`.
15. **The step in doubt and a reading that ages.** `nextStep` is to give the same step for the same `done`; with the rule of 60 seconds it also depends on `ctx.now`. After a lost answer to `dsa_set` the core asks for the step again (TADSS17) and would get `dsa_read:2`. For the limit it is gone since 25 December 2026: `cap_before` belongs to a reading, and a step in doubt needs the `facts.cap` of the moment it left (ask 30). The spec has this for the names already (Q41.1547, 2).
    S05a, point 3, looks how the core finds the step; an ask of TADS. (What stood here before is settled: since c96fa22df TADS's briefs carry all of Q41.1519, `autobuild/steps/TADS-part-a.md`, the end day from the ad sets and keys by object among them.)
16. **A city near the border, Q41.1547, 1.** Only a radius counts in a neighbouring country. Whether a city without a radius shows ads beyond the border stands on no page (live point `city_no_radius`). Not changed: Meta would refuse the ad set (100/3858079), nothing is spent. A city in CH is a case of `order.json` and expects no names.
17. **Step kinds.** The spec calls S05 `docs`; S05a is `integrate`, so that its report has "Plan changes needed:".
18. **A simulated limit.** TADS's simulated Meta (TADSS08a) knows `cap: null` until a limit is set, and no more: spending does not stop at it, an amount below what is spent is taken, the count never starts anew. Q41.1548 cannot be proven with it. An ask of TADS, planned as TADSS08c; what is missing then, S10 builds as `PT/run/cap-world.ts`.
19. **Where B4's faults live.** Twelve faults are named, and no file for them: seven and S13's three are mistakes of the binding (`faultyBinding`, S12), two of the core (`stop_time_believed`, `object_rate_holds_account`), which need a seam in tests. TADR's `--plant` has only the shared ones. An ask of TADR.
20. **A new ad set beside ad sets without an end day, Q41.1546, 5.** When none of them has one and the change names a day, the spec can be read as `end_day_unknown` or as the day of the change (review of S01a). Settled: `end_day_unknown`, nothing sent. When some have one, the earliest known counts. Cases in S01c, code in S09a (`P/end-days.ts`), used by S09b.

21. **What `checkPlan` lets pass and the wire throws on** (TADK's ready message, point 8): an amount that rounds to 0 in Meta's unit, an ad with a form and a phone. S05a, point 15 settles the code, S09a refuses. An address in capitals: repaired in the wire (S04e, TADK-F4); half a character in an address is TADK's (TADK-F5).
22. **The door and `breakdowns`.** Run on 25 December 2026 over all 105 build fixtures with the door of fccd63fb6: `readSpendByCountry` passes. Refused are `readPageInstagram` and `createPageInstagram` alone, as the spec has it (**wrong for two more**: `sendResults` with a long lead id; S04i). No entry is needed. S04g makes a test of it.
23. **Places the core looks up.** The rule of the United States needs the found places in `facts` before the next step is asked for. Whether the merged core gives them: S05a, point 11.

## Asks of other tracks

For the chain session to pass on; nothing here was sent by this agent. TADS as read at c96fa22df, TADR's spec at f985cb64d. **On 25 December 2026** the asks 1 to 7 stand in the briefs of `claude/final-build-tads-c` (270c4ba64), which chain E goes on with as `claude/final-build-tads-e` (b302a2a51; TADM: `claude/final-build-tadm-e`, TADR: `claude/final-build-tadr`; the older branches of these three are not built on any more): 1 in TADSS22a (09b, 13b, 16), 2 in TADSS20b, 3 in TADSS08c, 4 in 03b, 10c, 15a and 17 (`open_step`), 5 in 15a, 15c, 18b, 19c, 20b and 24a, 6 in 14b, 7 in 13b, 15b and 23b. S05a looks them up in the code.

**TADS**

1. TADSS16: `facts.account.spentMinor`, and with it the first limit, from the figures at the level of the account, not from sums of campaigns (point 4).
2. TADSS20b: the job that proposes a limit reads the account's figures first; `shareLeft` rests on figures up to 24 hours old.
3. TADSS08a: traits of Meta's limit: spending stops at it; refused below what is spent; the count starts anew at the first limit, late, or on the 1st; an old reading for a while after a change; the eleventh change of a day; a prepaid account (point 18).
4. TADSS17: a step in doubt is found again as it was sent, by the `now` of its sending or by its key (point 15).
5. A `set_account_cap` whose journal holds the step `cap` is never cancelled, neither by a newer one nor after 24 hours (departure 6).
6. TADSS14b: at Meta the address `https://fb.me/` of an ad with a lead form is no change by a person (point 11).
7. **Replaced by 25 to 29:** TADS builds the pause for a used-up share itself. (Before:) for the used-up share S07 needs three things as TADS plans them now; none is new work, they should only not change: `shareLeft(tx, { accountId })` callable from the end-days job and from the record (TADSS13b), `pauseCampaign` with a cause `system_<code>` that cancels no open change (TADSS15b), and the table of causes in `watch/resume.ts`, to which a
   later track adds one line with a condition of its own (TADSS23b).

**TADS, new on 25 December 2026** (numbered on after 12)

13. New: the table of rates, and its **dearest** rate held back at Meta whatever the plan names (above; orders 494 and 517); the fee booked as our cost while the default stands.
14. New: an account in a currency `@erp/money` does not know is refused when it is connected or made; `currencyDigits` comes from `@erp/money` alone.
15. New: `owned` answers by kind and id (order 510).
16. New: a second runner's change of one day gets a key of its own. `changeKey` (`packages/ads/src/change.ts`) hashes account, `{ kind: 'runner', day }` and the action, so a second `set_account_cap` with the same `moreMinor`, or a second start of one campaign (TADSS23b allows four a day), is the first one again and is never written. The basis `test` has a counter in its id; `runner` has none. Planned by TADS since: the cause of the key is `<received>:<the limit it would set>`; S07 proves it with "50.00, 0.40, 50.00 left on one day".

**TADR**, before its S02 and S06 freeze the frame (S04b's report brings the final list)

8. The speaker's check takes a list of members that are sent in another form, and names for a single fixture (point 6).
9. `runWith` gives the speaker a look into the world: currency, digits and zone of an account or object, the Page of a form (point 7).
10. A speaker may refuse a request before the simulated platform acts: `refusalOf` (point 8).
11. `findByMarker` and `findAccounts` may arrive without their marker; the simulated platform then answers with all objects (point 9).
12. Planted faults can be registered per platform, faults of the binding and of the core included (point 19); and the names under which `ads-bindings.mjs` writes a platform's readings to `autobuild/kpi.json` (`kpis` accepts `KAD26` and `KAD26:meta`).

**TADR, for its shared rule of the places** (`platforms/managed-places.ts`, order 616; its draft at 6a79b0478 has 17 to 19), six lines, all sent and all taken (its N1 to N9, 25 December 2026)

17. Asked for places at a create, **a start (any object), a higher budget and a later end day**; by the end days of all ad sets that stand (one that ends before the new day is enough), never by the change's own `fromDay`.
18. Never asked: pause, removal, equal or lower budget, equal, earlier or first end day, **also when `facts` holds no plan**; what raises without a known plan is refused.
19. Meta's widest circle is 80 km; `isUsPlace({ id, label })` comes from our entry (`P/countries.ts`), and it is asked for every found place in the input of `createCampaign` and `createAdGroup`, whichever step looked it up.
20. No binding can be registered past the wrapper: `registerAdsBinding` with a bare one is refused, or a test over every caller fails (not in the draft).
21. A step in doubt that is rebuilt for its read-back is not refused by the rule: else a start that may have arrived stays `unknown` for good (not in the draft).
22. The 24 new managed cases of our `order.json` are played through your wrapper in TADF2S08; please keep a way to play a binding without it in a test, for the day the rule is lifted.

**TADI, new on 25 December 2026** (its TADIS09b and TADIS11c call `subscribeLeads` with the Page alone; with our wire that now throws)

23. **Never write a Page's notices without reading them first.** At Meta `subscribeLeads` with `{ identityId }` alone throws. For each Page: (a) read `metaLeadSubscription.readPageFields` with the Page's token (`readWire`, `{ pageId }`); (b) hand the answer to the binding (`P/lead-subscription.ts` in TADF2S08; the optional member `leads.subscription` of `AdsBinding` is with TADS for TADSS07b); it gives nothing to do, or `subscribeLeads` with `{ identityId, seen }` within 60 seconds, or the need `lead_subscription`.
    After an unclear answer **no request leaves**: `subscribed_at` stays empty, the Page is polled every 5 minutes, and it is read again after a day. After a lost answer read again, never send blindly. **Every subscribed Page is read once a day** (in place of "again after 30 days"); a write follows only when `leadgen` is missing. The reading and the write stand under the lock for the Page (24). A test: a Page with `messages` and `feed` under our app keeps both.

**The chain session**

24. **Settled on 25 December 2026.** One app of Meta may serve the inbox, the posts and advertising, and two of them writing at the same moment can lose a field. One helper in the server, one lock for each Page id whatever the tenant, built by TADI as its first new step in a neutral place of `packages/server`; the posts and the inbox take it at their next track. Until then our daily reading repairs a lost `leadgen` within a day, and polling brings the leads meanwhile: accepted. No line in `docs/HUMAN_TODO.md`.

**TADS, on its rule of the limit** (cd34e15db; contract section 12, TADSS10c). It fits, and it is safer than what we had: money spent while a change waits, a reset on the 1st, the dearest rate and a lost answer come out right by its reckoning. Five lines to send on

25. A count that starts anew **after** the limit was set: 50.00 spent, 100.00 more, limit 150.00, count 0: 50.00 too much can leave (later 950.00 and 200.00: 950.00). Please let a second step of the same change leave when its `limitMinor` is **lower** than the one it set, although the count is lower than at the reading; TADSS10c refuses it, and the change is under way, so nothing else may correct it either.
26. `facts.cap` must be that of the **newest** complete reading at each claim. If it stays "of the reading the change was worked out from": read at 950.00 on the 31st, count 0 on the 1st, the same 200.00 wanted: the change stays as it is and is refused each time, while the old limit of 1,150.00 lets 1,150.00 out.
27. An account **without** a limit (`limitMinor` null) counts as "leaves 0", so the caps fit and a start is claimed; at Meta no limit means no end. Please: no managed start before a limit was applied, at Meta 15 minutes after the first; and a start our check refuses waits, it does not end.
28. Figures can be behind the count although the count is read first (`figureDelayMinutes` 60 at Meta): 1,150.00 to spend, count 1,000.00, figures 950.00: share 200.00, limit 1,200.00, 50.00 too much. Take the count of a reading at least that much older. (Ours had the same gap.)
29. A lowering cap below one whole unit (0.40; 0 in a new account, which is "no limit" at Meta) is refused by us, `share_used_up`: please do not write it but pause at once, else every 60 minutes one is refused with an alarm.

**Order changed, 25 December 2026** (chain session: do not build on the cap's contract until TADS has answered the five cases, points 25 to 29): S04c, then the merge of `main`, then S04g, then S04d. S04g no longer needs S04d and protects no `cap.ts`.

**The verdicts of TADS on 25 to 29** (25 December 2026, on paper, its models still run; **S04d is not started before the chain session writes "confirmed"**):

| | Verdict | With us |
| --- | --- | --- |
| 25 | true; a step whose limit is lower than the one that stands always leaves, also as a second step of the same change and under a new `counterId` | `limitAgain` is always lower (S04d); it leaves (S09c, S10) |
| 26 | taken: every judgement, the claim's too, by the newest complete reading | S10: a look belongs to a reading; ask 30 follows from it |
| 27 | taken: the binding says what "no limit" means; no managed start before a limit is applied and works; a refused start waits | S08 says it; S07 only proves it |
| 28 | true: spent is the higher of our figures and the count | nothing to change in `P/cap.ts`: the share is an input; ask 31 |
| 29 | taken: below one whole unit the account is paused at once, nothing is written, no repeating alarm | our refusal `share_used_up` stays as the second net |

**What another result of their models would change in S04d:**

- **25, a lower second step does not leave after all:** `limitAgain`, its list `again` and the answer `'again'` of `judgeCap` go; a count that fell then ends the change. If it may leave but only from a new reading: `limitAgain` goes, `limitFor` does it.
- **26:** nothing: which reading counts is the caller's.
- **27, the binding itself must hold the 15 minutes:** `mayStartUnder` gets the time since the first limit; else nothing.
- **28, another word for "spent":** nothing in the form; only if the limit no longer rests on Meta's count but on the higher of both, the rows `grown_since` and `live_ahead` change.
- **29, another least amount than one whole unit** (the platform's smallest daily budget): `limitFor` and `limitAgain` get it as a number; the rows `one_unit`, `below_unit` change.
- **Only one thing would turn the file over:** a limit that is not "count of a reading plus `moreMinor`".

**Two more for TADS**, found while working the verdicts in:

30. "Newest complete reading" must not reach a limit that has **left**. 950.00 at the reading, 200.00 more, 1,150.00 sent, the answer lost, then a complete reading of 1,100.00: `nextStep` for the step in doubt (TADSS17, `ctx.now` = `open_step.at`) would now say 1,300.00, so the right 1,150.00 counts as not applied, and 150.00 too much may be sent; or it gives another key and the row stays `unknown` for good. Please give a step in doubt `facts.cap` as it was at `open_step.at` (its limit and count stand in `noted`).
31. "The higher of figures and count" compares two sums that must begin on the same day. An account that had spent 300.00 before our figures begin has a count 300.00 higher for good: with 250.00 received its share is 0 for ever, and its campaigns stay paused. Safe, but a right limit is refused for good. Please compare what both grew since the account's first complete reading, or say that such an account is never taken as managed.

**TADC** (open list, 25 December 2026)

32. Results with lead ids above 9,007,199,254,740,991 leave the door only with TADF2S04i in `main`; before it such a batch is refused whole, with the alarm `wrong_account` for the tenant. Give each lead id of a batch in `objectIds`, as **text** and never as a number, beside the dataset, and only when it is a lead of this tenant's own account. One that is not vouched for stops the whole request, so leave it out before the batch is built.

**25 December 2026, 08:45 UTC.** S04g is closed; its saved patch is taken out again (its content is in the step's commit; order 13: no patches of failed attempts are archived). New step **S17a**, finding TADF2-door-2, right before the two Fable reviews; its details are with the chain session, not here (order 685). TADF2-door-3 (low, money, a manager call) is with the chain session for TADM.
