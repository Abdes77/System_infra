# TADF2: notes on the plan

Written by the planning agent on 23 December 2026, for the chain session and for TADF2S05a, corrected the same day after review round 1. Paths: `P` and `PT` as in
`autobuild/steps/TADF2-common.md`; `wire` is `packages/ads-wire-meta`.

## Shape

30 steps, 11 of them free. The spec's outline has 21; the split (after review round 1, `autobuild/PLAN_REVIEW.md`):

| Spec | Here | Why |
| --- | --- | --- |
| S01 | S01a, S01b, S01c | order; attacks, errors and `fields`; judgments: each about a step's size |
| S02 | S02a, S02b | the wire's extras; the dependency lines, the Page operations and the `fields` tests, which read `PT/fields.json` in `packages/server` |
| S03, S04 | S03a, S03b, S04a, S04b | 7 reads and the frame; 11 for changes and media; 9 for figures, leads, results; the manager, the extras, errors, planted faults |
| part of S08, S09, S10 | S04c, S04d [free] | pulled forward, below |
| S05 | S05a, S05b | comparing (documents only, then the replan); the speaker's types and the door's test |
| S09 | S09a, S09b | about twice the size of a step |

**What is free.** S01 to S04 are free, as the spec's writer says: they need the wire in `main` and types quoted in the spec. **Pulled forward:** `P/countries.ts`, `P/names.ts`, `P/fresh.ts`, `P/person.ts` (the table of Q41.1553, 4), `P/pages.ts` and `P/cap.ts`. They take plain values and no planned type, so they
stay as they are; each brief says who calls them later. `P/cap.ts` is a step of its own on opus: since the review it holds what is asked, looks over 15 minutes and three rules stricter than the spec.
**Not pulled forward:** `raising.ts` (its shape is read by TADR's live frame and import test, not yet written; its expected content is frozen in S01c), `live.json` (TADR's `readLive` decides its form), `onError` (its types are TADS's), `nextStep` (needs `defaultStep`).

**Unused code.** `pnpm check` has no check for files without an importer (no orphan rule in `.dependency-cruiser.cjs`, no knip), and a new folder below `packages/server/src` needs no entry in a list. So the pure files may stand without an importer.

**Side by side, only in separate checkouts** (two builders in one tree break each other's `scope`, log and full verify; the tool itself runs steps in list order, and a full `pnpm verify` always has its container alone): S01a, S01b, S01c; after S02b the row S03a to S04b beside S04c and S04d. Later: S06 beside S08; S14 and S15 beside S13;
S16 beside any after S10; S18 beside S19.

**The gate.** `skip_verify` everywhere. `verified` asks for the line `Verify: exit 0` and reads the end of the builder's own log `.tmp/tadf2-verify-<step>.log`, which may not be older than the newest change of code. The acceptance step's gate does not run `pnpm verify`: it takes longer than 1,000 s, and that limit is never raised. It reads the
record of the builder's run (`fullrun`) from a copy, because every `verify.mjs --only` empties `.tmp/verify`; after the review the age is not compared any more. The KPIs of S21 are run once by the builder and compared with their record (`kpis`). S05a changes documents only and has no full run; S05b runs it over the merged `main`.

**`protect`.** `ab.mjs` hashes the protected paths with one `git add`: if one of them does not exist, nothing is protected and nothing is said. When the plan is changed, list only paths that exist when the step starts.

**`scope`** reads the paths in backticks under "## Owns" of the brief (`P/`, `PT/`, globs). Correcting a brief corrects the check. `docs/DECISIONS.md` and `autobuild/FINDINGS.md` may always gain lines.

**`autobuild/RULES.md`** says that no host but npm and GitHub is reachable; Meta's pages are. `TADF2-common.md` says so. RULES.md was not edited.

## Warnings of `validate`

- "milestone M1 has 11 steps but no integrate step": S04b runs the whole speaker and gathers its open points, S04d closes the free half in its report, and S05a, the first step after the pause, is the `integrate` step that corrects the later briefs.

## Departs from the spec

`autobuild/SPEC.md` is unedited. Where the plan goes beyond or against it, always to the side where less can be spent:

1. **What a limit asks for** (Q41.1548, 2 and 4: spent plus `moreMinor`). `moreMinor` is fixed when the change is written, the spending is read when it is sent: with 950 spent and a share of 200 the change says 200; 150 more are spent while it waits; 1,300 would be written, 200 more than spent, though 50 are left. Asked for is spent plus the
   smaller of `moreMinor` and `facts.account.shareLeftMinor` (TADS fills it when the change is sent, TADSS16); an unknown share is refused (`share_unknown`).
2. **How old `cap_before` may be** (Q41.1548, 2: "the one read in this same change"). At most 60 seconds, as for the names; else it is read again. An old number is too low, Meta refuses a limit below what is spent, and the old, higher limit would stay.
3. **When a limit counts as not set** (Q41.1548, 3: the one read right after it). The wire's note says that a cap works after about 15 minutes. It is looked at every 60 seconds for 15 minutes before `not_confirmed`; and after an account's first limit with spending before it once more at 15 minutes, because the count may start anew late. The change stays in flight
   all the while, so no start slips in.
4. **A share that is used up** (Q41.1548, 3: 0 is written as 0.01; a decision of the chain session, 23 December 2026, in place of an earlier "one whole unit"). A limit never asks for more than spent plus the share left, not by a cent. With less than one whole unit of the currency left, 0 included, no limit is changed (`share_used_up`): whether Meta takes `"0.40"` or
   `"0.01"` for 0, "no limit", stands on no page. Instead the core pauses our campaigns of the account (`system_share_used`), starts are held, and the next limit is asked for when one whole unit is left again. The old limit stands meanwhile, so the pause protects the money. No live point lifts this. A binding cannot pause: S07 does it in the job that would propose the
   limit (`plans/end-days.ts`, which sees `shareLeft`) and where a refused limit is recorded.
5. **A failed limit and a launch** (Q41.1548, 8: the start waits while one is open). It waits until one is applied. By the spec's words the start would go on after a failed one, run into `check_cap` and end `failed` for good. And a limit that is too high at the start gives a new limit and a waiting start, at most twice a day.
6. **What is cancelled** (Q41.1548, 7: older ones that were not sent). Not one whose journal holds the step `cap`, because its looks back must end. The cancelling after 24 hours raises `cap_failed`: 17/1885172 is class `quota`, the core repeats it hourly and never asks the binding, so Q41.1548, 5 ("every one that ends `failed`") would stay silent.
7. **`listLeads` without the Page's token** is answered 190 by the speaker, though Meta's guide does not demand the token there: Q41.1551, 1 wants it, so its absence must show.
8. **`readDsaDefaults`** takes an answer only with the `id` of its account; the spec names no such check.

## Does not fit

Where the spec does not fit the code in `main` (or the contracts of the other tracks as read on their branches), and what the plan does.

1. **"Asked" of a cap, Q41.1548, 3.** The spec makes one exception, the amount 0. `wire/src/change.ts` (`capText`) writes the smallest unit for **every** amount that rounds down to 0 in Meta's unit. That happens above 0 where Meta's unit
   is coarser than ours: TWD, CRC (whole at Meta, two digits with us), BHD, JOD (hundredths, three digits): 50 minor units of TWD go out as `"1"`, read back 100. By the spec's words that is "higher than asked", so a right cap would end as `not_confirmed`.
   Since departure 4 less than one whole unit is never asked for, so the case cannot arise any more. What stays: "asked" is what the wire writes, rounded down in TWD, CRC, BHD and JOD; S01c freezes that, and S04d reads it from the wire's own request, without a second table of currencies.
2. **`cap: null` has two meanings.** `wire/src/accounts.ts` (`readCap`) gives null for "no cap" and for a currency Meta does not list. Q41.1548, 1 reads it as "first cap". Harmless: `setAccountCap` throws for such a currency and no start is allowed. S04d says it.
3. **A count that starts anew late**, after the change is `applied` (more than 15 minutes after the first limit): caught by `check_cap` before each start and by the daily comparison (points 9 and 10); a campaign that runs already is held by the guard alone. Departure 3 closes the first 15 minutes. A case in S04d, a question in S19.
4. **Our own figures for the first limit.** Q41.1519 wants `spentMinor` from "our own figures"; TADS's brief TADSS16 (c96fa22df) still takes "campaign sums of the account plus `spent_archived_minor`". The wire's note `readFigures` says that sums of campaigns lose deleted objects, and Q41.1555, 1 counts money at the account. With a campaign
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
10. **Is there a cap on the bid now, Q41.1549 (`bid_no_way_back`).** Nothing at Meta says it: `WireObject` has no bid (`wire/src/wire.ts`), and the kernel's `set_bid` holds only the new one (`packages/ads/src/change.ts` on claude/final-build-tadk). Done: the last applied bid of our journal (S09b); unknown or changed by a person: refused. Harmless while `bid_unit`
    is open, because every amount is refused.
11. **Rounded budgets.** In TWD, CRC, BHD and JOD a budget reads back lower than set. TADS has it now in both places: the read-back (TADSS17) and `changes/outside.ts` (TADSS14b, "the fraction a currency loses"). S05a looks. **Not** there: a lead ad reads back `https://fb.me/` as its address (`wire/src/ad.ts`, `FORM_LINK`), which Q41.1550, 4 says is no change
    by a person.
12. **Fixtures of the extras, Q41.1544.** `wire/test/conformance/run.ts` calls every folder it does not know a problem, and `account-of.test.ts`, `runner.test.ts` count 31. Q41.1504 wants the extras in the same `test/fixtures/`. Done: a second run for the extras; the line "31 of 31", which `docs/HOWTO.md` names, stays (S02a).
13. **`META_EXTRA_NOTES` "in the same file"**: one list for two objects in two files. Done: `src/extra-notes.ts` (S02a). And `createAdOnInstagram` "is the request of `createAd`" needs one shared inner function in `src/ad.ts`, which the spec does not list among the changed files (S02b).
14. **Key of the first read of names**: the table of Q41.1545 has `dsa_read:<n>`, Q41.1547, 2 starts with `dsa_read:2` for the second. Settled: `dsa_read:1`.
15. **The step in doubt and a reading that ages.** `nextStep` is to give the same step for the same `done`; with the rule of 60 seconds it also depends on `ctx.now`. After a lost answer to `cap` or `dsa_set` the core asks for the step again (TADSS17) and would get `cap_before:2` or `dsa_read:2`. The spec has this for the names already (Q41.1547, 2).
    S05a, point 3, looks how the core finds the step; an ask of TADS. (What stood here before is settled: since c96fa22df TADS's briefs carry all of Q41.1519, `autobuild/steps/TADS-part-a.md`, the end day from the ad sets and keys by object among them.)
16. **A city near the border, Q41.1547, 1.** Only a radius counts in a neighbouring country. Whether a city without a radius shows ads beyond the border stands on no page (live point `city_no_radius`). Not changed: Meta would refuse the ad set (100/3858079), nothing is spent. A city in CH is a case of `order.json` and expects no names.
17. **Step kinds.** The spec calls S05 `docs`; S05a is `integrate`, so that its report has "Plan changes needed:".
18. **A simulated limit.** TADS's simulated Meta (TADSS08a) knows `cap: null` until a limit is set, and no more: spending does not stop at it, an amount below what is spent is taken, the count never starts anew. Q41.1548 cannot be proven with it. An ask of TADS; else S10 builds `PT/run/cap-world.ts`.
19. **Where B4's faults live.** Twelve faults are named, and no file for them: seven and S13's three are mistakes of the binding (`faultyBinding`, S12), two of the core (`stop_time_believed`, `object_rate_holds_account`), which need a seam in tests. TADR's `--plant` has only the shared ones. An ask of TADR.
20. **A new ad set beside ad sets without an end day, Q41.1546, 5.** When none of them has one and the change names a day, the spec can be read as `end_day_unknown` or as the day of the change (review of S01a). Settled: `end_day_unknown`, nothing sent. When some have one, the earliest known counts. Cases in S01c, code in S09a (`P/end-days.ts`), used by S09b.

## Asks of other tracks

For the chain session to pass on; nothing here was sent by this agent. TADS as read at c96fa22df, TADR's spec at f985cb64d.

**TADS**

1. TADSS16: `facts.account.spentMinor`, and with it the first limit, from the figures at the level of the account, not from sums of campaigns (point 4).
2. TADSS20b: the job that proposes a limit reads the account's figures first; `shareLeft` rests on figures up to 24 hours old.
3. TADSS08a: traits of Meta's limit: spending stops at it; refused below what is spent; the count starts anew at the first limit, late, or on the 1st; an old reading for a while after a change; the eleventh change of a day; a prepaid account (point 18).
4. TADSS17: a step in doubt is found again as it was sent, by the `now` of its sending or by its key (point 15).
5. A `set_account_cap` whose journal holds the step `cap` is never cancelled, neither by a newer one nor after 24 hours (departure 6).
6. TADSS14b: at Meta the address `https://fb.me/` of an ad with a lead form is no change by a person (point 11).
7. For the used-up share (departure 4) S07 needs three things as TADS plans them now; none is new work, they should only not change: `shareLeft(tx, { accountId })` callable from the end-days job and from the record (TADSS13b), `pauseCampaign` with a cause `system_<code>` that cancels no open change (TADSS15b), and the table of causes in `watch/resume.ts`, to which a
   later track adds one line with a condition of its own (TADSS23b).

**TADR**, before its S02 and S06 freeze the frame (S04b's report brings the final list)

8. The speaker's check takes a list of members that are sent in another form, and names for a single fixture (point 6).
9. `runWith` gives the speaker a look into the world: currency, digits and zone of an account or object, the Page of a form (point 7).
10. A speaker may refuse a request before the simulated platform acts: `refusalOf` (point 8).
11. `findByMarker` and `findAccounts` may arrive without their marker; the simulated platform then answers with all objects (point 9).
12. Planted faults can be registered per platform, faults of the binding and of the core included (point 19); and the names under which `ads-bindings.mjs` writes a platform's readings to `autobuild/kpi.json` (`kpis` accepts `KAD26` and `KAD26:meta`).
