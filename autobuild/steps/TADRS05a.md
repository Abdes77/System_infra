# TADRS05a · [free, last] Managed campaigns name places in the United States only

Built after the chain session has seen the proposal in `autobuild/PLAN_NOTES.md`. The orchestrator gives you its answer if there is one; without an answer it is built as it stands here.

## Outcome

One pure file holds, once for all five bindings, the rule of the chain session: until TADS has a dated table of fee rates, a campaign **we** pay for names places in the United States only. Platforms add a country fee on top of budget and cap, which nobody holds back yet. Whatever pauses, removes or lowers is never asked for its places.

## Read

- `autobuild/steps/TADR-common.md`; the line of `docs/DECISIONS.md` that begins `- Chain E (25 December 2026, fees and tax` (`grep -n "fees and tax on top" docs/DECISIONS.md`)
- `packages/ads/src/model.ts` (`PlanPlace`), `packages/ads/src/change.ts` lines 25 to 60 (`ChangeAction`), `packages/ads/test/guard-inputs.ts`; `packages/server/src/advertising/transport/platforms.ts`; `PS/imports.ts`
- to see that it can take the place of Meta's own file, never to copy: `git show origin/claude/final-build-tadf2:autobuild/steps/TADF2S04c.md`, its part on `us-only.ts`

## Owns

- `P/managed-places.ts`, `PS/managed-places.test.ts`, `PS/cases-facts/places.json`

## Interfaces

```ts
export type ManagedPlaces = 'united_states' | 'any';
/** What stands until the core holds a table of rates. Nothing but a test passes another value; the chain session alone lifts it. */
export const MANAGED_PLACES: ManagedPlaces = 'united_states';
/** The widest radius; null: this platform has none, so every radius is refused. */
export const MAX_RADIUS_KM: Readonly<Record<BuiltAdsPlatform, number | null>>;   // google 100, microsoft 100, meta 80, tiktok null, linkedin null
/** The kernel's PlanPlace fits. */
export interface PlannedPlace { country: string; radiusKm: number | null; latitude: number | null; longitude: number | null }
/** A change in plain values. `endDays`: of the ad groups that are not removed, null for one without an end. */
export interface PlacesChange { kind: string; status?: string; fromMinor?: number; toMinor?: number; toDay?: string; endDays?: readonly (string | null)[] }
/** The code every refusal has. */
export const PLACE_NOT_ALLOWED = 'place_not_allowed';
/** Whether places are asked for at all: false for what pauses, removes, lowers or ends. */
export function asksForPlaces(change: PlacesChange): boolean;
/** The places of the plan, before anything is sent. null: nobody knows them, which is refused. */
export function plannedRefusal(platform: BuiltAdsPlatform, places: readonly PlannedPlace[] | null, rule?: ManagedPlaces): typeof PLACE_NOT_ALLOWED | null;
/** The places as the wire gets them. `isUsPlace`: the binding's own word for a place by id, from the platform's data; anything but true refuses. */
export function foundRefusal(platform: BuiltAdsPlatform, places: readonly WirePlace[] | null, isUsPlace: (place: { id: string; label: string }) => boolean, rule?: ManagedPlaces): typeof PLACE_NOT_ALLOWED | null;
```

**Settled**

- **What it does not know it refuses**: null, an empty list, one refused place in a list of a hundred, a value that is no finite number, a function that throws.
- `country` is exactly `US`: `PR`, `GU`, `VI`, `us`, `USA` and all others are refused, also with a region, a city or a postal code. When one of the three numbers of a radius is not null, all three must be finite, the radius above 0 and at most the platform's.
- **The coarse boxes for a centre, borders included** (public facts of geography): the 48 states 24.4 to 49.5 north, 125.0 to 66.9 west; Alaska 51.0 to 71.6 north, 180.0 to 129.9 west, above 60.0 north only from 169.0 west (Russia lies beyond); Hawaii 18.8 to 22.4 north, 160.6 to 154.7 west. They are coarse and accepted so: Toronto, Montréal, Vancouver, Monterrey, Tijuana, Nassau, Whitehorse lie inside and pass; Havana, Winnipeg, Bermuda,
  Chukotka do not. A test names both lists, and the comment says that no fee is named for Canada, Mexico and the Bahamas today.
- **`asksForPlaces`** is false for: `set_status` `paused` and `removed`; `set_budget` with `toMinor` at or below `fromMinor`; `set_end_day` whose `toDay` is not later than the end of **any** ad group that has one (a first end where there was none lowers); `set_account_cap`, `create_lead_form`, `add_negative_keywords`, `create_keywords`, `set_bid` (a campaign that names another place cannot run, because its start and its raises are
  refused). It is true for `create_campaign`, `create_ad_group`, `create_ad`, `set_status` `active`, a higher budget, a later end day, **a kind it does not know and a value it cannot read** (no `fromMinor`, no `endDays`).
- Excluded places, languages, interests and ages add no place and are not judged.
- **Later wiring** (TADRS05b): every entry of `P/index.ts` must bring `isUsPlace`, by type; `startAdsBindings` registers the binding with its `nextStep` wrapped, so that a managed row passes `plannedRefusal` before the binding's own `nextStep` is asked and `foundRefusal` over every step whose input names places. So a binding cannot forget it. A connected row is never asked. This file does not change then.
- In no error, log or text stands a place; only the code.

## Done when

- `places.json`, written first: at least 60 cases with their answers, those of the text above among them: both city lists, the four borders of each box and just outside, the corner of Alaska, each platform's radius at its limit and 0.1 km above, every kind of `ChangeAction` once to each side, one cent and one day to each side
- `managed-places.test.ts` plays them; 2,000 generated lists (fast-check, seeded): one refused place always refuses the list; no change that pauses, removes or lowers is ever asked, for any generated values; with `any` nothing is refused; `PlanPlace` and `ChangeAction` fit by type; **the kernel is asked**: for generated budgets, end days and statuses, whatever `guardChanges` lets pass under `stopped: true` is never asked for its places; the capitals of Austria, France, Italy, Spain, Türkiye and the United Kingdom are refused
- the report says for Meta, TikTok and LinkedIn what their own files keep and what an import replaces (`Replaces:`)
- `C quick PS/`, `C types`, `C free`, `C scope TADRS05a` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Replaces:`, and `Free half:` (one line for each free step: what is there for TADRS04)

## Out of scope

- The wrapper (TADRS05b), a platform's own place data (its binding), a table of rates (TADS).

## Review

By an agent that did not see the work: find a place outside the United States that passes, beyond the cities named here; and a change that pauses, removes or lowers and is asked.
