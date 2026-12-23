# TAB3S04 · The check at the start and at every new stage

## Outcome

The two gates that refused every real kind now check it: a test starts only when every version passes the hard limits, a test of the AI stays small, and where a price or offer has no limit a staff member has confirmed the exact amounts he saw. A share cannot be raised past the limit after the start.

## Read

- autobuild/steps/TAB3-common.md
- packages/server-admin/test/experiments/guard/{home,start,tell}.ts (frozen; the group `start` is the specification) and platform-guard-home.ts
- packages/server/src/experiments/{gates,kinds,moves,row,policy,tenant-store,errors}.ts; packages/server-admin/src/experiments/{store,policy}.ts
- packages/experiment-rules/src/{policy,limits}.ts; packages/server/test/experiments/{stand-in-kinds,gates.test}.ts; the story ST18 in packages/server-admin/test/experiments/stories/life.ts

## Owns

- packages/server/src/experiments/gates.ts (replaced), the start and `replaceMove` in moves.ts, the start in store.ts and tenant-store.ts, one optional member in kinds.ts; stand-in-kinds.ts and gates.test.ts; in packages/server-admin/test/experiments platform-guard-home.ts, tenant-guard-home.ts (new), platform-guard.test.ts, tenant-guard.test.ts (new), start-gate.test.ts (new), content-inert.test.ts (new)

## Do not change

- packages/server-admin/test/experiments/{stories,guard}: the stories of TAB1 stay true, `no_guard` of ST18 included

## Interfaces

- **`startGate(test, run)`**, inside the transaction of the start, in this order (`AI test`: the test's stored origin **or** `by` is `ai`, and `watchedBy` is `engine`):
  0. `lockSubject(tx, kind, subject)`, then the test's row (TAB3-common.md, "One lock order"; this step makes the function, TAB3S08a and S08b use it). So nothing of this subject is applied or undone between point 2 and the commit;
  1. a registered kind, else `unknown_kind`; **a kind of which an act (`use` among them) is named by no limit is `no_guard`**: `checkFacts` would refuse the act of its version in use too. So the stand-ins without a gate stay refused, and `passGatesForTests` goes: the other stand-ins get the act `use` and one fixed limit per act that always holds, and their `current` answers what the test's version `a` is (today always `ref: 'current'`). No way round the gate is left, also not in a software test;
  2. `checkTest`; and **`a` is what is in use now**: `kind.current(subject)` has the `ref` and the content of version `a` (compared as canonical JSON), else `changed_since`. A draft written before staff changed the thing would give a withdrawn version to half the units and fall back on it everywhere;
  3. the policy: for a platform test `policyIn(tx, kind, 'share')`, for an AI test `'update'`, so that two starts at once count one after the other; the gate in a tenant's transaction cannot lock the platform's row, so it reads `policyOf(kind, { fresh: true })`, and a list saved at the same moment has a newer revision than the test, which pauses it until it was checked (TAB3S05). For an AI test there an advisory lock of the transaction on tenant and kind comes first;
  4. every version, `a` included: facts of the kind for the act `use`, `checkFacts` with `'skip'` for `a` and, for a challenger, with the codes of point 6 as waived. A refusal answers the limit's code with `{ version }`. `facts` that throws is `fact_missing`;
  5. for an AI test: `ENGINE_LIMITS` through `checkFacts` with `withEngineValues`; the facts are the challengers' share together and the open tests of the kind (of this tenant, for a tenant's test) with this one, counted under the lock of point 3;
  6. `missingCodes` of the kind's own limits. Without any: start. A kind that does not confirm: start, with the codes as `waived`, exactly as `missingCodes` answers them (`price_floor:EUR`, with the currency: `checkFacts` compares the same text). A kind with `confirmsMissing`: `limits_missing` with `{ codes, rev, amounts }`, unless `confirm.codes` holds exactly these codes (as a set) and `by` is staff; then `waived_by` and `waived_rev` are stored too. Origins `ai` and `kind` never confirm.
  The answer carries `limitsRev` and `waived`; the start stores them, and **sets `watched_until`** to `now` + 60 minutes (3 hours for a tenant's test): the versions were checked this moment, and without it every unit would get `a` until the first tick.
- **`amounts?(read, version): Promise<{ lowMinor: number; highMinor: number; currency: string }>`** joins `TestKind` (per seat and month). `defineTestKind` refuses `confirmsMissing` without it, and `confirmsMissing` for the scope `tenant` (only plans, prices and offers of the platform charge a company).
- **The rev.** The start is compare-and-set on `confirm.rev` as TAB1 made it. For a kind that confirms, `changed_since` carries `{ codes, rev, amounts }` of the draft as it is now.
- **Origin.** A draft that the AI replaces becomes a test of origin `ai` (`replaceMove` in moves.ts; the stored origin never goes back to `staff`), so nobody gets a large AI test by letting it rewrite a draft of staff.
- **`stageGate(test, shares, by, run)`**: `checkTest` with the new shares and, for an AI test, `test_share_most`, whoever asks (staff too, design 7.4). The stage 9,000 to 1,000 of an apply does not pass this gate: only the engine makes it (TAB3S08a).
- **Q43.312**: `content-inert.test.ts` plants a permission, a role, another tenant's id, a tax rate, a limit (`limits`, `waived`, `test_share_most`), a mode, `state`, `origin`, `by` and `confirm` in a version's content and in its ref, runs the start, a stage and a save, and shows that rows, waived codes, mode and answers are the same as without them.

## Done when

- `needs TAB3S04` passes; `told platform start …/platform-guard.test.ts` and `told tenant start …/tenant-guard.test.ts` pass (8 and 6 stories)
- `start-gate.test.ts` has: each point alone; a list saved at once with a start (both orders: seen, or the save waits and then sees the open test); a start at once with a stop, a replace and a save of the list, no deadlock in 200 rounds; two AI starts at once at the third place, in both homes: one refused, whichever order; `a` with an old ref, with the right ref and other content, and a subject that has nothing in use; a draft of staff replaced or started by the AI with 2,001 of 10,000; the confirmation with a code too many, one too few, in another order and by the AI; a repeated start; the lowest and highest amount of each version; a limit whose stored value is above the default
- all stories of TAB1 still pass: `pnpm test packages/server-admin/test/experiments packages/server/test/experiments`; `git grep passGatesForTests` finds nothing
- `KTB_STEP=TAB3S04 node tools/kpi/experiments.mjs --only KTB1,KTB2 --gate` exits 0 (its stand-ins go through the real gate now)
- the three phases and one full `pnpm verify` exit 0; the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- The check before an act (TAB3S06a), staff procedures (TAB3S10a), any real kind. No review follows: TAB3S07 reviews it.
