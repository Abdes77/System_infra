# TAB1S04b · Kinds, gates and the shared words of the server side

## Outcome

`packages/server/src/experiments/` exists with what both homes need before they can be written: the registry of kinds, the two gates that refuse every real kind, the error type, and the package export
`@erp/server/experiments`. Two stand-in kinds let the tests run whole lives. (This step is cut out of TAB1S07, because the stores of TAB1S05 and TAB1S06 ask a kind for its delivery and the gate for its answer.)

## Read

- autobuild/steps/TAB1-common.md; packages/experiments/src/{types,check}.ts
- packages/server/src/notifications/kinds.ts (a registry of kinds in code), packages/server/src/settings-module/registry.ts (a test seam that removes an entry)
- packages/server/src/middleware/report.ts (`reportError`); packages/jobs/src/report.ts lines 60 to 145 (`throttledReport`, `reportableError`)
- packages/server/package.json (`exports`), packages/server/src/testing.ts lines 1 to 60
- packages/server-admin/test/experiments/stories/home.ts (`kind`, `kindWithoutGate`, `kindWatchedByKind`)

## Owns

- packages/server/src/experiments/{index,by,errors,kinds,gates}.ts (new); one export line `"./experiments": "./src/experiments/index.ts"` in packages/server/package.json
- packages/server/test/experiments/{stand-in-kinds.ts,kinds.test.ts,gates.test.ts} (new)

## Interfaces

```ts
// by.ts: who moves a test. A tenant's `Actor` with a staffId is staff; any other actor is a kind.
export type By = { origin: 'ai' | 'kind' | 'watch' } | { origin: 'staff'; staffId: string };
export function byOfActor(actor: Actor): By;
// errors.ts
export class ExperimentError extends Error { readonly code: string; readonly issues?: readonly { path: string; code: string }[]; readonly detail?: Json }
// codes of this track: invalid, unknown_kind, wrong_home, no_guard, subject_busy, changed_since, wrong_state, no_apply, version_dropped, not_found
// kinds.ts (design part 43, 7.3)
export type Family = 'plan' | 'price' | 'offer' | 'text' | 'site' | 'automation';
export type FactValue = string | number | boolean | readonly string[];
export type Facts = Readonly<Record<string, FactValue>>;
export interface LimitSpec {
  code: string; kind: 'never' | 'most'; act: string; fact: string;
  op: 'is' | 'in' | 'none_of' | 'all_of' | 'below' | 'at_least' | 'at_most';
  value: { fixed: FactValue } | { staff: true; type: 'number' | 'switch' | 'list'; min?: number; max?: number; per?: 'currency'; suggested?: FactValue };
}
export type Reader = { scope: 'platform'; platform: PlatformApi } | { scope: 'tenant'; tenantId: string; db: TenantDb };
export interface Proposer { about: string; subjects(): Promise<string[]>; facts(subject: string): Promise<Json>;
  shape: ZodType; prepare(content: Json): Promise<{ ref: string; content: Json }> }
export interface TestKind {
  key: string;                       // `price`, `ads.text`, `automation:inbox.reply`; at most 80 characters
  family: Family; scope: Scope; delivery: 'drawn' | 'outside';
  watchedBy: 'engine' | 'kind';      // 'kind': the kind moves its tests itself; the engine only stores, sums and answers
  follows?: string;                  // uses the mode of another kind
  confirmsMissing: boolean;          // with limits missing a staff member confirms the amounts at the start
  acts: readonly string[]; limits: readonly LimitSpec[];
  goals(subject: string): readonly Goal[];   // the KPIs, set beforehand
  exampleSubject?: string;           // a subject `goals` is asked for when the kind is defined; default 'example'
  minDays: number; maxDays: number;
  current(read: Reader, subject: string): Promise<{ ref: string; content: Json } | null>;    // what is in use now
  facts(read: Reader, version: { ref: string; content: Json }, act: string, input: Json): Promise<Facts>;
  measure?(read: Reader, goal: Goal, units: readonly DueUnit[]): Promise<ReadonlyMap<string, number | null>>;  // null: not known yet
  propose?: Proposer;
}
export function defineTestKind(kind: TestKind): TestKind;
export function testKind(key: string): TestKind | undefined;
export function testKinds(): readonly TestKind[];
export function removeTestKindForTests(key: string): boolean;     // not exported by index.ts
// gates.ts
export interface GateTest { id: string; scope: Scope; kind: string; subject: string; origin: 'ai' | 'staff' | 'kind'; delivery: 'drawn' | 'outside'; watchedBy: 'engine' | 'kind';
  versions: readonly TestVersion[]; stages: readonly Stage[]; goals: readonly Goal[]; minDays: number; maxDays: number; rev: number }
export type GateAnswer = { ok: true; limitsRev?: number; waived?: readonly string[] } | { ok: false; code: string; detail?: Json };
/** `run`: the transaction of the start (so that track TAB3 can lock and read limits in it), who starts, what was confirmed. */
export function startGate(test: GateTest, run?: { tx: SqlRunner; by: By; confirm?: { codes: readonly string[]; rev: number } }): Promise<GateAnswer>;
export function stageGate(test: GateTest, shares: Stage['shares'], by: By, run?: { tx: SqlRunner }): Promise<GateAnswer>;
export function passGatesForTests(kind: string, gate?: { start?: typeof startGate; stage?: typeof stageGate }): () => void;   // answers the undo; not exported by index.ts
```

- `LimitSpec`, `Facts` and `FactValue` belong to the package of track TAB7, which is not in `main`. They stand here word for word until TAB3 imports them; say so in one comment.
- **`defineTestKind`** refuses: a key that is not `^[a-z][a-z0-9_.:]{0,79}$`, a key defined before, `minDays`/`maxDays` outside the rules, goals that `checkTest` refuses (ask it with `goals(exampleSubject)`, two dummy versions of 5,000 each and the kind's `delivery` and `watchedBy`), `goals` that throws, an act or a limit code twice. In the process of a software test
  (`process.env.VITEST` or `NODE_ENV=test`) a refusal throws. Anywhere else the kind is left out and reported once with the kind's key and the code: **nothing here may stop a hosted app from starting**.
- **Both gates refuse every kind with `no_guard`** until track TAB3 replaces them; only a kind named by `passGatesForTests` gets through, and that function throws outside a software test. There is no other way round: no variable, no option of a store.
- `stand-in-kinds.ts` exports `standIns(): { platform: TestKind; tenant: TestKind; noGate…; watchedByKind… }` and `useStandInKinds()` (defines them and opens their gates; answers the undo): one kind per home with a goal `winner` of measure `share` after 24 hours and a guard goal, `current` and `facts` from plain values, one kind per home without a gate, one per home with `watchedBy: 'kind'`.
  Calling it twice in one worker is safe.

## Done when

- `pnpm test packages/server/test/experiments` passes: each refusal of `defineTestKind` in a test process (throws) and in a hosted one (stubbed variables: left out, reported once, no throw); both gates for an unknown kind, a real-looking kind and a stand-in
- `index.ts` exports the public names above by name, no star export and none ending in `ForTests`; importing `@erp/server/experiments` opens no connection and registers nothing
- `pnpm check:imports` and the three phases exit 0; one full `pnpm verify` exits 0; the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:`

## For the reviewer

Look for a way in which a kind passes a gate outside a software test, and for a mistake in a kind that would throw while a hosted app starts.

## Out of scope

- Stores, units, open tests, ticks, any real kind, modes and limits.
