# TADF2S05a · [after TADR] Compare with what was merged, and correct the plan

First step after the pause: `origin/main` holds TADS, TADM, TADH, TADK and TADR and is merged into this branch (by the chain session, before this step). Documents only.

**Before you compare** (main has moved by thousands of commits): `pnpm install --frozen-lockfile` before any `pnpm check`; `git fetch --unshallow origin main` before `frozen --reviewed`; one test run migrates the database `erp_test`, so nothing else runs beside it. fast-check is at 5 now: `fc.assert` is awaited, look
through `PT` for one that is not; look whether the types of `json-types` still fit the wire's and our tests. What our code needs is named for TADF2S05b.

## Outcome

Everything the later steps rely on was looked up in the merged code, each difference is written down, and each later brief that no longer fits is named with its correction. The chain session corrects the briefs and the frozen cases named here and replans before TADF2S05b starts.

## Read

- `autobuild/steps/TADF2-common.md`; of the reports only the labels `For TADR:` (`autobuild/reports/TADF2S04b.md`), `Free half:` (`autobuild/reports/TADF2S04d.md`) and `Provides:` (`autobuild/reports/TADF2S04f.md`)
- `autobuild/PLAN_NOTES.md`, "Does not fit", "Departs from the spec" and "Asks of other tracks"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1519 Q41.1545 Q41.1546.3 Q41.1548`; the spec's table "Lines this track adds to lists another track keeps"
- `docs/DECISIONS.md`: only the sections "names that differ from the specs" of TADS, TADM and TADR (`grep -n`)
- below `packages/server/src/advertising/` the exported signatures and head comments (`grep -n "^export"`), not whole files, of: `binding.ts`, `core/{steps,facts,send,apply,outcome,owned,objects}.ts`, `changes/{claim,order,record,read-back,outside}.ts`, `plans/{launch,end-days}.ts`,
  `limits/*.ts`, `sync/{structure,figures}.ts`, `managed/settings.ts`, `platforms/*.ts`; and `packages/server/test/advertising/{sim/meta.ts,platforms/shared/*.ts}`

- `autobuild/archive/TADK/reports/TADKS19.md`, "Ready message"; `The door refuses:` in `autobuild/reports/TADF2S04g.md`; the board's orders 484, 494, 502, 508, 510, 515, 517, 529, 534, 577 and 616 (`git show origin/claude/coord:state.json`, member `orders`)
- `packages/server/src/advertising/transport/reach.ts`

## Owns

- `docs/DECISIONS.md`

## What to settle

**The names to expect**, as TADS and TADR plan them (`autobuild/PLAN_REVIEW.md` of `claude/final-build-tads-e`, "Asked by the bindings and the screens" and "For the waiting tracks"; TADR's `autobuild/PLAN_NOTES.md`): look each up in the merged code; a plan is no code.

1. **Q41.1519 part by part**: each member of the three interfaces and each of the 11 points: built, under which name, or missing. `objectIds` as `{ kind, id }`; `refuse` in `core/refuse.ts`; `facts.effect` (null counts as raising), `facts.places` (every ad group; `places` null: nobody can say), `facts.foundPlaces`, `facts.account` always there; `countrySpend` on the binding. What a refusal looks like for `onError`.
2. **Money facts.** `facts.account.spentMinor`: **from the figures at the level of the account?** A sum of campaigns loses one that was deleted at Meta, and the share, and with it the limit, then comes out too large. `shareLeftMinor` filled when the change is sent; the campaign's end day from its ad sets; `ourLegalName`; `perObjectRate`.
3. **The step in doubt** (`open_step`, `bareOf`; contract section 15 of TADS). How does the read-back find the step again: does it ask `nextStep` with today's `now`? Then a reading older than 60 seconds would give `dsa_read:2` in place of the `dsa_set` that is in doubt. For the limit: does a second, lower step of the same change leave after the count started anew (ask 25), or does the change end, or hang? How does the binding say that the count fell before the limit was sent, so that the change waits for a new reading?
4. **What counts as a person's change** in `changes/outside.ts`: a budget rounded in TWD, CRC, BHD, JOD; the address `https://fb.me/` that a lead ad reads back (Q41.1550, 4).
5. **The bid now**: how the last applied bid of a campaign is read from the journal (`create_campaign`, `set_bid`), and how a change by a person would show.
6. **The simulated Meta** (`sim/meta.ts`): does its limit stop spending, refuse an amount below what is spent, start its count anew (at the first limit, late, on the 1st), show an old reading after a change, count 10 changes a day, refuse prepaid accounts? Does it tell what was spent without a limit too (`readAccountCounter`)? What is missing is `PT/run/cap-world.ts` of S10.
7. **The frame of TADR**: `HEARD_AS`, names for one fixture, `look`, `refusalOf` before the simulated platform acts, lists without a marker; planted faults per platform; the file `kit.ts` beside our speaker, which hands over `entry`, `makeSpeaker(look, traits)`, the lists of the check and our planted faults; the names of the readings in `autobuild/kpi.json`.
8. **`order.json` against the core**: each member of `facts`, each step with `from: 'core'` and each `after`. A case that is wrong is not changed here: it is listed, with the clause.
9. **Where S07 works**: the place that ends a start after a failed check, the place that cancels old changes, `shareLeft`, `pauseCampaign` and the causes it takes, the table in `watch/resume.ts` that says what ends a pause, and which of the spec's lines `main` holds already. **The key of a second change of one day:** a runner's change has the key of account, day and action (`changeKey` in `packages/ads/src/change.ts`), and a change with a key that stands there is not written again. A second limit of a day with the same `moreMinor`, or a second start of one campaign, is therefore never written. How does it get a key of its own (ask 16; planned as `runnerBasis` with a cause)? S07 needs it. **The rule of the limit** (`limits/cap.ts`, `capCounter`, `facts.cap`, `limitMinor`): walk these through the merged code with numbers, each with file and line: 950.00 at the reading, 200.00 more, 150.00 spent since: 1,150.00 leaves; the first limit of an account with 50.00 spent whose count starts anew at once, and after 14 minutes; the 1st of a month between the reading and the request, and after the next reading (whose counter does `facts.cap` hold then?);
   an account without any limit and a start; 0.40 left under an old limit of 500.00 (is a limit written that we refuse, how often, and does the pause leave at once?); figures 60 minutes behind Meta's count (1,000.00 counted, 950.00 in the figures, 1,150.00 to spend: is 1,200.00 set?); a lost answer; a limit not visible for 15 minutes. **Asks 25 to 29** of the notes, one by one. What S07 still has to build follows from it. Where a note of a change for staff is written (Q41.1550, 5; Q41.1546, 6).

10. **The location fee** (money; departure 9). Meta adds it after delivery, outside budget and spending limit, by the country in which an ad is **shown** (https://www.facebook.com/business/help/1238737454289085): Austria 5 %, France, Italy and Spain 3 %, Türkiye 5 % and from 1 January 2027 2.5 %, United Kingdom 2 %. TADS takes the table of rates (order 517): one dated table per
   platform. Planned: `platform-fees/{rates,fees,by-country}.ts` with `dearestRatePpm`, `mostWithFee` and its own `splitByCountry`, `facts.account.shareLeftMinor` already after the reserve, the cost in `tenant.ads_platform_fee_days`. Does the core read our rows through `countrySpend`, with what is unassigned at the dearest rate? (`known` is false in every row until `country_served` is confirmed.) Two questions, answered apart:
   (a) At Meta, do `shareLeft` and the funds hold back **the dearest rate of the whole table, whatever the plan names**? With 5 % and 100.00 left the limit may ask for 95.23 more, not for 100.00. A reserve by the plan's countries is worth nothing: every managed plan names the United States, so it is 0 %, and Meta reaches people elsewhere all the same. **Missing, or reckoned by the plan's countries: BLOCKED.**
   (b) While the default stands (a surcharge is our cost, below), is the fee booked as **our cost** and **not** in the customer's `bookSpend`? Order 517 plans it inside `spendMinor`. If the code does that, it stands first in the report for the chain session; not BLOCKED for this alone.
   The binding reckons nothing itself. When the table is there, say so to the chain session: only it lifts the rule of the United States.
   Tax on top (order 502, b): what do the funds hold back, or who bears it? The default in force (chain session, 25 December 2026, until the owner answers): prepaid money bears no surcharge and no platform tax, they are our cost. Say whether the merged code follows it; not BLOCKED for this alone.
11. **The rule of the United States, held by TADR** (`packages/server/src/advertising/platforms/managed-places.ts`, its wrapper and the list in `platforms/index.ts`; order 616). Asked over the merged code, best with a scratch test, by the cases of `order.json`:
   - The names: `asksForPlaces(change, lowers)`, `withPlaces(entry)`, `isHeld`, `setPlacesRuleForTests`; `lowers` from `spendEffect` of `@erp/ads` through `facts.effect`, null asks.
   - Does the wrapper ask for places at **a start, a higher budget and a later end day** too, not only at creates? By the end days of **all** ad sets that stand (one that ends before the new day is enough), and not by `fromDay` of the change?
   - Do a pause, a removal, a lower budget, an earlier and a first end day pass, also when `facts` holds no places? Does a missing plan refuse everything that raises?
   - Is the widest circle **80 km at Meta**? Is `isUsPlace` asked for every place found, before `createCampaign` and `createAdGroup` leave, whichever step looked it up? Where do the found places stand in the step's input?
   - Can a binding be registered without the wrapper? What does a step in doubt become when the rule refuses it at the read-back?
   - Creating an ad and keywords is asked too: said, not changed. A refusal keeps the step's key and only its `build` throws, so `order.json`'s "no step" means "nothing leaves".
   What is missing is named first in the report, for the chain session. **BLOCKED when a raise abroad of a managed row could leave**: a create, a start, a higher budget or a later end day. Nothing of it is built here.
12. **The door.** TADF2S04g ran all 40 kinds of request against it: only the two of `page_backed_instagram_accounts` were refused. Has `transport/` changed since (`git log` on the folder)? Then `merged.test.ts` says what is new; an entry to add is **a step of its own under the door's review**, never an edit on the way. Does `owned` answer by **kind and id** (order 510)?
13. **An account in a currency nobody knows** (TADF2S04e): the wire reads it with `cap: null`. Is it refused when it is connected or made, and does `WireContext.currencyDigits` always come from `@erp/money`? What does the core make of `invalid` `bad_currency`, which `parse` of `readFigures`, `listObjects` and `findByMarker` gives for a wrong pair, an empty list too (report and review of TADF2S04e): it is our mistake and no answer of Meta, so staff must hear of it, and it must never count as "nothing spent"?
14. **The asks of TADS** in `autobuild/PLAN_NOTES.md` (1 to 7, 13 to 16, 23, 25 to 29): each looked up in the merged code (they stood in the briefs of `claude/final-build-tads-e`; a brief is no code).
15. **TADK's points for callers**, "Ready message": 8 (an amount that rounds to 0 in Meta's unit, an ad with a form **and** a phone: `checkPlan` lets both pass; which code does the binding give before anything is sent?), 19 (a cut that is refused becomes a pause), 20 (`watchSpend` asked once more, with the raise in `inFlight`, before a raise is sent), 21 (a change sent again after a lost answer is told to `itemAfter` once), 24
   (a raise reaches Meta within 60 minutes of its verdict: our looks of up to 15 minutes and a start that waits for a limit count into that), 10 and 23 (the last 28 days, and the first day of the platform's week). Who does each: TADS, S07 or S09a, or nobody.
16. **Text length** (order 577): which number has TADS settled for Meta's main text (Q41.1197 of TADS, `text-lengths.test.ts`), 1,024 or 2,200, and does a plan meet that check before its ad is made? `P/texts.ts` is then corrected in TADF2S09a.
17. **The bell for leads** (TADF2S04h, ask 23): how does TADI read a Page's fields and hand them to `subscribeLeads`; is there a member of the binding for it (`leads.subscription`, planned in TADSS07b); which part of the product writes `subscribed_apps` in `main` by now (`grep -rn subscribed_apps packages/server/src packages/posts/src`), with which app, and does each read first? A write of `leadgen` alone, or one after an unclear reading, anywhere: named first in the report.
18. **Needs a customer must act on** carry a name and a link (`AdsNeed.{name,link}`, `core/needs.ts`): where our four get theirs.

## Done when

- **Paper, asked for by the gate word for word.** Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S05a <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Checked:` (points 1 to 18, each with file and line), `Missing behaviour:` ("none", or what, whose, and which steps wait) and **ends with `Plan changes needed:`**: the cases to correct, then every step from TADF2S05b on by its id, with "as written" or the exact correction of its brief, owned files, commands and size
- `docs/DECISIONS.md` has the heading "TADF2: names that differ from the specs" with one line for each difference, or the line that there is none
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `scope TADF2S05a` and `T` pass

`STATUS: BLOCKED`, after all other points are done, when one of these is missing: a behaviour of Q41.1519, `shareLeftMinor` when the change is sent, `spentMinor` from the account's own figures, the end day from the ad sets, **the dearest location fee held back** (point 10, a), **a key of its own for a second limit of one account on one day** (point 9; the chain session, 25 December 2026), or when **a count that starts anew after our limit leaves a change that never ends, or an old limit nobody can lower** (asks 25, 26), or when **a raise abroad of a managed row could leave** (point 11). The last is TADR's to build, the others TADS's.

## Out of scope

- Any code (S05b), and repairing or adding anything in the core.

## Review

By an agent that did not see the work: look up six of the names and all of points 2, 3 and 10 yourself.
