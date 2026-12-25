# TADRS05b · [after TADS, TADM] `platforms/index.ts`: the list, the start, readiness

Brief to be corrected from TADRS04.

## Outcome

One list registers a binding, one call starts it in all three processes, and nothing goes live on an unread fact, on a wire without its currency repair, or without the rule of the United States. The list is empty.

## Read

- `autobuild/steps/TADR-common.md`; "TADR: names that differ from the specs"; `C req Q41.1501 Q41.1502 Q41.1512 Q41.2201 Q41.2208`
- `packages/server/src/advertising/binding.ts`, `core/steps.ts` (`defaultStep`), the merged `refuse`; `P/{live-file,managed-places,raising-list}.ts`; `PS/{kit,imports,money-checks}.ts`
- `packages/server/src/app.ts` (`createApp`), `packages/server/src/jobs/index.ts` (`registerServerJobs`), `packages/server-admin/src/app.ts` (`createAdminApp`), `LOCAL_ENVS` in `packages/server/src/auth/instance.ts`

## Owns

- `P/index.ts`, `P/places-guard.ts`, `PS/index.test.ts`, `PS/places-guard.test.ts`, `PS/registered.test.ts`
- `packages/server/src/app.ts`, `packages/server/src/jobs/index.ts`, `packages/server-admin/src/app.ts`, `packages/server/src/index.ts` (one line each)
- `tools/kpi/ads-bindings-lib/*` (`listedPlatforms`), `tools/kpi/test/ads-bindings.test.ts`

## Interfaces

```ts
export interface BindingEntry {
  binding: AdsBinding;
  /** The platform's live.json, as imported. */
  live: unknown;
  /** The platform's own word for a place by id. By type no entry comes without it. */
  isUsPlace(place: { id: string; label: string }): boolean;
  /** Registers what TADM's port takes, and does nothing else. */
  start?(): void;
  /** False while the platform's hard limit was not proven live (TikTok's transfers). Left out: nothing beside the staff's setting is asked. */
  hardLimit?(): boolean;
}
export const BINDINGS: readonly BindingEntry[] = Object.freeze([]);
export function startAdsBindings(): void;
export function moneyFactsHold(platform: AdsPlatform): boolean;
/** Refused unless APP_ENV is `test`; null takes it back. */
export function setMoneyFactsForTests(platform: AdsPlatform, holds: boolean | null): void;
export function bindingReadiness(platform: AdsPlatform): Promise<{ platform: AdsPlatform; registered: boolean; liveCheck: 'never' | 'passed' | 'live_check_old' | 'differs'; openPoints: string[]; credentials: boolean; manager: boolean; hardLimit: boolean }>;
```

**Settled**

- `startAdsBindings()` for each entry, in this order: `readLive`; local environment or `everPassed`; `registerAdsBinding` of the **wrapped** binding; `start`. An entry that fails stops the process with a fixed text that names the platform. A second call does nothing. An empty list never throws, so no variable can stop a hosted app from starting.
- **The wrapper (`places-guard.ts`)**: `withPlaces(entry)` gives a frozen copy of the binding whose `nextStep` (its own, else `defaultStep`), for `facts.account.origin` `managed` and a change `asksForPlaces` says yes to, first asks `plannedRefusal` with the places of the campaign, then lets the binding answer, then asks `foundRefusal` over every step whose input holds `targeting.places` (or the places of an extra, as TADRS04 names it). A refusal is
  `refuse('place_not_allowed')`: nothing is sent. `checksBeforeStart` and `joins` stay as they are. A managed change whose origin is unknown is asked too.
- `moneyFactsHold`: true in a local environment (unless a test set it), else `factsHold(live, wire.apiVersion)`; no binding: false.
- `hardLimit` in the answer: the staff's setting for the platform (TADM) **and** `entry.hardLimit?.() !== false`. `manager` from `managerOf`, `credentials` from `platformAvailable`. No request, no token, no tenant. For a platform without an entry: `registered: false`, `liveCheck: 'never'`.
- `PS/registered.test.ts` walks `BINDINGS`: each has a kit at `test/advertising/platforms/<platform>/kit.ts`; `currencyProblems` finds nothing for it; `raisingProblems` nothing; its values equal the table of Q41.1501; its files pass the import rule. With an empty list it proves this over a planted entry with the toy (one good, one for each missing thing).

## Done when

- `index.test.ts`: each sentence of Q41.1502 and Q41.2201 with planted entries (the list is a parameter of an inner function, never a hidden switch); a test starts the three processes' functions and counts one call each; readiness for all six platforms
- `places-guard.test.ts`: `PS/cases-facts/places.json` through the wrapper with a planted binding that names any place it is told; pauses, removals and lower amounts abroad pass; a connected row is never asked; a binding that adds a place in its second step is refused there
- the list in the merged code is empty, and a test says so
- `C quick PS/ packages/server/test/advertising tools/kpi/test/ads-bindings.test.ts packages/server-admin/test/gate`, `C types`, `C needs`, `C scope TADRS05b` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `For the screens:`, `Shared types changed:`

## Out of scope

- The claim's line (TADRS09); any binding; a page for staff (TADO).
