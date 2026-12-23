# TAB3S04 · The check at the start and at every new stage

## Outcome

The two gates that refused every real kind now check it: a test starts only when every version passes the hard limits, a test of the AI stays small, and where a price or offer has no limit a staff member has confirmed the exact amounts he saw. A share cannot be raised past the limit after the start.

## Read

- autobuild/steps/TAB3-common.md
- packages/server-admin/test/experiments/guard/{home,start,tell}.ts (frozen; the group `start` is the specification) and platform-guard-home.ts
- packages/server/src/experiments/{gates,kinds,moves,row,policy,tenant-store,errors}.ts; packages/server-admin/src/experiments/{store,policy}.ts
- packages/experiment-rules/src/{policy,limits}.ts; packages/server/test/experiments/{stand-in-kinds,gates.test}.ts; packages/server/src/experiments/by.ts; the story ST18 in packages/server-admin/test/experiments/stories/life.ts, `testInput` in stories/input.ts
- every case that calls `openGate` in packages/server-admin/test/experiments/store.test.ts (10) and packages/server/test/experiments/tenant-store.test.ts (2), and the cases under "at the same moment"

## Owns

- packages/server/src/experiments/gates.ts (replaced), locks.ts (new), by.ts, the start and `replaceMove` in moves.ts, the start in store.ts and tenant-store.ts, one optional member in kinds.ts; stand-in-kinds.ts and gates.test.ts; in packages/server-admin/test/experiments platform-guard-home.ts, tenant-guard-home.ts (new), platform-guard.test.ts, tenant-guard.test.ts (new), start-gate.test.ts (new), content-inert.test.ts (new)
- store.test.ts and tenant-store.test.ts of TAB1, only how a case gets its gate: a kind of its own with real limits, or `vi.mock` of `gates.ts` in the test file for what the home does with an answer or while a gate is asked. Every case stays, with its title and assertions

## Do not change

- packages/server-admin/test/experiments/{stories,guard}: the stories of TAB1 stay true, `no_guard` of ST18 included

## Interfaces

- **`run`** of both gates today is optional and holds the transaction only. It becomes required, and the home fills it, so that gates.ts holds no SQL and imports nothing of the staff side: `{ by, confirm?, read: Reader, policy(lock: 'share' | 'update'): Promise<{ mode, limits }>, openTestsOfAi(): Promise<number> }`. The reader reads over the transaction of the start (TAB3-common.md, "Connections": `platformApiIn(tx)`, or `{ tenantId, read: (fn) => fn(tx) }`).
- **The locks of a start turn round.** Today `startPlatformTest` locks the test's row first and takes the advisory lock of the subject in `subjectBusy` afterwards; a stop that takes them in the one order would wait for it in a circle. The home, not the gate, does point 0 before anything else: read kind and subject without a lock, `lockSubject(tx, kind, subject, tenantId?)` (locks.ts, the key as TAB3-common.md says; TAB3S08a and S08b use it), then the row `for update`, then compare kind and subject (`changed_since` when a replace changed them). `subjectBusy` keeps its look at the open tests and loses its lock. `startTenantTest` does the same inside `validate`; its `subject_busy` still comes from the index. So nothing of this subject is applied or undone between point 2 and the commit.
- **Who acts in a tenant.** `byOfActor` makes every actor without a staff id a `kind`, so today no tenant's test can be one of the AI and closing is recorded as `kind`. `createTenantTest`, `replaceTenantDraft`, `startTenantTest`, `setTenantShares` and `stopTenantTest` get `by?: 'ai' | 'kind' | 'watch'` in their options (the first two get options), read only for an actor with neither a user nor a staff id: a staff member is staff whatever `by` says, a person stays refused. One function in by.ts decides it.
- **`startGate(test, run)`**, in this order (`AI test`: the test's stored origin **or** `by` is `ai`, and `watchedBy` is `engine`):
  1. a registered kind, else `unknown_kind`; **a kind of which an act (`use` among them) is named by no limit is `no_guard`**: `checkFacts` would refuse the act of its version in use too. So the stand-ins without a gate stay refused, and `passGatesForTests` goes: the other stand-ins get the act `use` and one fixed limit per act that always holds, and their `current` answers what the test's version `a` is (today always `ref: 'current'`). No way round the gate is left, also not in a software test;
  2. `checkTest` (`startQuestion` has asked it already, and `sharesQuestion` for a stage: not a second time); and **`a` is what is in use now**: `kind.current(subject)` has the `ref` and the content of version `a` (compared as canonical JSON), else `changed_since`. A draft written before staff changed the thing would give a withdrawn version to half the units and fall back on it everywhere;
  3. the policy (`run.policy`): for a platform test `policyIn(tx, kind, 'share')`, for an AI test `'update'`, so that two starts at once count one after the other; the gate in a tenant's transaction cannot lock the platform's row, so it reads `policyOf(kind, { fresh: true })`, and a list saved at the same moment has a newer revision than the test, which pauses it until it was checked (TAB3S05). For an AI test there an advisory lock of the transaction on tenant and kind comes first;
  4. every version, `a` included: facts of the kind for the act `use`, `checkFacts` with `'skip'` for `a` and, for a challenger, with the codes of point 6 as waived. A refusal answers the limit's code with `{ version }`. `facts` that throws is `fact_missing`;
  5. for an AI test: `ENGINE_LIMITS` through `checkFacts` with `withEngineValues`; the facts are the challengers' share together (act `test.stage`, fact `challengersShare`) and the open tests of the kind of origin `ai` (of this tenant, for a tenant's test) with this one (act `test.start`, fact `openTests`; story GS11: tests of staff do not count), counted under the lock of point 3;
  6. `missingCodes` of the kind's own limits. Without any: start. A kind that does not confirm: start, with the codes as `waived`, exactly as `missingCodes` answers them (`price_floor:EUR`, with the currency: `checkFacts` compares the same text). A kind with `confirmsMissing`: `limits_missing` with `{ codes, rev, amounts }`, unless `confirm.codes` holds exactly these codes (as a set) and `by` is staff; then `waived_by` and `waived_rev` are stored too. Origins `ai` and `kind` never confirm.
  The answer (`GateAnswer`) carries `limitsRev` and `waived`, and for a confirmed start who confirmed; `startMove` stores them, `waived_by` and `waived_rev` too (nothing writes these two today), and **sets `watched_until`** to `now` + 60 minutes (3 hours for a tenant's test): the versions were checked this moment, and without it every unit would get `a` until the first tick.
- **`amounts?(read, version): Promise<{ lowMinor: number; highMinor: number; currency: string }>`** joins `TestKind` (per seat and month). `defineTestKind` refuses `confirmsMissing` without it, and `confirmsMissing` for the scope `tenant` (only plans, prices and offers of the platform charge a company).
- **The rev.** The start is compare-and-set on `confirm.rev` as TAB1 made it (`startQuestion`, before the gate is asked). For a kind that confirms, `changed_since` carries `{ codes, rev, amounts }` of the draft as it is now: `startQuestion` cannot read, so the home asks the gate's own function for them. `rev` is the draft's and says nothing of the list. **A list saved between showing the amounts and the confirmation is no `changed_since`**; it is judged as it is now: a code that got a value is held to it (point 4) and no longer among the missing ones, so the sent codes are too many and the answer is `limits_missing` with the new ones; a new code or currency without a value the same. No story tells it: cases of start-gate.test.ts do.
- **Origin.** A draft that the AI replaces **or starts** becomes a test of origin `ai` (`replaceMove` and `startMove`, which keep the origin today; it never goes back to `staff`), so nobody gets a large AI test by letting it rewrite a draft of staff, and one it only started is counted at point 5 too.
- **`stageGate(test, shares, by, run)`**: `checkTest` with the new shares and, for an AI test, `test_share_most`, whoever asks (staff too, design 7.4). The stage 9,000 to 1,000 of an apply does not pass this gate: only the engine makes it (TAB3S08a).
- **Q43.312**: `content-inert.test.ts` plants a permission, a role, another tenant's id, a tax rate, a limit (`limits`, `waived`, `test_share_most`), a mode, `state`, `origin`, `by` and `confirm` in a version's content and in its ref, runs the start, a stage and a save, and shows that rows, waived codes, mode and answers are the same as without them.

## Done when

- `needs TAB3S04` passes; `told platform start …/platform-guard.test.ts` and `told tenant start …/tenant-guard.test.ts` pass (8 and 6 stories)
- `start-gate.test.ts` has: each point alone; a list saved at once with a start (both orders: seen, or the save waits and then sees the open test); a start at once with a stop, a replace that changes the subject and a save of the list, six at a time in both homes, no deadlock and no hang in 200 rounds; a list saved between the amounts and the confirmation: a floor that a version breaks, one that all pass, a value for one of two codes, a new currency; two AI starts at once at the third place, in both homes: one refused, whichever order; `a` with an old ref, with the right ref and other content, and a subject that has nothing in use; a draft of staff replaced or started by the AI with 2,001 of 10,000; the confirmation with a code too many, one too few, in another order and by the AI; a repeated start; the lowest and highest amount of each version; a limit whose stored value is above the default
- all stories of TAB1 still pass: `pnpm test packages/server-admin/test/experiments packages/server/test/experiments`; `git grep passGatesForTests` finds nothing
- the three phases and one full `pnpm verify` exit 0; the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- The check before an act (TAB3S06a), staff procedures (TAB3S10a), any real kind; KTB 1 and KTB 2 through the real gate (TAB3S11, once TAB1S10 is merged). No review follows: TAB3S07 reviews it.
