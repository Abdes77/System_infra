# TADF2: notes on the plan

Written by the planning agent on 23 December 2026, for the chain session and for TADF2S05. Paths: `P` and `PT` as in
`autobuild/steps/TADF2-common.md`; `wire` is `packages/ads-wire-meta`.

## Shape

32 steps, 13 of them free. The spec's outline has 21; the split:

| Spec | Here | Why |
| --- | --- | --- |
| S01 | S01a, S01b, S01c | order, attacks and errors, judgments: each about a step's size |
| S02 | S02a, S02b, S02c | names, Instagram; the dependency lines and the `fields` tests moved forward from S03, because `PT/fields.json` is read in `packages/server` |
| S03 | S03a, S03b, S03c | 7 reads, 8 changes, 8 for media and extras |
| S04 | S04a, S04b | 9 for figures, leads, results; the manager, errors, planted faults |
| part of S08, S09, S10 | S04c, S04d [free] | pulled forward, below |
| S09 | S09a, S09b | about twice the size of a step |
| S15 | S15a, S15b | errors and switches; kills and size |

**What is free.** S01 to S04 are free, as the spec's writer says: they need the wire in `main` and types quoted in the spec. **Pulled forward:** `P/countries.ts`,
`P/names.ts`, `P/person.ts` (the table of Q41.1553, 4), `P/pages.ts` and `P/cap.ts`. They take plain values and no planned type, so they stay as they are; each brief says who calls them later.
**Not pulled forward:** `raising.ts` (its shape is read by TADR's live frame and import test, not yet written; its expected content is frozen in S01c), `live.json` (TADR's `readLive` decides its form), `onError` (its
types are TADS's), `nextStep` (needs `defaultStep`).

**Unused code.** `pnpm check` has no check for files without an importer (no orphan rule in `.dependency-cruiser.cjs`, no knip). A new folder below `packages/server/src` needs no entry in a list
(`tools/checks/layout.mjs` lists packages only). So the pure files may stand without an importer.

**Side by side** (the tool itself runs steps in list order; a full `pnpm verify` always has the container alone): S01a, S01b, S01c and S02a; S02b beside any S01; after S02c: S04c, S04d and the chain S03a to S04b. Later: S06 beside
S08; S13, S14, S15a, S15b two at a time after S12 (S13 after S11); S16 beside any of them after S10; S18 beside S19.

**The gate.** `skip_verify` everywhere; the report's line `Verify: exit 0`; the acceptance step runs `pnpm verify` as a check with a limit of 3,600 s. The plan's own limit of 1,000 s is untouched and not used.

**`protect`.** `ab.mjs` hashes the protected paths with one `git add`: if one of them does not exist, nothing is protected and nothing is said. When the plan is changed, list only paths that exist when the step starts.

**`scope`** reads the paths in backticks under "## Owns" of the brief (`P/`, `PT/`, globs). Correcting a brief corrects the check. `docs/DECISIONS.md` and `autobuild/FINDINGS.md` may always gain lines.

**`autobuild/RULES.md`** says that no host but npm and GitHub is reachable; Meta's pages are. `TADF2-common.md` says so. RULES.md was not edited.

## Warnings of `validate`

- "milestone M1 has 13 steps but no integrate step": S04b runs the whole speaker and gathers its open points, S04d closes the free half in its report, and S05, the first step after the pause, is the `integrate` step that corrects the later briefs.

## Does not fit

Where the spec does not fit the code in `main` (or the contracts of the other tracks as read on their branches), and what the plan does.

1. **"Asked" of a cap, Q41.1548, 3.** The spec makes one exception, the amount 0. `wire/src/change.ts` (`capText`) writes the smallest unit for **every** amount that rounds down to 0 in Meta's unit. That happens above 0 where Meta's unit
   is coarser than ours: TWD, CRC (whole at Meta, two digits with us), BHD, JOD (hundredths, three digits): 50 minor units of TWD go out as `"1"`, read back 100. By the spec's words that is "higher than asked", so a right cap would end as `not_confirmed`.
   And point 4 ("never more than spent plus more") does not hold there, by less than one whole unit. Done: S01c freezes "asked is what the wire writes, read back"; S04d gets it from the wire's own request, without a second table of currencies.
2. **`cap: null` has two meanings.** `wire/src/accounts.ts` (`readCap`) gives null for "no cap" and for a currency Meta does not list. Q41.1548, 1 reads it as "first cap". Harmless: `setAccountCap` throws for such a currency and no start is allowed. S04d says it.
3. **A count that starts anew late.** Q41.1548, 3 sees a new count only in the read right after the cap. The note in `wire/src/notes.ts` (`setAccountCap`) says a cap works after about 15 minutes; if the count falls only then, the change is already `applied`.
   What catches it: `check_cap` before each start and the daily comparison (points 9 and 10); a campaign that runs already is held by the guard alone. Not changed; a case in S04d, a question in S19.
4. **Our own figures for the first cap.** Q41.1519 wants `spentMinor` from "our own figures"; TADS's brief TADSS16 (e9f327121) takes "campaign sums of the account plus `spent_archived_minor`". The wire's note `readFigures` says campaigns lose deleted objects, and Q41.1555, 1 counts
   money at the account. A sum that is too low makes a cap that Meta refuses (below what is spent): `cap_failed`, and by Q41.1548, 8 no managed campaign starts. An ask of TADS (below); S05 checks it.
5. **Codes of rights, Q41.1553, 4.** "Compares the number after `100/` or alone" misses what Meta sends for rights: `wire/src/errors.ts` (`vendorError`) writes `<code>/<subcode>`, so 200 with a subcode is `200/1870034`. Done: S01b and S04c compare 10 and 200 to 299
   before the slash, the long numbers on either side.
6. **"Each fixture is heard as its own `input`", Q41.1504.** `unheard.json` holds members that are never sent. Meta's requests also hold members in another form or only sometimes: the cap is one sum of two members (`change.ts`), `sales` and `visits` are one goal (`campaign.ts`), `max_clicks` and
   `max_conversions` one strategy (`bid.ts`), e-mail and phone are hashes (`results.ts`), `startDay` is left out for today (`create.ts`, `runOf`), languages are dropped when one has no number (`targeting.ts`). Done: a local list `HEARD_AS`, each entry with its reason, and names for a single
   fixture in `unheard.json` (S03a, S03b). An ask of TADR.
7. **`hear(request, { asPage })` knows no account, Q41.1503.** A request that names only an object (`setBudget`, `wire/src/change.ts`) says neither currency nor zone, so its amount cannot be heard in minor units. Done: `metaSpeaker(look)`, a function that gives a `Speaker` with a look-up of the world. Fits TADR's type; `runWith`
   must hand over the world first.
8. **A refused Page call, Q41.1551, 2.** `Speaker` can throw or translate a result, but the simulated platform acts in between: a form asked for without the Page's token would exist there. Done: `refusalOf(heard, look)`, asked before the world acts (S04a, S11). An ask of TADR.
9. **Lists without their marker.** `findByMarker` and `findAccounts` send no marker (`wire/src/objects.ts`, `manager.ts`); the wire filters by itself. The simulated platform must answer such a `Heard` with all objects, archived ones too. An ask of TADR.
10. **Is there a cap on the bid now, Q41.1549 (`bid_no_way_back`).** Nothing says it: `WireObject` has no bid (`wire/src/wire.ts`), and the kernel's `set_bid` holds only the new one (`packages/ads/src/change.ts` on claude/final-build-tadk). Harmless while `bid_unit` is open, because every amount is refused. S05 looks for a fact, S09b
    has the safe way without one.
11. **Rounded budgets.** In TWD, CRC, BHD and JOD a budget reads back lower than set. TADS's brief TADSS17 allows "within one whole unit downwards" in the read-back; nobody says it for `changes/outside.ts`, where the same difference would read as a change by a person. S05, point 3.
12. **Fixtures of the extras, Q41.1544.** `wire/test/conformance/run.ts` calls every folder it does not know a problem, and `account-of.test.ts`, `runner.test.ts` count 31. Q41.1504 wants the extras in the same `test/fixtures/`. Done: a second run for the extras; the line "31 of 31", which `docs/HOWTO.md` names, stays (S02a).
13. **`META_EXTRA_NOTES` "in the same file"**: one list for two objects in two files. Done: `src/extra-notes.ts` (S02a). And `createAdOnInstagram` "is the request of `createAd`" needs one shared inner function in `src/ad.ts`, which the spec does not list among the changed files (S02b).
14. **Key of the first read of names**: the table of Q41.1545 has `dsa_read:<n>`, Q41.1547, 2 starts with `dsa_read:2` for the second. Settled: `dsa_read:1`.
15. **`setEndDay:<n>`** of TADS's Q41.1104 breaks the pattern of its own keys (capital letters) and counts by position; Q41.1519, 9 corrects it. At e9f327121 TADS's briefs hold no part of Q41.1519 yet (TADSS09a, TADSS13, TADSS16 among them), and `autobuild/steps/TADS-contract.md` holds the rules of TADS's steps, not the binding's contract. S05 stops
    when a behaviour is missing.
16. **A city near the border, Q41.1547, 1.** Only a radius counts in a neighbouring country. Whether a city without a radius shows ads beyond the border stands on no page (live point `city_no_radius`). Not changed: Meta would refuse the ad set (100/3858079), nothing is spent. A city in CH is a case of `order.json` and expects no names.
17. **`P/live.json` in a free step** and **step kind of S05**: the spec calls S05 `docs`; here it is `integrate`, so that its report has "Plan changes needed:".

## Asks of other tracks

For the chain session to pass on; nothing here was sent by this agent.

- **TADR**, before its TADRS02 and TADRS06 freeze the frame: points 6, 7, 8 and 9 above. S04b's report brings the final list.
- **TADS**: all of Q41.1519; the first cap's `spentMinor` from the account's own figures (4); a rounded budget in `changes/outside.ts` (11); whether a campaign has a cap on its bid (10).
