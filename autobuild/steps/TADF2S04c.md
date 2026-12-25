# TADF2S04c · [free] Pure pieces: European places, the two names, codes for a person, the United States only

## Outcome

Five small pure files that `nextStep` and `onError` will use, built now because they need only the wire's constants and plain inputs: which place needs the European
names, what must become of the names that stand in an account, whether a reading is still fresh, which error a person must settle, and whether an account **we** pay for may be shown in a place.

**Why the last one.** Meta adds a location fee to ads shown in Austria, France, Italy, Spain, Türkiye and the United Kingdom, outside budget and spending limit
(https://www.facebook.com/business/help/1238737454289085). Until the core holds a table of rates, a managed row names places in the United States only (board orders 484, 517 and 529). Connected accounts pay Meta themselves and are not touched.

## Read

- `autobuild/steps/TADF2-common.md`
- `node autobuild/steps/tadf2-checks.mjs req Q41.1547 Q41.1553.4`; `packages/ads-wire-meta/src/targeting.ts` lines 1 to 60 (the ids of places)
- `packages/server/test/advertising/platforms/meta/cases/`: `judgments.ts`, `countries.json`, `names.json`, `errors.ts`, `errors.json`; `order.ts`, `order.test.ts`, in `order.json` the cases of `create_campaign` and `create_ad_group`
- `packages/server/src/advertising/platforms/meta/pages.ts`

## Owns

- `P/countries.ts`, `P/names.ts`, `P/fresh.ts`, `P/person.ts`, `P/us-only.ts`
- `PT/countries.test.ts`, `PT/names.test.ts`, `PT/person.test.ts`, `PT/us-only.test.ts`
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

// P/us-only.ts
import type { WirePlace } from '@erp/ads-wire-meta';
export type ManagedPlaces = 'united_states' | 'any';
/** What stands until the core holds a table of rates; nothing but a test passes another value. */
export const MANAGED_PLACES: ManagedPlaces = 'united_states';
/** The kernel's PlanPlace fits this shape. */
export interface PlainPlace { country: string; radiusKm: number | null; latitude: number | null; longitude: number | null }
/** The places of the plan, before anything is sent or looked up. */
export function refusePlanned(places: readonly PlainPlace[]): 'place_not_allowed' | null;
/** The places as the wire gets them, after they were looked up. */
export function refuseFound(places: readonly WirePlace[]): 'place_not_allowed' | null;
```

**Settled**

- No name in any error, log or thrown text of these files: only codes.
- `person.ts` compares the numbers as S01b settled it: 10 and 200 to 299 before the slash, the long ones on either side. It is asked only for errors that were not applied; that is the core's rule
  (Q41.1519, 3) and is not checked here.
- **A name nobody can read** (no letter and no digit, such as U+200B alone; the wire sends it, review of TADF2S02a) counts as missing: `dsa_name_missing` for the customer's, `our_name_missing` for ours; what stands in the account is judged the same way. No case of `names.json` says otherwise; if one does, `BLOCKED`.
- **`us-only.ts` refuses what it does not know.** An empty list is refused; one place that is refused refuses the whole.
  - Planned: `country` must be exactly `US` (`PR`, `GU`, `VI` and all others are refused), also with a region, a city or a postal code. When one of `radiusKm`, `latitude`, `longitude` is not null, all three must be finite numbers, the radius above 0 and at most 100 km, the centre in one of the boxes.
  - Found: `country:US`, `region:US:<digits>`, `city:US:<digits>` or `zip:US:<rest>`, whole and exact, that is Meta's own place data; a circle by the same boxes. Any other id or kind is refused.
  - The boxes, borders included: the 48 states 24.4 to 49.5 north and 125.0 to 66.9 west; Alaska 51.0 to 71.6 north and 180.0 to 129.9 west; Hawaii 18.8 to 22.4 north and 160.6 to 154.7 west. They are coarse: a strip of Canada and Mexico lies inside, where Meta names no fee today.
  - Interests and other targets, languages and **excluded** places add no place and are not judged.
- **Later wiring.** S08 writes `P/errors.ts`: `onError` calls `personFor` and adds `kind: 'person'` and `holds: 'change'`. S09b calls `needsEuropeanNames` with `facts.campaign.targeting.places` and
  `judgeNames` with `facts.account.origin` and `facts.advertiser`. `refusePlanned` is asked first of all in S08, `refuseFound` directly before the core's request in S09a and S09b; both only when `facts.account.origin` is `managed`. `isFresh` serves the reading of the names (S09b) and of the account's limit (S10). None of the files changes then.
- The answer for a country the lists do not know is `false`: the plan's check allows only two capital letters.

## The frozen cases

`order.json` holds managed cases with European and other places, written before this rule. The rules for payor and beneficiary stay, for connected rows and for the day the rule is lifted, so no case is thrown away:

- `order.ts` gets one more fact, `managedPlaces`: "'any': the rule of the United States is lifted; left out: it stands".
- These 25 managed cases of `create_ad_group` get `"managedPlaces": "any"` in `facts`, and nothing else in them changes: `country_fr one_of_two_places radius_ch city_ch no_payor_at_meta no_beneficiary_at_meta place_to_find managed_names_missing managed_names_other managed_names_swapped managed_names_same dsa_read_old dsa_read_old_twice
  dsa_read_fresh same_names_age read_back_wrong read_back_missing read_back_spaces managed_name_missing our_name_missing name_513 name_512 end_day_unknown_first bid_click verify_sg`.
- New cases, each `requirement` `Q41.1547`, without `managedPlaces`; "refused" is no step at all, `end` `failed`, `code` `place_not_allowed`:

| Case | Places | Ends |
| --- | --- | --- |
| `create_campaign.managed_country_ch` | CH | refused |
| `create_campaign.managed_one_of_two_abroad` | US and ES | refused |
| `create_campaign.managed_circle_abroad` | `country` US, but 47.5596, 7.5886, 20 km (Basel) | refused |
| `create_campaign.managed_found_abroad` | US, Ontario, London; not looked up yet; `findTargets` answers `city:CA:2490299` | after that one step `failed`, `place_not_allowed` |
| `create_campaign.connected_country_ch` | CH, connected | `applied`, as `plain` |
| `create_ad_group.managed_country_fr` | FR | refused; not even the names are read |
| `create_ad_group.managed_country_pr` | PR | refused |
| `create_ad_group.managed_circle_us` | US, 40.7128, -74.0060, 20 km | `applied`, as `no_european_place` |
| `create_ad_group.connected_country_fr` | FR, connected, both names of the customer stand | as `connected_both` |
| `set_status.start_managed_abroad` | a managed campaign whose plan names DE is started | refused |

- `order.test.ts`: the new ids; `managedPlaces` stands in managed cases only; every managed case of these three changes that names places all in the United States needs none, and every other one has it or ends with `place_not_allowed`.

## Done when

- `countries.test.ts`: both sets equal `countries.json`; every country alone, as a country and as a radius; mixed lists; `EUROPE` equals the 34 codes in the wire's note of `createAdGroup` (`WIRE_NOTES`)
- `names.test.ts`: every case of `names.json`; `isFresh` at 59,999 and 60,000 ms, for a reading from the future (not fresh) and an instant nobody can read (throws); spaces around a name; no input makes `judgeNames` return one name without the other (300 generated)
- `person.test.ts`: every row of `errors.json` gives its `person`; every code of the wire's fixtures that has no row in the table of Q41.1553, 4 gives null
- `us-only.test.ts`: every country of `countries.json` alone but the US is refused; each box at its four borders and just outside; 100 km and 100.1; one of the three numbers missing, `NaN`, a text; each form of id, and `city:US:`, `xcity:US:1`, `city:US:1:FR`, `country:USA`, `country:us`; 2,000 generated lists (seeded): one refused place always refuses the list; the capitals of the six countries with a fee
- `order.json` differs from the version before only as "The frozen cases" says; the report names the command that shows it
- `node autobuild/steps/tadf2-checks.mjs tests` with the four test files (full paths) and `T` pass
- `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S04c` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`

## Out of scope

- `raising.ts`, `live.json`, `onError` itself (S08); requests (S09a, S09b); a table of rates (TADS).

## Review

By an agent that did not see the work: find a place outside the United States that passes `us-only.ts`, planned or found, beyond the strip along the borders.
