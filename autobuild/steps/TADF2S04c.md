# TADF2S04c · [free] Pure pieces: European places, the two names, codes for a person, a place by its id

## Outcome

Four small pure files that `nextStep` and `onError` will use, built now because they need only the wire's constants and plain inputs: which place needs the European
names, what must become of the names that stand in an account, whether a reading is still fresh, which error a person must settle, and whether a place by its id lies in the United States by Meta's own place data.

**Why the last one, and why no more.** Meta adds a location fee to ads shown in Austria, France, Italy, Spain, Türkiye and the United Kingdom, outside budget and spending limit
(https://www.facebook.com/business/help/1238737454289085). Until the core holds a table of rates, a managed row names places in the United States only (board orders 484, 517 and 529). Connected accounts pay Meta themselves and are not touched.
That rule is held **once**, by TADR, in `packages/server/src/advertising/platforms/managed-places.ts`, which wraps every binding (order 616). **No copy of it is written here**: no boxes, no radius, no "does this change raise". Ours is the one thing only Meta's data can say, `isUsPlace`, and the cases in `order.json` that later prove that the shared rule does what Meta needs.

## Read

- `autobuild/steps/TADF2-common.md`
- `node autobuild/steps/tadf2-checks.mjs req Q41.1547 Q41.1553.4`; `packages/ads-wire-meta/src/targeting.ts` lines 1 to 60 (the ids of places)
- `packages/server/test/advertising/platforms/meta/cases/`: `judgments.ts`, `countries.json`, `names.json`, `errors.ts`, `errors.json`; `order.ts`, `order.test.ts`, in `order.json` the cases of `create_campaign` and `create_ad_group`
- `packages/server/src/advertising/platforms/meta/pages.ts`

## Owns

- `P/countries.ts`, `P/names.ts`, `P/fresh.ts`, `P/person.ts`
- `PT/countries.test.ts`, `PT/names.test.ts`, `PT/person.test.ts`
- `PT/cases/order.json`, `PT/cases/order.ts`, `PT/cases/order.test.ts` (only what "The frozen cases" below says)

## Do not change

- The other files of `PT/cases/`: written before this code, they are its specification.

## Interfaces

```ts
// P/countries.ts
export const EUROPE: ReadonlySet<string>;       // 34
export const NEAR_EUROPE: ReadonlySet<string>;  // as countries.json has them
/** The kernel's PlanPlace fits this shape. A radius place is one whose radiusKm is a number. */
export function needsEuropeanNames(places: readonly { country: string; radiusKm: number | null }[]): boolean;
/** Our word for the shared rule: whether a place by id lies in the United States by Meta's own place data.
 *  `label` is Meta's stored answer about that id, '' when there is none, never a text of the plan; the id alone decides. */
export function isUsPlace(place: { id: string; label: string }): boolean;

// P/names.ts
export interface Names { payor: string | null; beneficiary: string | null }
export type NamesState = 'same' | 'missing' | 'other' | 'half';
export function namesState(stands: Names, wanted: { payor: string; beneficiary: string } | null): NamesState;
export function judgeNames(given: { origin: 'managed' | 'connected'; legalName: string | null; payerName: string | null }, stands: Names):
  { keep: true } | { set: { payor: string; beneficiary: string } } | { refuse: 'dsa_name_missing' | 'our_name_missing' | 'dsa_name_too_long' | 'dsa_unclear' };

// P/fresh.ts: a reading may be acted on for less than 60 seconds; both are UTC instants (StepDone.at, ctx.now)
export function isFresh(readAt: string, now: string): boolean;

// P/person.ts
export type PersonNeed = 'legal_name' | 'our_name' | 'verify_advertiser' | 'page_access';
export function personFor(code: string, at: { operation: string; origin: 'managed' | 'connected' }):
  { who: 'tenant' | 'staff'; need: PersonNeed; then: 'fail' | 'wait' } | null;
```

**Settled**

- No name in any error, log or thrown text of these files: only codes.
- `person.ts` compares the numbers as S01b settled it: 10 and 200 to 299 before the slash, the long ones on either side. It is asked only for errors that were not applied; that is the core's rule
  (Q41.1519, 3) and is not checked here.
- **A name nobody can read** (no letter and no digit, such as U+200B alone; the wire sends it, review of TADF2S02a) counts as missing: `dsa_name_missing` for the customer's, `our_name_missing` for ours; what stands in the account is judged the same way. No case of `names.json` says otherwise; if one does, `BLOCKED`.
- **`isUsPlace`** is true for `country:US`, `region:US:<digits>`, `city:US:<digits>` and `zip:US:<rest>` in the exact forms of `PLACE_IDS` in the wire's `targeting.ts`, whole and with nothing around them; for every other text, `PR`, `GU` and `VI` among them, it is false. It never throws and does not read the label: what Meta calls a place is no proof of where it lies.
- `needsEuropeanNames` says `false` for a country the lists do not know: the plan's check allows only two capital letters. **Later wiring.** S08 writes `P/errors.ts`: `onError` calls `personFor` and adds `kind: 'person'` and `holds: 'change'`. S09b calls `needsEuropeanNames` with `facts.campaign.targeting.places` and
  `judgeNames` with `facts.account.origin` and `facts.advertiser`. `isUsPlace` goes into our entry of the list of bindings in S08; the shared rule asks it for every place that `findTargets` found. `isFresh` serves the reading of the names (S09b) and of the account's limit (S10). None of the files changes then.

## The frozen cases

`order.json` holds managed cases with European and other places, written before this rule. The rules for payor and beneficiary stay, for connected rows and for the day the rule is lifted, so no case is thrown away. **The new cases are our proof that the shared rule does what Meta needs:** what lowers passes, what raises abroad is refused, a circle has at most 80 km, a place counts by Meta's own data. TADF2S08 and S09a play them through the wrapped binding:

- `order.ts` gets one more fact, `managedPlaces`: "'any': played without the shared rule, as on the day it is lifted; left out: with it".
- These 25 managed cases of `create_ad_group` get `"managedPlaces": "any"` in `facts`, and nothing else in them changes: `country_fr one_of_two_places radius_ch city_ch no_payor_at_meta no_beneficiary_at_meta place_to_find managed_names_missing managed_names_other managed_names_swapped managed_names_same dsa_read_old dsa_read_old_twice
  dsa_read_fresh same_names_age read_back_wrong read_back_missing read_back_spaces managed_name_missing our_name_missing name_513 name_512 end_day_unknown_first bid_click verify_sg`.
- New cases, each `requirement` `Q41.1547`, without `managedPlaces`; "refused" is no step at all, `end` `failed`, `code` `place_not_allowed`; "null" is `"places": null`:

| Case | Places | Ends |
| --- | --- | --- |
| `create_campaign.managed_country_ch`, `.managed_one_of_two_abroad`, `.managed_no_plan` | CH; US and ES; null | refused |
| `create_campaign.managed_circle_abroad`, `.managed_circle_81` | `country` US, but 47.5596, 7.5886, 20 km (Basel); New York with 81 km | refused |
| `create_campaign.managed_found_abroad` | US, Ontario, London; not looked up yet; `findTargets` answers `city:CA:2490299` | after that one step `failed`, `place_not_allowed` |
| `create_ad_group.managed_country_fr`, `.managed_country_pr` | FR; PR | refused; not even the names are read |
| `create_ad_group.managed_circle_us` | US, 40.7128, -74.0060, 80 km | `applied`, as `no_european_place` |
| `create_campaign.connected_country_ch`, `create_ad_group.connected_country_fr` | connected; CH; FR, both names of the customer stand | `applied`, as `plain`; as `connected_both` |
| `set_status.start_managed_abroad`, `.start_managed_no_plan` | DE; null | refused |
| `set_status.pause_managed_abroad`, `.pause_managed_no_plan`, `.removed_managed_abroad` | DE; null; DE | `applied`, as `pause`; as `removed` |
| `set_budget.raise_managed_abroad`, `.raise_managed_no_plan` | DE; null | refused |
| `set_budget.lower_managed_abroad`, `.lower_managed_no_plan` | DE; null | `applied`, as `lower` |
| `set_end_day.earlier_managed_abroad`, `.earlier_managed_no_plan` | DE; null | `applied`, as `earlier` |
| `set_end_day.first_managed_abroad`, `.first_managed_no_plan` | DE; null; the one ad set has no end day | `applied`: it gets one |
| `set_end_day.later_managed_abroad`, `.mixed_managed_abroad` | DE; the second: one ad set has no end day, one ends before the new day | refused: an ad set would run longer |

- **A case that names no place.** 28 of the 58 managed cases of `create_campaign`, `create_ad_group` and `set_status`, and all 9 of `set_budget` and `set_end_day`, leave the places out. The comment of `FACTS` for `campaign` says from now on: "targeting.places: left out, the United States; null, nobody knows them". Who runs the cases fills that in (TADF2S09a).
- `order.test.ts`: the new ids; `managedPlaces` stands in managed cases only. For every managed case of these five changes: places left out or all in the United States need no `managedPlaces`; other places or null have it, or end `place_not_allowed` without a step (`managed_found_abroad`: after its search), or the change does not raise (written out in the test, one line for each kind of change).

**Texts that one of two checks refuses** (board order 577; the code follows in TADF2S04g, `P/texts.ts`). `checkPlan` of `@erp/ads` lets a main text of 2,200 characters pass, `@erp/ads-text` 1,024. `requirement` `Q41.1550`, managed, one picture that was never uploaded; the text is one letter repeated; `order.test.ts` asks that a text above 1,024 or 255 code points never has a step:

| Case | Text | Ends |
| --- | --- | --- |
| `create_ad.text_1024` | main text of 1,024 characters | `applied`, as `picture` |
| `create_ad.text_1500`, `.headline_256`, `.description_256` | main text of 1,500 (passes `checkPlan`, not the text check); one more than the 255 both checks have | `failed`, `text_too_long`, no step: nothing is uploaded |

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S04c.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S04c <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `For the screens:`, `Rule 14:`, `Provides:`
- `countries.test.ts`: both sets equal `countries.json`; every country alone, as a country and as a radius; mixed lists; `EUROPE` equals the 34 codes in the wire's note of `createAdGroup` (`WIRE_NOTES`)
- `names.test.ts`: every case of `names.json`; `isFresh` at 59,999 and 60,000 ms, for a reading from the future (not fresh) and an instant nobody can read (throws); spaces around a name; no input makes `judgeNames` return one name without the other (300 generated)
- `person.test.ts`: every row of `errors.json` gives its `person`; every code of the wire's fixtures that has no row in the table of Q41.1553, 4 gives null
- `countries.test.ts` also: `isUsPlace` for each form, for `city:US:`, `xcity:US:1`, `city:US:1:FR`, `country:USA`, `country:us`, an empty text, no text at all, and every id that the wire's fixtures of `findTargets` answer; every country of `countries.json` but the US is false, also with a label that says "United States"
- `order.json` differs from the version before only as "The frozen cases" says; the report names the command that shows it
- `node autobuild/steps/tadf2-checks.mjs tests` with the test files (full paths) and `T` pass
- `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S04c` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0

## Out of scope

- `raising.ts`, `live.json`, `onError` itself (S08); requests (S09a, S09b); a table of rates (TADS).

## Review

By an agent that did not see the work: find an id of a place outside the United States that `isUsPlace` takes, and a case of `order.json` in which a pause, a cut or an earlier end is held up or a raise abroad goes out.
