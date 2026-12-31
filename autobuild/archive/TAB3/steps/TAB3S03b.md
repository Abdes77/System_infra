# TAB3S03b · Reading modes and limits

## Outcome

Every process can ask for the mode and the hard limits of a kind and whether it is switched off, at most 10 seconds old or now. A kind can say which currencies and subjects its limits are about, and a kind that the guard could not hold is refused when it is defined.

## Read

- autobuild/steps/TAB3-common.md
- packages/experiment-rules/src/{policy,limits,contract}.ts; packages/server/src/experiments/{kinds,open,errors,index}.ts; packages/server/test/experiments/{stand-in-kinds,kinds.test,open.test}.ts
- packages/db/migrations/platform/4321_experiment_policy_functions.sql; the wrappers `experiment_policy` and `experiment_off`
- packages/server/src/freeze-deep.ts; `codeOf` in packages/server/src/experiments/index-row.ts (what a report may say of an error)

## Owns

- packages/server/src/experiments/policy.ts (new) with its index lines, and `kept.ts` (new): the cache of open.ts, which both use; in kinds.ts the optional members, the new refusals, and `LimitSpec`, `Facts` and `FactValue` imported from `@erp/experiment-rules` in place of the copies (index.ts goes on exporting the three types); the package in packages/server/package.json, one entry in the list of `packages/server` in .dependency-cruiser.cjs, pnpm-lock.yaml
- packages/server/test/experiments/policy.test.ts (new), added cases in kinds.test.ts

## Interfaces

```ts
export interface Policy { mode: Mode; limits: StaffLimits; off: boolean; readonly readAt: string }
export function policyOf(kind: string, opts?: { fresh?: boolean }): Promise<Policy>;
/** Switched off for all, the kind or the tenant; at most 10 s old, by kind and tenant. */
export function tenantOff(kind: string, tenantId: string, opts?: { fresh?: boolean }): Promise<{ off: boolean; readonly readAt: string }>;
/** The kind's limits and, unless it watches itself, ENGINE_LIMITS. */
export function limitsOf(kind: TestKind): readonly LimitSpec[];
/** Mode and limits from rows that were read, pure; TAB3S03c asks it inside a transaction. `rows`: the kind's, the families', the followed kind's. */
export function policyFrom(kind: string, rows: readonly ExperimentPolicyRow[], currencies: readonly string[]): { mode: Mode; limits: StaffLimits };
// kinds.ts, optional members of TestKind
subjects?(read: Reader): Promise<readonly string[]>;     // whose version in use a save of the list looks at
currencies?(read: Reader): Promise<readonly string[]>;   // in use now, for `per: 'currency'`
```

- **open.ts has this cache already** (`Slot`, `begin`, `isYoung`, `listOf`: one read shared by callers at once, `readAt` from the begin of the read, an older read never over a newer one, a failed read answers the old value, `fresh` throws, a clock as a seam, a report by code). Take it out into `kept.ts` as it is and use it for the policy too; a second one is a fault. `open.test.ts` passes unchanged, and the seams of both files are reset together. The number of kept kinds and pairs has a bound, as `MAX_TENANTS` there.
- One call of `experiment_policy` per kind and process in 10 seconds, shared by callers at once, with `experiment_off(kind, null)` beside it; `tenantOff` asks `experiment_off(kind, tenantId)`. `readAt` is when the oldest of the reads **began**. A failed read answers the old value with its old `readAt`; with `fresh`, or without an old value, it throws. `limits.rev` is 0 without a row.
- `complete` = `limitsComplete` over `limitsOf(kind)`, the raw values (never `withEngineValues`), the currencies and `confirmed`. So a kind the engine watches is complete only when staff wrote values for the engine's two limits too; one that watches itself needs only its own.
- The mode comes from `modeInForce`: own row, the row of the family; for a kind that `follows` another the own row and family of **that** key (a key that begins `automation:` is of the family `automation`, registered or not), but the completeness of its own list. `follows` in a circle ends at `staff_first`. An unregistered kind is `staff_first` and incomplete.
- **`defineTestKind` also refuses** (in `faultsOf`, each as `{ path, code }` like the refusals there): a key that begins `family:` (`KIND_KEY` allows it, and it would share the row that holds the family's mode); a limit code over 76 characters (a currency adds four, and `outcome_code` holds 80: a longer one would make the return impossible), one with a `:` (that is a currency's) or that begins `engine.` (TAB3S09b keeps those); `per: 'currency'` for the scope `tenant` (nobody knows one tenant's currencies when the list is read for all, so the list could never be complete).

## Done when

- `needs TAB3S03b` passes; `policy.test.ts` has: 50 callers at once make one read; nothing is read for 10 seconds; a failed read keeps the old `readAt`; `fresh` throws; two kinds and two tenants never mix; a row that a lock made (`rev` 0, nothing stored) reads like no row; an engine-watched kind with and without the two values; a currency that comes into use; `follows` in a chain, a circle and to a kind that is not registered
- `kinds.test.ts` has each new refusal in a test process and in a hosted one (left out, reported once)
- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments`, `pnpm check:imports`, `node tools/checks/experiments-imports.mjs`, the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:` (the new members and refusals of `TestKind`, for track TAB5)

## Out of scope

- Writing a mode or list (TAB3S03c); the start (TAB3S04). No review follows: TAB3S07 reviews it.
