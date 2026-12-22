# TS9B: what every step shares

Track TS9B makes the record store answer `totals` from stored totals (small rows kept in the tenant's
own tables) when the answer is provably the same as the one computed over the records.

**Which text wins:** the code on this branch; then this file and your brief; then `autobuild/SPEC.md`; then
`docs/design/part-32.md`. The last two were written on 8 December 2026, before much of the code existed;
section 2 below lists where they are wrong. Say each new conflict you meet under `Deviations:`.

## 1. Working rules

- **Reading.** Read the files your brief names, and only the named sections of the design:
  `sed -n '/^### 2.9/,/^### 2.10/p' docs/design/part-32.md`. Never open `docs/DECISIONS.md` (2 MB) or
  `docs/ARCHITECTURE.md` whole. `docs/DECISIONS.md` only gets lines at its very end, `- TS9BS<nn>: ...`, under
  the heading `## Final build, track TS9B` that is there already.
- **Database.** `pg_ctlcluster 16 main start` before any database command; `pnpm db:setup` is safe to repeat.
- **While working:** `pnpm test <file>`; `pnpm exec biome check --write <files>`. `node
  autobuild/steps/ts9b-checks.mjs cases <group>` is what the gate runs (add `legacy` for the old record
  layout): the names of your tests must contain the tags of your brief, colon included, and each such test
  must really prove the sentence beside its tag. Run that script, never edit it.
- **Reuse before writing.** This repository usually has the piece already; section 3 names where. The report line
  `Reused:` names each existing function you used instead of writing one. A second implementation of
  something that exists is a MUST finding of the review.
- **Nothing new on screen** (rule 16): no page, block visual, layout or browser test. What a screen would show is
  in `autobuild/UI_DEFERRED.md` already.
- **No values anywhere outside the tables:** no record value, field value, bucket or dimension value in a log line,
  an audit detail, an event payload, an error text or an advice. Ids and counts only.
- Nothing you add may stop an app from starting. The feature `totals.rollups` starts off.

### The full verify (only where the brief asks for the line `Verify: exit 0`)

The gate does not run `pnpm verify`: it takes 1,150 to 1,900 s here, over its 1,000 s limit, with every test
passing. The builder runs it once to its end, when the work is complete. It contains typecheck, lint and check, so do
not run those separately. Run nothing else beside it: other tests fail under load.

```
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup sh -c 'pnpm verify > .tmp/ts9b-verify.log 2>&1; echo "TS9B-EXIT $?" >> .tmp/ts9b-verify.log' >/dev/null 2>&1 &
```

Then repeat this, with a tool timeout of 600,000 ms, until it prints `TS9B-EXIT`:

```
timeout 580 sh -c 'until grep -q "^TS9B-EXIT" .tmp/ts9b-verify.log; do sleep 5; done'; tail -n 5 .tmp/ts9b-verify.log
```

- Exit 0: write the line `Verify: exit 0`, alone on its line, nothing after it. Only after a full run that ended with 0.
- A failure your change causes: repair it and run again. Never loosen, skip or delete a test, never raise a limit.
- Only tests your change cannot touch fail: run each alone after the run has ended. If it passes alone it was load:
  name it in the report, add one line at the end of `autobuild/FINDINGS.md`
  (`- <date> (track TS9B, finding TS9B-<nn>-<n>): <file>, "<test>", red in <n> of <m> full runs, passes alone.`)
  and run the full verify again with the machine to itself.
- No green run after four, or an outside test that fails alone too: `STATUS: BLOCKED`, with the tests and the runs.

### Reviewers

Run the step's checks of the plan (`ts9b-checks.mjs cases ...`, the named tests, `node tools/verify.mjs --only
typecheck`, `--only lint`, `--only check`). No full `pnpm verify`, unless you changed product code outside the
folders of section 3. Rule 4 for reviewers ("keep the verify command passing") means these commands. A frozen
file (`packages/*/test/contract/**`, `docs/contracts/**`) changed by the step is named in your report by full path.

## 2. Settled by the plan (these correct the spec and the design)

1. **Where the code lives.** `packages/records/src/rollup/` is browser code (a rule in `.dependency-cruiser.cjs`: no
   `@erp/db`, no store). Everything that touches the database goes to `packages/records/src/store/rollup/`. The entry
   `@erp/records/rollup-maintenance` is `packages/records/src/store/rollup/index.ts`.
2. **The key of a stored row is a hash.** `text` holds up to 500 characters and `url` 2,000; four such keys do not fit an
   index entry (proven: "index row size exceeds btree maximum 2704"). The primary key of `tenant.totals_rollup_rows`
   is `(tenant_id, rollup_id, bucket, kh)`, `kh` a generated SHA-256 of `k1..k4`.
3. **Computed fields never go into stored totals.** `writeComputed` (`packages/records/src/store/computed.ts`) changes a
   stored computed value without a new version and without a change-log row, so upkeep could not see it. A field with
   `computed` is refused as dimension, date field and measured field, by the matcher, the planner and the
   shape extractors (TS9BS02). Such a total is computed live, as today. A plain field that becomes computed and plain again
   would leave wrong members that match: `writeComputed` therefore switches off, in its own transaction, every active rollup that names a field it changed.
4. **What a completed pass proves.** A transaction can commit while an older one still runs: its change-log rows lie at or
   above the horizon `H`. So a pass applies every row it can see with `txid >= cursor_txid`, also those at or above `H`,
   and at its end sets `cursor_txid = H` and `synced_at = T`, where `H` and `T` were read together in one statement
   **before** the first row was read. Rows at or above `H` are read again by the next pass (applying twice changes nothing). Only
   then is "every change committed up to `synced_at` is in" true. (Design 2.9 step 2 reads only below `H`.)
5. **A member is replaced when its version differs** from the record's (not only when it is lower).
6. **No `tenant.totals_sync`, no generation.** `totals.sync` is a loop per tenant that the queue's own keys keep single
   (TS9BS08): its continuations use the key numbers 1 and 2 in turn, and the queue holds one waiting or running job per
   key, so two loops merge into one. A schedule of 60 seconds, queued only for tenants with the key, starts it and
   restarts it if it died. Three tables, not four. The staff procedures have no `generation`.
7. **`ctx.commit` and `again` do not mix for a job started by an event** (the first commit closes the event, the
   continuation would be skipped). `again` is returned only when `ctx.event` is absent.
8. **"Nothing pending" is only believed when it can be true.** In the statement that reads the rollups, an answer also needs: the
   feed epoch is the tenant's; `cursor_txid` is not above the current horizon (after a restore of the database transaction
   numbers start again, before anybody has raised the epoch); `coalesce(synced_at, created_at)` is at most one hour old (the change log
   is emptied after 14 days, and a healthy rollup is synced at least every 10 minutes). Else the answer is live.
9. **Restore kinds.** `totals_rollups`: `keep` (definitions; a staff decision is not rewound). `totals_rollup_rows` and
   `totals_rollup_members`: `transient` (derived; millions of rows rebuilt from the restored records, never copied nor
   exported). The swap of a restore marks every active rollup for rebuild in its own transaction (TS9BS12), so nothing old is served.
10. **The key off means: ignored at once, deleted within a day.** Members hold copies of values; they must not outlive the
    feature. The daily job `totals.check` has the feature `core` and purges a tenant without the key.
11. **Only a signed-in person's request answers from stored totals.** Jobs that read as a member (exports, prints,
    notifications) stay live until TS9C, which prints "Data as of".
    And **never the formula system:** `systemReader` in `computed.ts` calls `totals` inside a save, before the change-log row of
    that save exists, and stores what it gets. So `rollups` and `explainTotals` are arguments of the public `store.totals` alone, never members of
    `StoreContext`, and the reader given to `readComputed` is a live one.
    **Age:** a stored answer is at most 120 s old. It is not kept in the 60 s totals memory. With `fresh: true` (the browser sends it after a
    person's own save) stored totals answer only when nothing is pending for the type; else live.
12. **`thenBy` stays live** with advice `group` (TS9C switches it on). The statement builder handles two keys already.
13. **KPI ids** are `TS9B-KT1` to `TS9B-KT4`. The preview header is `x-config-preview`; it is honoured for a holder of one of
    the `config.*` grants (`previewOptions` in `packages/server/src/context.ts`).
14. **`MOVE_POLICIES` does not exist** on this branch; nothing to add.
15. **Dropped by the plan:** nothing of the requirements. TS9BS05 reuses the statement of `store/totals.ts` instead of a second one.

## 3. The shapes later steps rely on

Existing pieces: `matchRollup`, `defHash`, `planRollups`, `toConstraints`, the constants and types of
`@erp/records/rollup-plan`; `totalsShapesOf` (`packages/server/src/totals/shapes.ts`); `tableOf`, `readSettings`,
`readAccess` (`packages/records/src/store/get.ts`); `fieldSql`; `runGuarded`, `liveCountOf` (`store/guard.ts`);
`commitChange`; the horizon and epoch expressions of `packages/db/src/change-feed.ts` (exported by TS9BS04); `defaultSchemaOf`
(`packages/server/src/usage-sweep.ts`); `nodesOf` (`packages/config/src/format/refs.ts`); `rolesOf`, `effectiveConfig`,
`toSchemaView`; `expandRoleVars` (`packages/permissions/src/vars.ts`).

**Tables** (migration 3200, TS9BS01): `tenant.totals_rollups` (definition and state), `tenant.totals_rollup_rows` (`bucket`,
`k1..k4 jsonb`, `kh`, `n`, `v`), `tenant.totals_rollup_members` (`record_id`, `version`, `bucket`, `k1..k4`, `kh`, `v`; index
`(tenant_id, rollup_id, bucket, kh)` for the daily comparison).
`v` is `{ "<field id>": { "<currency, '' for a number>": [sum, count] } }`; a field without a value has no entry.
A dimension without a value is JSON `null`. A record without a date lies in bucket `-infinity`.

**`packages/records/src/store/rollup/maintain.ts`** (TS9BS03)

```ts
export interface StoredRollup extends RollupDef {
  source: 'plan' | 'staff'; reason: string | null; epoch: number; cursorTxid: bigint;
  syncedAt: Date | null; backfillAfter: string | null; unneededSince: Date | null;
  checkedAt: Date | null; checkAfter: string | null; checkRow: { bucket: string; kh: string } | null; createdAt: Date;
}
export class TotalsBusy extends Error {}                       // the tenant's lock is held elsewhere
export function lockTotals(tx: TenantWriteTx, mode?: 'wait' | 'try'): Promise<void>;  // 'try' throws TotalsBusy
export function storedRollups(tx: TenantReadTx, sel?: { ids?: readonly string[]; typeId?: string; states?: readonly RollupDef['state'][] }): Promise<StoredRollup[]>;
export function insertRollup(tx: TenantWriteTx, def: PlannedRollup, source: 'plan' | 'staff'): Promise<string | null>; // null: an active one has this hash
export function setRollupState(tx: TenantWriteTx, ids: readonly string[], state: 'live' | 'disabled' | 'failed', reason: string | null): Promise<number>;
export function applyRecords(tx: TenantWriteTx, rollup: StoredRollup, type: RecordTypeDef, ids: readonly string[]): Promise<{ applied: number }>;
export function buildBatch(tx: TenantWriteTx, rollup: StoredRollup, type: RecordTypeDef): Promise<{ built: number; state: 'building' | 'live' | 'disabled' }>;
export function markUnneeded(tx: TenantWriteTx, ids: readonly string[], at: Date | null): Promise<void>;
export function saveCheck(tx: TenantWriteTx, id: string, c: { checkedAt?: Date; checkRow: StoredRollup['checkRow']; checkAfter: string | null }): Promise<void>;
export function purgeBatch(tx: TenantWriteTx, rollupId: string): Promise<{ deleted: number; more: boolean }>;
```

**`.../store/rollup/sync.ts`** (TS9BS04)

```ts
export interface Pass { horizon: bigint; at: Date; epoch: number }
export interface PassPosition { txid: bigint; id: string }
export type RebuildReason = 'epoch' | 'horizon' | 'config' | 'mismatch' | 'restore' | 'staff' | 'feature' | 'erasure';
export function readPass(tx: TenantReadTx): Promise<Pass>;     // one statement, before the first row is read
export function syncBatch(tx: TenantWriteTx, rollup: StoredRollup, type: RecordTypeDef, pass: Pass, after: PassPosition | null): Promise<{ applied: number; next: PassPosition | null }>;
export function syncNeeded(tx: TenantReadTx, rollup: StoredRollup): Promise<boolean>;
export function rebuildReasonOf(rollup: StoredRollup, type: RecordTypeDef | undefined, pass: Pass): 'epoch' | 'horizon' | 'config' | null;
export function rebuildRollups(tx: TenantWriteTx, ids: readonly string[], reason: RebuildReason, schema?: SchemaView): Promise<{ disabled: number; inserted: number }>;
export function checkRows(tx: TenantReadTx, rollup: StoredRollup): Promise<{ ok: boolean; next: StoredRollup['checkRow'] }>;   // next null: all rows compared
export function checkMembers(tx: TenantReadTx, rollup: StoredRollup, type: RecordTypeDef): Promise<{ ok: boolean; next: string | null }>;
```

`definitionAllowed(def, type): boolean` and the computed-field rule are in `@erp/records/rollup-plan` (TS9BS02), `rebuildRollups` uses them.

**`.../store/rollup/directory.ts`, `answer.ts`** and `store/totals-sql.ts` (TS9BS05), the store options `rollups?: boolean`,
`explainTotals?: boolean` and the result members `computedAt?`, `advice?` (types by TS9BS01, behaviour by TS9BS06).

**Locks and transactions.** Every write to the three tables happens in a `commitChange` whose `apply` first takes
`lockTotals`, then re-reads the rollup rows it works on (`storedRollups`), then works. The transactions are READ COMMITTED:
each statement sees what was committed before it started, so what was read before the lock is not trusted.
Every statement names the tenant (`tenant_id = $n`) besides row-level security.

## 4. The report

First line `STATUS: DONE` or `STATUS: BLOCKED`, then the "Done when" items with proof, then the lines `Verify: exit 0`,
`Reused:`, `Deviations:` (and those your brief adds), each with something under or beside it (`none` when nothing). Write a label at the
start of its own line, as here; what follows it may have any form. `ts9b-checks.mjs report <step>` tells whether the gate finds them.
