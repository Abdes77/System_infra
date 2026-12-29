# TAB2S04b · Totals handed in

Needs in the tree: tracks TAB1 (as far as the chain session named a commit) and TAB7, both merged at the commits the chain session named. Prove it first: `node autobuild/steps/tab2-checks.mjs tree TAB1S07 TAB7`. Names quoted from TAB1 come from its briefs, written before some of its steps were built; they are to be checked against the code first; the code wins.

## Outcome

Who counts for itself (an advertising platform's daily figures, an automation of part 44) hands in its totals. All rows of a source are set together; an old message never overwrites a newer one.

## Read

- autobuild/steps/TAB2-common.md; autobuild/steps/TAB2-figures.md, section "Totals"
- packages/server-admin/src/experiments/{store,measure}.ts, packages/server/src/experiments/{tenant-store,tenant-measure,reading,errors,row}.ts
- packages/db/migrations/platform/4310_experiment_totals.sql, tenant/4311_tenant_experiment_totals.sql
- packages/server-admin/test/experiments/figure-stories/totals.ts, figures-platform-home.ts, figures-tenant-home.ts

## Owns

- packages/server/src/experiments/totals.ts (the check both homes share, and the tenant's function), packages/server-admin/src/experiments/totals.ts, index lines; the member `put` in both figure homes and the group `handed` in both story files; packages/server-admin/test/experiments/totals.test.ts, packages/server/test/experiments/tenant-totals.test.ts (new)

## Interfaces (design part 43, 7.3 and 7.4)

```ts
export interface PutTotals { testId: string; source: string; seq: number;
  rows: readonly { goal: string; stage: number; version: VersionKey; n: number; sum: number; squares: number; hits: number }[] }
/** Throws `ExperimentError` `invalid` with the issues; the whole call or nothing. */
export function checkTotals(test: TestRow, input: PutTotals): void;
export function putPlatformTotals(tx: SqlRunner, input: PutTotals): Promise<void>;
export function putTenantTotals(db: TenantDb, actor: Actor, input: PutTotals): Promise<void>;
```

- **Refused as a whole**: a goal, stage or version the test does not have; an `amount` whose `<goal>:uncut` row is missing for any stage and version that has a row, or has other `n` or `hits`; `<goal>:uncut` for a goal that is no amount; any `:missing`; the source `units` (it is the engine's own) or one that is empty or over 60 characters; a figure that is not finite or below 0, `hits` above `n`, `n` or `hits` no whole number, a `share` whose `sum` is above `n`; a row twice; more than 500 rows; `seq` no whole number from 0. An unknown test: `not_found`; a test that is not open: `wrong_state`.
- **Set, not added**: in one transaction all rows of the source are replaced (rows it no longer sends go), with the new `seq`. A lower `seq` changes nothing and is no error. An **equal** one sets the rows again: the same message twice leaves the same figures, and an advertising platform that corrects today's figures sends them with the same `seq` (the day).
- **Two calls at once** for one source: one lock per (test, source) inside the transaction (an advisory transaction lock on a hash of both, as migration 0645 does for a tenant), then `seq` is compared. An empty `rows` still needs its `seq` to be remembered: keep one row of the source with `n` 0 (the first goal, stage 1, version `a`) and say so in a comment.
- A test whose units the engine measures (F8) may get totals of another source too: they are summed. The caller answers for not counting a unit twice.
- The tenant's version is one `commitChange` (action `experiments.totals`, audit `{ source, seq, rows: <count> }`, never a figure); `authorize` as in tenant-store.ts; every statement begins with `tenant_id = $1`. `sum` and `squares` go to `numeric` as text, never through a float formatting that loses digits above 2^53: refuse a `sum` above the largest safe integer for an amount.

## Done when

- `node autobuild/steps/tab2-checks.mjs named 'platform FS08..10: |tenant FS08..10: ' packages/server-admin/test/experiments/platform-figures.test.ts packages/server-admin/test/experiments/tenant-figures.test.ts` passes
- the two test files cover each refusal above alone among good rows (nothing written); ten calls at once with mixed `seq` leave the highest; an equal `seq` with other figures sets them; B's test through A's `TenantDb`; one audit row per change and none for a lower `seq`
- `pnpm test packages/server-admin/test/experiments packages/server/test/experiments` passes; the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:`

## For the reviewer

Read the call as TADX and part 44 will make it: the same day sent twice, a day corrected with the same `seq`, a new stage in the middle. Where would a wrong figure be taken without a word? (TAB2S09 reviews `putTenantTotals` for isolation once more.)

## Out of scope

- Who hands in totals; the verdict (TAB2S04c).
