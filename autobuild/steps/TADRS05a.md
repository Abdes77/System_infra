# TADRS05a · [free] Managed campaigns name places in the United States only

The chain session agreed to the proposal in `autobuild/PLAN_NOTES.md`, with nine conditions; they stand below as N1 to N9.

## Outcome

One pure file holds, once for all five bindings, the rule of the chain session: until TADS has a dated table of fee rates, a campaign **we** pay for names places in the United States only. Platforms add a country fee on top of budget and cap, which nobody holds back yet. It fails closed, and it can never hold a pause.

## Read

- `autobuild/steps/TADR-common.md`; the line of `docs/DECISIONS.md` that begins `- Chain E (25 December 2026, fees and tax` (`grep -n "fees and tax on top" docs/DECISIONS.md`)
- `packages/ads/src/model.ts` (`PlanPlace`), `packages/ads/src/change.ts` lines 25 to 60 (`ChangeAction`), `packages/ads/test/guard-inputs.ts`; `packages/ads-wire-microsoft/src/targeting.ts` lines 85 to 125 (excluded places in a request of their own); `packages/server/src/advertising/transport/platforms.ts`; `P/facts-rule.ts` (`SpendWord`); `PS/imports.ts`
- to see that it can take the place of Meta's own file, never to copy: `git show origin/claude/final-build-tadf2:autobuild/steps/TADF2S04c.md`, its part on `us-only.ts`

## Owns

- `P/managed-places.ts`, `PS/managed-places.test.ts`, `PS/places-problems.ts`, `PS/cases-facts/places.json`

## Interfaces

```ts
export type ManagedPlaces = 'united_states' | 'any';
/** What stands until the core holds a table of rates. The chain session alone lifts it. */
export const MANAGED_PLACES: ManagedPlaces = 'united_states';
/** The widest radius; null: this platform has none, so every radius is refused. */
export const MAX_RADIUS_KM: Readonly<Record<BuiltAdsPlatform, number | null>>;   // google 100, microsoft 100, meta 80, tiktok null, linkedin null
/** The kernel's PlanPlace fits. */
export interface PlannedPlace { country: string; radiusKm: number | null; latitude: number | null; longitude: number | null }
/** The binding's word for one place by its id. `label`: the platform's own stored answer about that id, '' when there is none; never a text of the plan or of the request. Anything but true refuses, a throw too. */
export type IsUsPlace = (place: { id: string; label: string }) => boolean;
export const PLACE_NOT_ALLOWED = 'place_not_allowed';
/** Whether places are asked for at all. `effect`: the core's word for what this change does to spending (`SpendWord` of P/facts-rule.ts); null when nobody gave it. */
export function asksForPlaces(change: { kind: string; status?: string }, effect: SpendWord): boolean;
/** The places of the plan, before anything is sent. null: nobody knows them, which is refused. */
export function plannedRefusal(platform: BuiltAdsPlatform, places: readonly PlannedPlace[] | null, rule?: ManagedPlaces): typeof PLACE_NOT_ALLOWED | null;
/** The places in the input of one step. `creates`: the step is `createCampaign` or `createAdGroup`. `isUsPlace` undefined refuses. */
export function foundRefusal(platform: BuiltAdsPlatform, step: { creates: boolean; places: readonly WirePlace[] | null; excludedPlaces: readonly WirePlace[] }, isUsPlace: IsUsPlace | undefined, rule?: ManagedPlaces): typeof PLACE_NOT_ALLOWED | null;

// PS/places-problems.ts: plays the cases and the generated changes against ANY implementation, so that a planted one can be judged
export interface PlacesRule { asksForPlaces: typeof asksForPlaces; plannedRefusal: typeof plannedRefusal; foundRefusal: typeof foundRefusal }
export function placesProblems(rule: PlacesRule): string[];
```

## The nine conditions

- **N1. Asked** at a create (campaign, ad group, ad, keywords), at a start of any object, at a higher budget, at a later end day. Later is judged by the end days of **all** ad groups that stand: one that ends before the new day is enough; never by the change's own `fromDay`. (The core gives null there, and null asks.)
- **N2. Never asked** at a pause, a removal, an equal or lower budget, an equal, earlier or first end day, also when the facts hold no plan. What raises without a known plan is refused.
- **N3.** At Meta the widest circle is 80 km. A found place is judged by the platform's own id, through `isUsPlace`, for **every** place in the input of `createCampaign` and `createAdGroup`.
- **N4, N5, N6** (no binding registered past the wrapper; a step in doubt may be rebuilt for its read-back only; a way to play a binding without the rule in a test only) are TADRS05b's.
- **N7. It fails closed**: a place nobody can judge, a missing `isUsPlace`, an error thrown in it: not allowed.
- **N8. A pause or removal is never refused**, proven by a planted fault each way.
- **N9.** The review of this step runs on Fable at high effort: the rule guards our money.

**Settled**

- **What a change does to spending is not worked out here.** The core says it (`facts.effect`, planned by TADS), TADRS05b hands it in. This file reads no `fromMinor`, `toMinor`, `fromDay` or `toDay`. What it does with the four words:

  | Change | Asked |
  | --- | --- |
  | `set_status` `paused`, `removed` | never, whatever `effect` says, also null |
  | `create_lead_form` | never: it belongs to the account and spends nothing |
  | `set_budget`, `set_end_day` | unless `effect` is exactly `lowers`; so `raises`, `neither` and null ask. A cut that starts a month anew `raises`, and is asked |
  | everything else (`create_campaign`, `create_ad_group`, `create_ad`, `create_keywords`, `add_negative_keywords`, `set_bid`, `set_status` `active`, a kind or a status nobody knows) | always, whatever `effect` says, also `neither` |

  `set_account_cap` has no row yet: TADRS02g gives it one. Until then it falls under "everything else"; the cases, the generated changes and the test leave it out and name it as left to TADRS02g.

  **`neither` is no permission.** The core says it of every create and bid, and means only that spending does not rise by this change alone. The kernel has no renaming today; one that comes gets a row of its own here, never the way through `neither`.

- **What it does not know it refuses**: null, an empty list, one refused place in a list of a hundred, a number that is not finite. `country` is exactly `US`: `PR`, `GU`, `us`, `USA` are refused, also with a region, a city or a postal code. When one of the three numbers of a radius is not null, all three must be finite, the radius above 0 and at most the platform's.
- **Found places**: kind `platform` through `isUsPlace`, kind `radius` through the boxes, any other kind refused. A step that `creates` with no place at all is refused. Any other step with an empty `places` beside a non-empty `excludedPlaces` is **not** judged: Microsoft sends excluded places in a request of their own, after the wanted ones were judged in theirs. Excluded places, languages, interests and ages add no place.
- **The coarse boxes for a centre, borders included**: the 48 states 24.4 to 49.5 north, 125.0 to 66.9 west; Alaska 51.0 to 71.6 north, 180.0 to 129.9 west, above 60.0 north only from 169.0 west (Russia lies beyond); Hawaii 18.8 to 22.4 north, 160.6 to 154.7 west. Accepted as coarse: Toronto, Montréal, Vancouver, Monterrey, Tijuana, Nassau, Whitehorse pass; Havana, Winnipeg, Bermuda, Chukotka do not. A test names both lists, and the comment says that no fee is named for Canada, Mexico and the Bahamas today.
- No error, log or text holds a place; only the code.

## Done when

- `places.json`, written first: at least 60 cases, each row of the table with all four words, both city lists, the borders of each box and just outside, the corner of Alaska, each platform's radius at its limit and 0.1 km above, Microsoft's step with excluded places alone, `isUsPlace` missing, throwing, answering `'true'` and 1
- `placesProblems` finds nothing for the real file and **something for each planted one**: "allow all"; "refuse a pause"; "refuse a removal without a plan"; "ask only the first place"; "a throw counts as yes"; "null counts as lowering"; "`neither` counts as lowering"
- 2,000 generated lists and changes (fast-check, seeded): one refused place always refuses the list; no pause or removal is ever asked; the capitals of the six countries with a fee are refused; with `any` nothing is; `PlanPlace` and `ChangeAction` fit by type
- the kernel is asked: what `guardChanges` lets pass under `stopped: true` is `lowers`, anything else `raises`; every generated budget, end day and start it refuses is asked, and every one it passes is not; two ad groups, one ending before the new day, are among them (N1)
- the report says for Meta, TikTok, LinkedIn and Microsoft what their `isUsPlace` reads and what an import replaces (`Replaces:`)
- `C quick PS/`, `C types`, `C free`, `C scope TADRS05a` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Replaces:`, `Conditions:` (N1 to N3, N7, N8, each with its test), `Free half:` (one line for each free step: what is there for TADRS04)

## Out of scope

- The wrapper (TADRS05b); a platform's own place data (its binding); a table of rates; any function that says what a change does to spending.

## Review

On Fable at high effort (on Opus with a line in `autobuild/FABLE_OWED.md` while Fable's weekly usage is 70 % or more), by an agent that did not see the work. Check N1 to N3, N7 and N8 one by one. Find a place outside the United States that passes, beyond the cities named here; a value or an error that opens the rule; and a change that pauses, removes or lowers and is asked although the core says it lowers; a change that comes as `neither` and gets by.
