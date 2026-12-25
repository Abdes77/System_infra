# TADRS05b · [after TADS, TADM] `platforms/index.ts`: the list, the start, readiness

Brief to be corrected from TADRS04.

## Outcome

One list registers a binding, one call starts it in all three processes, and nothing goes live on an unread fact, on a wire without its currency repair, or past the rule of the United States. The list is empty.

## Read

- `autobuild/steps/TADR-common.md`; "TADR: names that differ from the specs"; `C req Q41.1501 Q41.1502 Q41.1508 Q41.1512 Q41.1519.4 Q41.2201 Q41.2208`
- `packages/server/src/advertising/binding.ts`, `core/steps.ts` (`defaultStep`), the merged `refuse`, `changes/read-back.ts`; the export of `@erp/ads` that says a change lowers; `P/{live-file,managed-places,raising-list}.ts`; `PS/{kit,imports,money-checks,places-problems}.ts`
- `packages/server/src/app.ts` (`createApp`), `packages/server/src/jobs/index.ts` (`registerServerJobs`), `packages/server-admin/src/app.ts` (`createAdminApp`), `LOCAL_ENVS` in `packages/server/src/auth/instance.ts`

## Owns

- `P/index.ts`, `P/places-guard.ts`, `PS/index.test.ts`, `PS/places-guard.test.ts`, `PS/registered.test.ts`, `PS/step-order.ts`, `PS/callers.test.ts`
- `packages/server/src/app.ts`, `packages/server/src/jobs/index.ts`, `packages/server-admin/src/app.ts` (one line each), `packages/server/src/index.ts` (the exports below)
- `tools/kpi/ads-bindings-lib/*` (`listedPlatforms`), `tools/kpi/test/ads-bindings.test.ts`

## Interfaces

```ts
// P/index.ts
export interface BindingEntry {
  binding: AdsBinding;
  /** The platform's live.json, as imported. */
  live: unknown;
  /** What each operation can do to the spending. */
  raising: RaisingList;
  /** The platform's own word for a place by id (P/managed-places.ts). By type no entry comes without it. */
  isUsPlace: IsUsPlace;
  /** Registers what TADM's port takes, and does nothing else. */
  start?(): void;
  /** False while the platform's hard limit was not proven live (TikTok's transfers). Left out: nothing beside the staff's setting is asked. */
  hardLimit?(): boolean;
}
export const BINDINGS: readonly BindingEntry[] = Object.freeze([]);
export function startAdsBindings(): void;
/** Registered in this process, for the alert of TADRS09. */
export function registeredAdsPlatforms(): readonly AdsPlatform[];
export function moneyFactsHold(platform: AdsPlatform): boolean;
export function setMoneyFactsForTests(platform: AdsPlatform, holds: boolean | null): void;
export function bindingReadiness(platform: AdsPlatform): Promise<{ platform: AdsPlatform; registered: boolean; liveCheck: 'never' | 'passed' | 'live_check_old' | 'differs'; openPoints: string[]; credentials: boolean; manager: boolean; hardLimit: boolean }>;
// packages/server/src/index.ts exports startAdsBindings, registeredAdsPlatforms, moneyFactsHold, bindingReadiness

// P/places-guard.ts
/** A frozen copy that always has a `nextStep` (its own, else `defaultStep`), held by the rule. */
export function withPlaces(entry: Pick<BindingEntry, 'binding' | 'isUsPlace'>): AdsBinding;
/** Whether `withPlaces` made it. */
export function isHeld(binding: AdsBinding): boolean;
/** N6: 'any' plays every binding without the rule; null takes it back. Throws unless APP_ENV is `test`, and one that was set counts no longer when it is not. */
export function setPlacesRuleForTests(rule: ManagedPlaces | null): void;
// PS/step-order.ts
export function stepOrderProblems(binding: AdsBinding, raising: RaisingList, runs?: number): string[];
```

**Settled: the start**

- For each entry: `readLive`; then `mayRegister`. **False is no failure**: outside a local environment an entry with `everPassed: false` is skipped (not registered, no `start`, `registered: false`), and the process starts. Every binding's file ends its track so.
- Only an unreadable `live.json`, a second entry of one platform, or a throw of `registerAdsBinding` or `start` stops the process, with a fixed text that names the platform. A second call does nothing. An empty list never throws.
- `moneyFactsHold`: true in a local environment (unless a test set it), else `factsHold(live, wire.apiVersion)`; no registered binding: false.
- `hardLimit` of the answer: the staff's setting for the platform (TADM) **and** `entry.hardLimit?.() !== false`. `manager` from `managerOf`, `credentials` from `platformAvailable`. No request, no token, no tenant.

**Settled: the wrapper**

- It works on a row that is not known to be `connected`. The question is `asksForPlaces(action, lowers)` for the change **and every joined one**; one yes is enough. `lowers` comes from the one export of `@erp/ads`, with the facts TADRS04 names; when it cannot be had or throws, null. Nothing here works it out.
- **Order**: first the binding's own `nextStep`. Its null is returned as it is, so a change whose last step was done becomes `applied`, whatever the plan says now. A step then passes `plannedRefusal` with the places of the campaign in `facts`, and `foundRefusal` over every place in its input. When `nextStep` throws and the planned places are refused, the refusal is given.
- **A refusal keeps the step's name (N5).** It is the binding's own step with one thing replaced: `operation.build` throws the error of `refuse('place_not_allowed')`. Key, `after`, `objectIds`, `readBack`, `expect`, `keep` and `raises` stay. So a step that may have reached the platform is found again by its key and **read back**; if it took effect it is recorded, and nothing is lost. If it did not, sending it again needs `build`, and nothing leaves. The exemption is for the read-back only, and there is no flag anybody could set by mistake.
- **Labels (N3)**: before `isUsPlace` is asked, the label in the step's input is replaced by the platform's own stored answer about that id (`ads_assets`, as TADRS04 names it), and by `''` when there is none. So the judgement goes by the id: Meta reads the country in the id itself; at TikTok, LinkedIn and Microsoft, whose ids do not show it, the binding reads its region word in what *that platform* answered for *that id* (TikTok's wire writes `region_code` there). A plan that says "United States" proves nothing.
- `checksBeforeStart`, `joins` and all other members stay as they are.
- **No way past it (N4)**: `PS/callers.test.ts` reads every source file of the packages and apps (as `importers.test.ts` does): only `P/index.ts` imports `registerAdsBinding`, and its one call gets the result of `withPlaces`. At run time `startAdsBindings` registers only what `isHeld`. **`registerAdsBinding` itself is TADS's file**: refusing a bare binding there would be a change of it, which is asked of TADS and not made here; the test over callers is what holds.
- **What raises, and when** (Q41.1508, 2): `stepOrderProblems` walks every kind of `ChangeAction` with 2,000 generated states of `done`: a step whose word is `raises` comes only as the last step of `set_status`, `set_budget`, `set_end_day` or `set_account_cap`, with the two exceptions of the spec by name. One function for all bindings.
- `PS/registered.test.ts` walks `BINDINGS`: each has a kit at `test/advertising/platforms/<platform>/kit.ts`; `currencyProblems`, `raisingProblems` and `stepOrderProblems` find nothing; its values equal the table of Q41.1501; its files pass the import rule. With an empty list it proves each over a planted entry with the toy.

## Done when

- `index.test.ts`: each sentence of Q41.1502 and of "the start"; **with `APP_ENV=production` and a planted entry with `everPassed: false` the process starts**; the three processes call it once each; readiness for all six platforms (the list is a parameter of an inner function, never a hidden switch)
- `places-guard.test.ts`: `placesProblems` through the wrapper; a connected row is never asked; an unknown origin is; a place in a later step; a joined raise; a label that says US beside an id that is not; pause and removal without a plan; `isUsPlace` missing by a cast, throwing
- **doubt**: a start sent, its answer lost, the plan turned abroad: read back as active it is `applied`, as paused nothing is sent again and it ends `failed`, `place_not_allowed`; the same after the last step was recorded
- **planted faults, each turns a test red**: allow all; refuse a pause; a bare registration in another file, and a bare one in `P/index.ts`; the untouched step given back "for the read-back" (a second real send is heard); a binding that raises early; `setPlacesRuleForTests` outside `APP_ENV=test`
- the list in the merged code is empty, and a test says so
- `C apart PS/ packages/server/test/advertising tools/kpi/test/ads-bindings.test.ts packages/server-admin/test/gate`, `C types`, `C needs`, `C scope TADRS05b` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `For the screens:`, `Shared types changed:`, `Conditions:` (N1 to N9, each with its test)

## Out of scope

- The claim's check (TADRS09); any binding; a page for staff; a change of `binding.ts`.

## Review

On Fable at high effort (on Opus with a line in `autobuild/FABLE_OWED.md` while Fable's weekly usage is 70 % or more), by an agent that did not see the work. **All nine conditions, one by one**: N1 what is asked; N2 what never is; N3 80 km at Meta, and every found place by its id; N4 no registration past the wrapper; N5 the read-back alone; N6 the seam in tests only; N7 it fails closed; N8 no pause or removal held, with the planted faults; N9 this review itself. Then: register a binding that should not pass.
