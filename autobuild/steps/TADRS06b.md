# TADRS06b · [after TADS, TADM] The frame: a real wire talks to a simulated platform, and the sample

Brief to be corrected from TADRS04.

## Outcome

`runWith(kit, world)` puts a platform's speaker between the door and TADS's simulated platform. A sample for TADS's simulated wires of Google and Meta proves it. No binding of a real platform is needed.

## Read

- `autobuild/steps/TADR-common.md`; "TADR: names that differ from the specs"; `C req Q41.1503 Q41.2203 Q41.1509`
- `PS/{speaker,kit}.ts`; the merged `packages/server/test/advertising/sim/` (`startSim`, `startWorld`, the wires of Google and Meta) and `packages/server/test/advertising/managed/sim/`; `packages/server/src/advertising/transport/{accounts,reach}.ts` (signatures of `checkAccount`, `staysInAccount`)

## Owns

- `PS/connect.ts`, `PS/look.ts`, `PS/kit.ts` (adds the type below), `PS/connect.test.ts`, `PS/sample/**`, `PS/speaker.ts` (only an optional member that turns out to be missing)

## Interfaces and what is settled

- Hand `say` and `refusalOf` the very object `hear` returned, never a copy: TikTok's speaker refuses a copy (review of TADRS01f).

```ts
/** What a binding's kit.ts exports once TADS is there. */
export interface BindingKit extends SpeakerKit { entry: BindingEntry; faults: readonly PlantedFault<BindingKit>[]; subject?: SayingSubject }
export function runWith(kit: BindingKit, world: SimWorld, traits?: SpeakerTraits): RunningWith;   // sets the fake, gives the requests heard, `undo()`
```

- **The binding that runs is the held one**: `runWith` puts `withPlaces(kit.entry)` in the place of what is registered for the platform (`setAdsBindingForTests`, planned by TADS), and `undo()` takes it back. So every case, every KPI and the live check run with the rule of the United States; a run without it hands over the bare binding and says why (N6). A sample never collides with a real entry of its platform.
- **It takes the kit and not a speaker** (the spec says `speaker`): the world comes first, then `kit.makeSpeaker(look, traits)`, new for each world.
- For one request: `hear` (with `{ asPage, now }`, the world's clock) → the door's two looks over the finished request, `checkAccount` and `staysInAccount`; every request of a managed row without `objects` is a finding → `refusalOf`: a code ends here, the simulated platform does **not** act → the simulated platform acts, with TADS's fate → `dress` → `say`. A `lost_after` acts and answers nothing.
- **The row and the `objectIds` come from what is being sent, never from the ids in the request**: TADS's observer (`setSendObserverForTests`, planned) says tenant, account, change, step and `objectIds` right before each request; for a procedure without a change its account, as TADRS04 names it. Where the speaker gives `objectKinds`, each is compared with the kind of the step's id: our own id under another kind is a finding. A request with no such source is a finding. Looked up through the request, tenant B's object would be compared with B's row and pass.
- **What is not there is unknown**: a member absent from `Heard.input` is never handed on as null or as a default; the simulated platform gets what is there, and `connect.ts` throws when it cannot act without the rest, naming the member.
- **Lists without a marker**: `findByMarker` and `manager.findAccounts` heard without one are answered with all objects of that kind (all accounts), archived ones too, deleted ones never.
- **A cap** is set to the sum as heard, and nothing is added: so the platforms do it. **Not confirmed, see TADRS02g:** the limit heard is at most the step's `limitMinor` and equals the counter of `facts.cap` plus what may still leave; the simulated platform's counter may have gone on since, and the frame says so when a limit follows it (the comparison is built in TADRS06d with the cases). A kit whose binding has `capAvailable` without `capCounter` is refused by name.
- **An account's real spending** is `look.account(id).spentMinor`, the simulated platform's own counter, also without a cap; nothing is added to a value.
- **One world, two tenants, one speaker, one look.** `owner` answers for the objects of both; so an id of tenant B in a request of tenant A is heard, acted on by nobody, and found by the two looks. This is what the speaker's check cannot see.
- `look.ts` answers from the world: currency, digits (of `@erp/money`), zone, the account's counter, owner, Page, whether it is ours, whether an ad shows a video, and the business's Pages with its open requests, all of them (the speaker cuts). An object that is archived or deleted keeps its owner.
- `currency` heard and not the account's: a finding, unless the speaker refused it by itself.
- Ids: each platform's own form comes from the kit or, for the sample, from TADS's wires. A managed run writes a `ready` manager row with an id in the platform's own form (Meta refuses `fake-manager-meta`).
- **The sample** (`PS/sample/`): a speaker, a binding and a kit for TADS's simulated wires of Google and Meta. It is never in `BINDINGS`; a test says so.

## Done when

- `connect.test.ts`: a launch of a small plan, connected and managed, with both samples: what stands in our tables is what the simulated platform has; each fate once; each point above once, with a speaker that provokes it; the two looks run over every request; a world with two tenants under one manager and one sign-in, each launching at once: every object ends with its own tenant, and an id exchanged between them at each operation is found; two worlds never mix speakers
- a managed plan abroad, played through `runWith`, sends nothing; the same with the rule lifted runs
- a planted request without `objects` for a managed row leaves nothing and is reported; **the door's `owned` answering always true, with a swapped object id, is found by the frame**
- `C quick PS/ packages/server/test/advertising/sim`, `C types`, `C needs`, `C scope TADRS06b` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Shared types changed:`

## Out of scope

- Playing the cases (TADRS06c); changing TADS's simulated platform: what it lacks is `STATUS: BLOCKED` with the need, or, where the case can be played by the frame alone, done in `connect.ts` and said.
