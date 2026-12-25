# TADSS07b: PREPARED (not closed)

Worktree: /tmp/claude-0/s/820859868534/scratchpad/lane07b, base 7c30626c64, nothing committed.
Patch: /tmp/claude-0/s/820859868534/scratchpad/TADSS07b.patch. It does NOT hold the four `packages/ads` files of 02c, which this
step needs (they came in with `git checkout 857d5d547 -- ...` and stay in the worktree only). No autobuild/reports/TADSS07b.md.
No forbidden file had to change, so there is no second patch.

## What is done

- `advertising/binding.ts`: all types (Q41.1103, Part A, the replan), `applyStep`, `AdsBindingError`, `markWrapped`, `bareOf`,
  `registerAdsBinding`, `adsBinding`, `setAdsBindingForTests`. `applyChange` is not here (10c).
- `core/refuse.ts` (`AdsRefusal`, `refuse`), `core/objects.ts` (`AdsObjectRow`), `transport/wire-types.ts` (one re-export).
- `AdsPlatform` from `@erp/ads` in the 7 source and 3 test files that named the wire's; `@erp/ads` in the server's package.json,
  the lock file and `T('ads')` in .dependency-cruiser.cjs.
- Tests: binding, text-lengths, wrapped-only, seams (new); contract-copy, transport/wire-types (changed, stronger).
- docs/DECISIONS.md: the lines of 25a (report, review), 02d (its review has none), 02c (as the coordinator gave it; the review of 02c
  may add one), and six of 07b.
- NEW FILES NOT NAMED UNDER "Owns": `src/advertising/binding.type-cases.ts` (the server's tsconfig checks only `src`; same form as
  `adapters/email.type-cases.ts`) and `test/advertising/binding-setup.ts` (shared by three tests).

## Commands (computing ones under `flock .../machine.lock nice -n 10`)

All on the final code, with 02c's four files in the worktree:

| command | exit | result |
|---|---|---|
| `pnpm install --offline`, then `--offline --frozen-lockfile` | 0, 0 | |
| the six test files of the step, `vitest run --config .tmp/nodb.config.ts` | 0 | 6 files, 108 tests |
| 18 test files of `test/advertising` and `test/connectors` that need no database (`registry.test.ts`, `platforms.test.ts`, `importers.test.ts` among them), same config | 0 | 18 files, 487 tests |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | 0, 0, 0 | |
| `tads-checks.mjs contract`, `scope`, `attacks --step TADSS07b` | 0, 0, 0 | no attack case names this step |

`git apply --check` of the patch: clean on 857d5d547 (02c) and on the base.

`.tmp/nodb.config.ts` (ignored by git) is a scratch vitest config WITHOUT the global setup and without any database address: the normal
one migrates, prunes and may rebuild the shared `erp_test`, and contract section 5 gives a second lane no database of its own.

Red first, honestly: the code was written before the tests, not after. What shows that the tests bite is planted faults, each alone:
25 of 25 turned the tests red (07b-faults.log), 7 of 7 turned typecheck red (07b-typefaults.log). `text-lengths.test.ts` was red
without 02c for 3 reasons it exists for (Meta 2,200, LinkedIn 25, addresses Meta's wire refuses) and green with it.

## Left of "Done when" (builder)

- NOT RUN, they need the database: the rest of `pnpm test packages/server/test/advertising/transport`, of `test/advertising`
  (support.ts and accounts tests had their import line changed) and of `packages/server/test/connectors`.
- NOT RUN: `tads-checks.mjs tests <the six files>` in that very form (it uses the normal config); `needs tadk tadh`; `phases.mjs`;
  `save TADSS07b`; `report`; `verified`. After 02c is in the branch, `pnpm install --frozen-lockfile` once more.
- The report, with `Rule 14:` (nothing generic here: contracts and glue, so nothing was searched), `Provides:`, `Verify:`.

## Contradictions and what was taken

1. `objectIds` text (Q41.1103, Part A) or `ObjectId` (contract 7, brief): `ObjectId`.
2. `facts.account` optional (Part A) or always there (brief): required, with `currency`.
3. `checksBeforeStart` "before a campaign is FIRST switched on" (Q41.1103) or before every start (Part A, point 8): the comment says every start.
4. **`seen` of `leads.subscription` does not fit the wire that is coming.** The brief says `readonly string[]`, built so. On
   claude/final-build-tadf2 (S04h is built there, not in `main`) `subscribeLeads` wants the whole reading, `MetaPageFields`
   `{ identityId, appId, at, known: true, fields }`, and throws for a list of texts. It fails closed (no subscription, polling goes on), but
   the member is of no use at Meta before the type follows. To settle before TADI or TADF2 builds on it.
5. **No member names the read itself.** TADI may not import a wire, and `readPageFields` is an extra of Meta's wire that also needs our
   app's id. The binding judges the answer, but nothing tells TADI which operation to send. Not invented here; asked of the chain session.
6. Part A's `readBack` for `value` only, brief for `repeat` too: brief. Part A's two-argument `refuse`: the brief's third argument.
7. "Six declarations": `wire.ts` and `wire-types.ts` are one now, so the type case compares five others with the kernel's.
8. Contract 15 names two seams; `setSendObserverForTests` is 10b's. `seams.test.ts` has a table where it joins.
9. `ApplyFacts.leadForm` is not here: Part A says TADI adds it. Dropped from comments: "asked of TADS after the rest" (`conversions`).

## Decisions

- `facts.effect` and `facts.foundPlaces` are required (null, empty record); `places` and `cap` optional, as the brief writes them.
- Input types the brief only names: `CountrySpendInput` = `{ from, to, cursor }` (TADT2S02b's); `CountrySpendDays` is it without the cursor.
- `leads.subscription(reading)`, reading = `{ identityId, answer: unknown, readAt }`: the brief gives the answers, not the argument's form.
- `not_built` for a platform without an entry in `ADS_PLATFORMS` (Amazon). Numbers must be whole. `markWrapped(b, b)` throws.
- `bareOf(b)` of an unwrapped binding is `b` itself. `markWrapped` answers nothing. `setAdsBindingForTests` checks no rule of start-up.
- The source tests read `packages/server/src` alone. They look for names in code lines, so aliases, namespaces and re-exports count.
  A name put together from pieces at run time would pass. A platform list is found from five names on; three or four are a choice.

## Exported names

"By plan" is what PLAN_REVIEW.md ("Asked by the bindings and the screens", "For the waiting tracks") says; "(read)" is my reading of
the tracks' briefs, not in that table. B5 = the five bindings.

| Name | Type | Used by |
| --- | --- | --- |
| `AdsBinding` | interface, 28 members | by plan: TADR, B5; TADI, TADM through `adsBinding` (read) |
| `.placeFound?` | `(found, { place, origin }) => { country: string \| null } \| { refused: string }` | by plan: TADT2, TADR, TADL2 |
| `.countrySpend?` | `{ days; wire: { read } \| { submit; poll; download } }` | by plan: TADF2; TADT2 (read) |
| `.billedUnitMinor?` | `(currency: string) => number` | by plan: TADG2; TADF2 (contract 15) |
| `.pauseAfterFailedCheck?`, `.tieConversion?` | `true`; `WireOperation<{ adGroupId; conversionId }, { id }>` | TADT2; TADL2 (read) |
| `.leads.subscription?` | `(reading: LeadSubscriptionReading) => LeadSubscriptionStep` | TADF2 fills, TADI calls (brief) |
| `.capCounter?`, `.capTraits?` | `(ctx, facts) => ApplyStep`; `{ withoutLimit; figuresLagMinutes; worksAfterMinutes; leastLimitMinor; restartsAt? }` | by plan: TADF2, TADG2, TADB2 |
| `ApplyStep` | interface, 19 members | by plan: TADR, B5 |
| `ObjectId`, `ObjectIdKind` | `{ kind; id }`; 19 kinds | by plan: B5, TADI (`lead_form`, `task`) |
| `StepDone` | `{ key; value: Json; at }` | B5, TADR (read) |
| `ApplyFacts` | interface, 21 members | by plan: TADR (`effect`, `foundPlaces`, `places`, `account`), B5 |
| `GroupPlaces`, `FactPlace` | `{ adGroupId; planKey; places \| null }`; nine members | by plan: TADT2, TADF2, TADR |
| `ApplyEnv` | interface | the core alone (10c) |
| `ErrorVerdict` | `plan_limit \| person \| not_the_account` | B5 (Part A) |
| `CountrySpendDays`, `CountrySpendInput`, `CountrySpendRow`, `CountrySpendPage` | interfaces | by plan: TADF2; TADT2 (read); 07c, 22d |
| `LeadSubscriptionReading`, `LeadSubscriptionStep` | interface; union of three | TADF2, TADI (brief) |
| `CapReading` | `{ counterId; counterMinor; limitMinor: number \| null }` | by plan: TADF2, TADG2, TADB2 |
| `applyStep` | `<I, O>(step) => ApplyStep`, throws `TypeError` for a bad key | B5 (read) |
| `markWrapped` | `(wrapped: AdsBinding, bare: AdsBinding) => void` | by plan: TADR alone |
| `bareOf` | `(binding: AdsBinding) => AdsBinding` | by plan: TADR; core 17 |
| `registerAdsBinding` | `(binding: AdsBinding) => void`, throws `AdsBindingError` | by plan: TADR alone, never a binding |
| `adsBinding` | `(platform: AdsPlatform) => AdsBinding \| null` | the core; TADI, TADM (read) |
| `setAdsBindingForTests` | `(platform: AdsPlatform, binding: AdsBinding \| null) => void` | by plan: TADR's tests |
| `AdsBindingError`, `AdsBindingFault` | `Error` with `code`; 13 codes | TADR's start (read) |
| `refuse` | `(code: string, field?: string, options?: { waits?: 'funds' }) => ApplyStep` | by plan: TADR, B5 |
| `AdsRefusal` | `Error` with `code: string`, `field: string \| null`, `waits: 'funds' \| null` | TADR (read), the core |
| `AdsObjectRow` | interface, 33 columns | B5 (read), TADM (read) |

TADM has no row of its own on binding.ts in that table.

## Names that hang on the cap rule (contract 12, not proven)

Marked "may change until TADSS13b" in their comments: `AdsBinding.capCounter`, `AdsBinding.capTraits` (`withoutLimit`, `figuresLagMinutes`,
`worksAfterMinutes`, `leastLimitMinor`, `restartsAt`), `CapReading` (`counterId`, `counterMinor`, `limitMinor`), `ApplyFacts.cap`
(`counterAt`), `ApplyStep.limitMinor`, and the two lines in `faultOf` with the codes `cap_incomplete`, `cap_minutes`.
Not marked, but it hangs on the rule too: `waits: 'funds'` of `refuse` and `AdsRefusal` (its only use is a start that finds no cap at work).
`capAvailable` is older (Q41.1103) and stays; only "needs `capCounter` and `capTraits`" is new.
