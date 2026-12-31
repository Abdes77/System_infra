# TAB3S03c · Writing modes and the staff's list

## Outcome

Staff code can set a mode and save a list, under locks that a start at the same moment respects. There is **one file in the whole repository that writes them**, `packages/server-admin/src/experiments/policy.ts`, and a test keeps it that way. The platform's home is connected to the stories for the first time.

## Read

- autobuild/steps/TAB3-common.md
- packages/server-admin/test/experiments/guard/{home,list,tell}.ts and memory-guard-home.ts (frozen; the group `list` is the specification)
- packages/server/src/experiments/{policy,kinds,by,errors}.ts; packages/experiment-rules/src/{policy,limits}.ts; packages/server-admin/src/experiments/{store,index}.ts; packages/server-admin/src/audit.ts (`staffAudit`)
- packages/db/migrations/platform/{4300_experiments,4320_experiment_policy}.sql; packages/server-admin/test/experiments/platform-home.ts (TAB1's adapter) and packages/server/test/experiments/{platform-tests,stand-in-kinds}.ts
- packages/db/src/platform-api.ts: `poolOf`, `platformApi` (its inner `rows` and `first`), `authDb`; packages/db/test/experiment-policy-functions.test.ts lines 55 to 125

## Owns

- packages/server-admin/src/experiments/policy.ts (new) with its index lines
- in packages/server/src/experiments: the word `export` before `modeKeyOf` in policy.ts, its line in index.ts, its name in the list of packages/server/test/experiments/kinds.test.ts
- `platformApiIn` in packages/db/src/platform-api.ts with its line in packages/db/src/index.ts, and a test of it beside those of `platformApi`; packages/db/test/experiment-policy-functions.test.ts: only the order in which it locks (below)
- packages/server-admin/test/experiments/{policy.test.ts,only-writer.test.ts,platform-guard-home.ts,platform-guard.test.ts} (new)

## Interfaces

```ts
export function policyIn(tx: SqlRunner, kind: string, lock: 'share' | 'update'): Promise<{ mode: Mode; limits: StaffLimits }>;
export function setMode(tx: SqlRunner, input: { target: string; mode: Mode; expectedRev: number }, by: By): Promise<{ rev: number }>;
export function saveLimits(tx: SqlRunner, input: { kind: string; values: Readonly<Record<string, FactValue | null>>; expectedRev: number; reason: string }, by: By): Promise<{ rev: number; limitsRev: number; complete: boolean; openTests: 'checked' | 'checked_later' }>;
export function listKinds(conn: SqlRunner): Promise<KindPolicyRow[]>;   // stored and in force, complete, missing, suggested values, rev
/** Newest first, by `limits_rev`; TAB3S10a makes the cursor of it. */
export function limitHistory(conn: SqlRunner, kind: string, page: { before?: number; limit: number }): Promise<readonly { limitsRev: number; limits: …; by: string; reason: string; at: string }[]>;
```

- **`platformApiIn(tx: SqlRunner): PlatformApi`**: the functions of `platformApi` over a transaction that is open already, the same code with another connection under it. Without it a kind that is asked inside a platform transaction takes a second connection of the pool of 4, and a few saves or starts at once hang for ever (TAB3-common.md, "Connections"). The `Reader` of every kind asked inside a platform transaction is `{ scope: 'platform', platform: platformApiIn(tx) }`.
- **Which key's mode holds** is decided by `modeKeyOf(kind)` of packages/server/src/experiments/policy.ts (`{ key, family }` of the end of the chain of `follows`; null for a circle or an unknown end, then only the kind's own row is locked). It is private there today: export it and use it here to know which rows to lock; **do not write a second one**. This package reaches that folder only through `@erp/server/experiments`, so it goes through index.ts; a relative import into the other package is not the way.
- Locks: TAB3-common.md, "One lock order", point 4; both writers read tests without a lock.
- **`policyIn`** reads the rows inside the transaction and asks `policyFrom`. It locks the kind's row, the family's and the followed kind's, **one after the other in the order of their keys**. A row that is not there is made at its turn (`on conflict do nothing`, `rev` stays 0) and not before: an insert is a lock, and the kind's row made first and then `family:…` locked would meet a `setMode` of the family the other way round. The family's row is made too, else a mode stored for a family for the first time would pass an apply unseen. `setMode` and `saveLimits` lock in the same order.
- experiment-policy-functions.test.ts plants `family:price` before `family:offer` in one transaction and deletes the family rows without an order. Beside the tests of this step that can end in a deadlock: plant `family:offer` first (the expectations change places), and lock the rows `order by kind for update` before the delete. No case is lost.
- **`setMode`** for `family:<f>` sets `mode` null in the rows of that family's registered kinds and of stored rows whose key belongs to it, in the same transaction. `expectedRev` is the `rev` of the target's row, 0 without one, else `changed_since`. A row that a start's lock made between the look and the save still has `rev` 0, so staff's first save works.
- **`saveLimits`** takes a part of the list: a value sets, `null` removes, what is not named stays; saving also confirms, with `values: {}` too. Refusals, none of which writes: `invalid` with the issues of `valueFaults` and for the reason; `changed_since`; `in_test` for a `null` on a value that is stored while a test of the kind is open (the platform's table; for a kind with scope `tenant` the open rows of `platform.experiment_index`); `in_use_breaks` with `{ subject, ref, code }` for each version that breaks. Checked are, for a platform kind: `current` of every subject of `subjects()`, of every open test and of every apply that stands, and **version `a` and, while `watching`, the winner of every open test** (while watching `current` is the winner, and `a` still acts for a tenth of the units and comes back with a return); with `checkFacts`, `'skip'` and every act of the kind but the engine's. `facts` that throws counts as breaking. For a kind with scope `tenant` nothing is checked now and the answer says `checked_later` (each tenant's tick does it, and every act is checked anyway).
  A save writes the row (`limits_rev` + 1, `rev` + 1, confirmed) and the history row. Both writers need origin `staff`.
- `only-writer.test.ts` reads every `.ts`, `.mjs` and `.sql` file of packages, apps and tools without tests and migrations 4320 to 4329 and fails when a file other than this policy.ts names `experiment_kinds` or `experiment_limit_history` in an insert, update, delete, truncate or merge, or through the drizzle table; a planted text proves that it sees each form.
- `platform-guard-home.ts` connects the base members of `GuardHome` and `list`. `place` puts a test into a state by SQL as the owner, for tests only; later steps add `start`, `arm`, `apply` and `watch`.

## Done when

- `needs TAB3S03c` passes; `node autobuild/steps/tab3-checks.mjs told platform list packages/server-admin/test/experiments/platform-guard.test.ts` passes: 8 stories
- `policy.test.ts`: two saves at once on a kind with and without a row; **read `rev` 0, then a lock makes the row, then a save and a mode with `expectedRev` 0 work**; a save at once with `policyIn(…, 'share')` in an open transaction waits; each refusal leaves row, revision and history; `null` for a value that is not stored; a floor above the old version while the winner is watched, and at once with the undo of that winner; a kind of scope `tenant`; the AI, a kind and the watch cannot set or save; two families and a followed kind locked by two transactions in opposite wishes: no deadlock; **the first mode of a family at once with `policyIn` of a kind without any row, in both orders, 100 rounds: no deadlock, and the mode is seen or waits**; eight saves at once of kinds whose `current` and `facts` read the platform: all end (without `platformApiIn` they hang)
- `only-writer.test.ts` passes; as `erp_client` each write on the four tables is refused by the database
- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments`, the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- Procedures and permissions (TAB3S10a); the start (TAB3S04); checking open tests again (TAB3S05). No review follows: TAB3S07 reviews it.
