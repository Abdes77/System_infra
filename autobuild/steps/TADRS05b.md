# TADRS05b · [after TADS, TADM] `platforms/index.ts`: the list, the start, readiness

Brief to be corrected from TADRS04.

## Outcome

One list registers a binding, one call starts it in all three processes, and nothing goes live on an unread fact, on a wire without its currency repair, or past the rule of the United States. The list is empty.

## Read

- `autobuild/handoff/TADR/MERGE-30DEC.md`: what the wires in this checkout have since the merge of `main`; it wins over an older number or name below
- `autobuild/steps/TADR-common.md`; "TADR: names that differ from the specs"; `C req Q41.1501 Q41.1502 Q41.1508 Q41.1512 Q41.1519.4 Q41.2201 Q41.2208`
- `packages/server/src/advertising/binding.ts`, `core/steps.ts` (`defaultStep`), the merged `refuse`, `changes/read-back.ts`; `facts.{effect,foundPlaces,places,account}`, `markWrapped`, `bareOf`; `P/{live-file,managed-places,raising-list}.ts`; `PS/{kit,imports,money-checks,places-problems}.ts`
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
// `markWrapped(wrapped, bare)` of binding.ts is its last line. N6 has no switch here: a test that plays a binding without the rule
// registers the bare one with TADS's `setAdsBindingForTests`, which throws unless APP_ENV is `test`.
// PS/step-order.ts
export function stepOrderProblems(binding: AdsBinding, raising: RaisingList, runs?: number): string[];
```

**Settled: the start**

- For each entry: `readLive`; then `mayRegister`. **False is no failure**: outside a local environment an entry with `everPassed: false` is skipped (not registered, no `start`, `registered: false`), and the process starts. Every binding's file ends its track so.
- Only an unreadable `live.json`, a second entry of one platform, or a throw of `registerAdsBinding` or `start` stops the process, with a fixed text that names the platform. A second call does nothing. An empty list never throws.
- `moneyFactsHold`: true in a local environment (unless a test set it), else `factsHold(live, wire.apiVersion)`; no registered binding: false.
- `hardLimit` of the answer: the staff's setting for the platform (TADM) **and** `entry.hardLimit?.() !== false`. `manager` from `managerOf`, `credentials` from `platformAvailable`. No request, no token, no tenant.

**Settled: the wrapper**

- It works on a row that is not known to be `connected`. The question is `asksForPlaces(action, facts.effect)` for the change **and every joined one**; one yes is enough. A joined change whose own word the facts do not hold gets null. Nothing here works the word out.
- **Order**: first the binding's own `nextStep`. Its null is returned as it is, so a change whose last step was done becomes `applied`, whatever the plan says now. A step then passes `plannedRefusal` with the places of the campaign in `facts`, `foundRefusal` over every place in its input, **and, when the campaign stands already, `foundRefusal` over every ad group that stands** (`facts.places`, each as a step that `creates`, because a group without a place is shown everywhere): a start, a higher budget and a later end day spend in all of them, also in one a person changed at the platform. `facts.places` null: nobody can say, refused. When `nextStep` throws and the planned places are refused, the refusal is given.
- **A refusal keeps the step's name (N5).** It is the binding's own step with one thing replaced: `operation.build` throws the error of `refuse('place_not_allowed')`. Key, `after`, `objectIds`, `readBack`, `expect`, `keep` and `raises` stay. So a step that may have reached the platform is found again by its key and **read back**; if it took effect it is recorded, and nothing is lost. If it did not, sending it again needs `build`, and nothing leaves. The exemption is for the read-back only, and there is no flag anybody could set by mistake. TADS's read-back asks the *bare* binding (`bareOf`) and never calls `build` of the step in doubt (planned); our refusal as a step of its own holds without that too.
- **Labels (N3)**: before `isUsPlace` is asked, the label in the step's input is replaced by `facts.foundPlaces[id].label`, the platform's own stored answer, and by `''` when the id is not in it. **A `country` that stands there and is not `US` refuses, whatever `isUsPlace` says**: two words about one place that contradict each other are no yes. So the judgement goes by the id: Meta reads the country in the id itself; at TikTok, LinkedIn and Microsoft, whose ids do not show it, the binding reads its region word in what *that platform* answered for *that id* (TikTok's wire writes `region_code` there). A plan that says "United States" proves nothing.
- `checksBeforeStart`, `joins` and all other members stay as they are.
- **The core's one question about caps** gets its answer here: for each entry it registers, `startAdsBindings` calls TADS's `registerCapUnits(platform, { confirmed })` (planned, `limits/cap-units.ts`) before the binding is registered; `confirmed` answers `moneyFactsHold(platform)`, asked anew each time and never copied. The meaning stays in that one function. A platform without an entry is not filled, which TADS reads as not confirmed.
- **No way past it (N4)**: `PS/callers.test.ts` reads every source file of the packages and apps (as `importers.test.ts` does): only `P/index.ts` imports `registerAdsBinding`, and its one call gets the result of `withPlaces`; only `P/places-guard.ts` imports `markWrapped`. TADS's `registerAdsBinding` throws `bare_binding` by itself (planned): the rule is held twice, and the planted bare registration stays as the second proof.
- **What raises, and when** (Q41.1508, 2): `stepOrderProblems` walks every kind of `ChangeAction` with 2,000 generated states of `done`: a step whose word is `raises` comes only as the last step of `set_status`, `set_budget` or `set_end_day`, with the spec's exception for LinkedIn's `open_group` by name. **Not confirmed, see TADRS02g:** the order of the steps of `set_account_cap` and its exception; while TADRS02g is not done, `stepOrderProblems` passes that kind over and says so. One function for all bindings; the order itself is judged by TADS's `assertOrder` (`core/order-of-steps.ts`, planned), the words by our list, and a contradiction of the two is a finding.
- `PS/registered.test.ts` walks `BINDINGS`: each has a kit at `test/advertising/platforms/<platform>/kit.ts`; `currencyProblems`, `raisingProblems` and `stepOrderProblems` find nothing; its values equal the table of Q41.1501; its files pass the import rule. With an empty list it proves each over a planted entry with the toy.

## Done when

- `index.test.ts`: each sentence of Q41.1502 and of "the start"; **with `APP_ENV=production` and a planted entry with `everPassed: false` the process starts**; the three processes call it once each; `confirmed` follows what `setMoneyFactsForTests` sets, both ways, and is filled for no platform that was skipped; readiness for all six platforms (the list is a parameter of an inner function, never a hidden switch)
- `places-guard.test.ts`: `placesProblems` through the wrapper; a connected row is never asked; an unknown origin is; a place in a later step; a joined raise; a label that says US beside an id that is not; a stored country that is not US beside an `isUsPlace` that says yes; a start, a raise and a later end day with one standing ad group abroad, and with `facts.places` null; the four words of `effect`; pause and removal without a plan; `isUsPlace` missing by a cast, throwing
- **doubt**: a start sent, its answer lost, the plan turned abroad: read back as active it is `applied`, as paused nothing is sent again and it ends `failed`, `place_not_allowed`; the same after the last step was recorded
- **planted faults, each turns a test red**: allow all; refuse a pause; a bare registration in another file, and a bare one in `P/index.ts`; the untouched step given back "for the read-back" (a second real send is heard); a binding that raises early; `registerCapUnits` with a `confirmed` that always says yes; standing groups not looked at; the plan's label taken for the platform's; `neither` read as lowering; `markWrapped` called on a binding nothing holds
- the list in the merged code is empty, and a test says so
- `C apart PS/ packages/server/test/advertising tools/kpi/test/ads-bindings.test.ts packages/server-admin/test/gate`, `C types`, `C needs`, `C scope TADRS05b` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `For the screens:`, `Shared types changed:`, `Conditions:` (N1 to N9, each with its test)

## Out of scope

- The claim's check (TADRS09); any binding; a page for staff; a change of `binding.ts`.

## Review

On Fable at high effort (on Opus with a line in `autobuild/FABLE_OWED.md` while Fable's weekly usage is 70 % or more), by an agent that did not see the work. **All nine conditions, one by one**: N1 what is asked; N2 what never is; N3 80 km at Meta, and every found place by its id; N4 no registration past the wrapper; N5 the read-back alone; N6 the binding without the rule in tests only (TADS's seam, unreachable outside); N7 it fails closed; N8 no pause or removal held, with the planted faults; N9 this review itself. Then: register a binding that should not pass.
