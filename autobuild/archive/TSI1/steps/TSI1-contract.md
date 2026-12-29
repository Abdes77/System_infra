# TSI1: the contracts between the steps

The only place where names, columns and signatures are fixed. A step builds its part exactly so; a deviation that cannot be avoided is written
into its report under `Contract changed:`. `P<n>` points at `autobuild/steps/TSI1-decisions.md` (you need not read it).

## A. Platform tables: `packages/db/migrations/platform/4400_automations.sql` (S03)

Zero id: `00000000-0000-0000-0000-000000000000`. `key` is checked: `^[a-z]+([.][a-z_]+)+$`, at most 60 characters.

- **`platform.automations`**: `key` text pk; `in_use`, `previous`, `base` int null; `replaced_at`, `calm_until` timestamptz null; `burst_least` int null;
  `burst_all` boolean default false; `burst_put_in_use`, `burst_returned` int null; `burst_last_at` timestamptz null; `obstacle` text null (≤ 500);
  `improver_rest_until` timestamptz null; `base_seen` text null (64 hex: `sha256Hex(canonicalJson({ format, content }))` of the base last seen); `base_seen_since` timestamptz null; `released_at` timestamptz null;
  `released_by` uuid null; `rev` int default 0; `updated_at` timestamptz default now(). `erp_admin` may not delete.
- **`platform.automation_versions`**: pk `(key, number)`, `key` references `automations`; `number` ≥ 1; `parent` int null; `origin` in `code`, `improver`, `staff`; `fork`
  boolean default false; `format` ≥ 1; `content` jsonb (an object, `octet_length(content::text) <= 98304`: a backstop, `jsonb` writes spaces; the exact 64 KB
  are `checkContent`'s); `sha256` 64 hex; `state` in `written checking refused ready trial in_use kept returned no_better undecided waits_for_staff`; `set_aside`
  boolean default false; `attempt` int default 0; `limits_rev` int null; `last_in_use_at` timestamptz null (P19); `created_by` uuid null; `created_at`. Unique `(key, format, sha256)`.
  Partial index `(key) where set_aside or state in ('returned', 'refused')`. `erp_admin`: select, insert, and update of **only** `state`, `set_aside`, `attempt`, `limits_rev`, `last_in_use_at` (column grants); no delete.
- **`platform.automation_events`**: `id` uuid pk; `key` text (`''`: about all automations); `number` int null; `event` text `^[a-z][a-z_]{0,39}$`; `code` text null
  (≤ 64); `detail` jsonb default `{}` (≤ 4096 bytes); `staff_id` uuid null; `at` default now(). Index `(key, at desc, id desc)` and `(at desc, id desc)`. `erp_admin`: select and
  insert only. **Never a tenant id in it** (P5).
- **`platform.automation_switches`**: pk `(scope, key, tenant_id)`; `scope` in `all` (key `''`, tenant zero), `automation` (key set, tenant zero), `tenant` (tenant set; key
  `''` = every automation of this tenant), held by a check; `freeze`, `base` boolean default false; `rev` int default 0 (P4); `set_by` uuid null; `at`; `auto_base_for`
  int null, `auto_base_until` timestamptz null (the tick of TSI3 writes them; staff's calls never touch them). Index on `tenant_id`.

## B. `packages/db/migrations/platform/4401_automation_api.sql` (S03)

**`platform.automation_totals`**: pk `(key, number, trial_id, stage, tenant_id, day)`; `trial_id` uuid (zero: outside a trial); `stage` 0 to 4; `day` date;
`seq` bigint; `units`, `counted`, `runs`, `failures`, `touches`, `mosts` int ≥ 0; `quiet` jsonb; `due_at` timestamptz null; `pairs` int default 0; `figures` jsonb;
`updated_at`. Indexes: `(tenant_id)`, `(day)`, `(due_at) where due_at is not null and counted > 0`.

Three definer functions, granted to `erp_client` and `erp_admin`; `erp_client` has no privilege on any of the tables:

- `platform_api.automation_state(p_key text, p_tenant uuid) returns jsonb`, `stable`, one statement by primary keys. Null when the key has no row or no version in
  use. Else `{ rev, inUse, previous, freeze, base, returnedBases, now }`; `inUse` and `previous` (or null) are `{ number, origin, sha256, format, state, limitsRev }`
  (`limitsRev` 0 for null), **without the content**; `freeze` and `base` are true when any of the four switch rows says so (all; automation; tenant with key `''`; tenant with
  this key), `base` also when the tenant's row for this key has `auto_base_for = in_use` and `auto_base_until > now()`; `returnedBases` the sha256 of **every** version of the key that is `returned`,
  `refused` or `set_aside`, whatever its origin (P6: a base may be a row that staff or the improver wrote first; the kernel compares hashes only); `now` the database's clock, ISO UTC with milliseconds and `Z`.
- `platform_api.automation_content(p_key text, p_number int) returns table (format int, content jsonb, sha256 text)`: one row or none.
- `platform_api.automation_totals_put(p_tenant uuid, p_key text, p_number int, p_trial uuid, p_stage int, p_day date, p_seq bigint, p_totals jsonb) returns boolean`: sets the whole row
  (never adds). False and nothing written: tenant unknown or not `active` (its row is locked `for key share` against deletion), version unknown, day later than tomorrow or older
  than 181 days, or `p_seq` lower than the stored one (an equal one writes). `p_totals` is refused with `INVALID_TOTALS`
  unless **all** of this holds: an object with exactly the members of `AutomationTotals`; at most 4,096 bytes as text; every count a whole number from 0; `counted`, `failures`, `touches`, `mosts` at most `units`; `pairs` 0 to 5; `quiet` at most 2 and `figures` at most 4 members, their names `^[a-z][a-z_]{0,39}$`; each reason at most `units`; a figure exactly `counted` and
  `all`, each exactly `n`, `sum`, `squares`, `nonZero`, finite, `n` at most `units`, `nonZero` at most `n`, `squares` from 0; `dueAt` null or a time. So no text of a tenant can reach the platform this way.

`packages/db/src/contract.ts`, `PlatformApi` (wrappers in `platform-api.ts`, types exported from the package):

```ts
automation_state(key: string, tenantId: string): Promise<AutomationStateRow | null>;
automation_content(key: string, number: number): Promise<{ format: number; content: JsonObject; sha256: string } | null>;
automation_totals_put(tenantId: string, key: string, number: number, trialId: string, stage: number, day: string, seq: number, totals: AutomationTotals): Promise<boolean>;

export interface AutomationVersionHead { number: number; origin: 'code' | 'improver' | 'staff'; sha256: string; format: number; state: string; limitsRev: number }
export interface AutomationStateRow { rev: number; inUse: AutomationVersionHead; previous: AutomationVersionHead | null; freeze: boolean; base: boolean; returnedBases: string[]; now: string }
/** `n` units that have a value, their sum, sum of squares, and how many are not zero. */
export interface AutomationFigureTotal { n: number; sum: number; squares: number; nonZero: number }
export interface AutomationTotals {
  units: number; counted: number; runs: number;
  /** Different units, not runs: with at least one failure, one touch, one act over a `most` limit. */
  failures: number; touches: number; mosts: number;
  /** Units per reason of a quiet ending. */
  quiet: Record<string, number>;
  /** When the next figure of a unit of this row is finished; null: none is open. */
  dueAt: string | null;
  pairs: number;
  figures: Record<string, { counted: AutomationFigureTotal; all: AutomationFigureTotal }>;
}
```

## C. `packages/db/migrations/tenant/4402_automation_units.sql` (S04)

**`tenant.automation_units`**: pk `(tenant_id, key, unit, number, trial_id)`; `unit` text 1 to 120; `number` ≥ 1; `trial_id` uuid default zero; `arm` null, `new` or `old`
(with the zero id always null); `stage` smallint default 0 (0 to 4); `share` smallint null (percent); `began_at` timestamptz default now(); `runs`, `failures`, `touches`,
`mosts` int default 0, ≥ 0; `quiet` text[] default `{}` (at most 2); `tokens` bigint default 0; `figures` jsonb default `{}`; `last_run` uuid null (the run that wrote last, P20); `updated_at` timestamptz default now(), **set by every write**. Unique
`(tenant_id, key, trial_id, unit, arm) where arm is not null`. Indexes `(tenant_id, key, began_at)` and `(tenant_id, key, updated_at)`. `select tenant_fn.protect(...)`. Restore kind `keep`.

`figures`: `{ "<figure key>": { "value": number | null, "at": "<iso>", "raw"?: number } }`. A figure that is there is finished; `value` null means finished without a value. A `ratio` is cut off at 10 (design 5.4), `raw` is not.

## D. `packages/server/src/automations/` (S05 writes `contract.ts`, `registry.ts`, `hash.ts`, `definitions.ts`, `index.ts`; S06 the rest)

```ts
// contract.ts (types only)
export type UnitOutcome = ({ ok: true } | { ok: false; code: string } | { quiet: true }) & { tokens?: number };
export interface UnitFigure { value: number | null; at: string; raw?: number }
export interface UnitRow {
  key: string; unit: string; number: number; trialId: string; arm: 'new' | 'old' | null; stage: number;
  beganAt: string; runs: number; failures: number; figures: Readonly<Record<string, UnitFigure>>;
  /** The figures (never a grade) that are finished now and have no entry yet. */
  due: readonly string[];
}
export interface UnitResult { unit: UnitRow; figure: string; value: number | null; raw?: number }
export interface AutomationServer {
  /** What became of past units of this tenant. Records only through the record store. */
  results(db: TenantDb, units: readonly UnitRow[]): Promise<UnitResult[]>;
}                                            // runCase, pastCase, pastAnswer: TSI2 adds them as optional members
export interface PickedVersion {
  /** 0: the base of this process; nothing is recorded for it. */
  number: number; content: Content;
  /** 'knowledge.extract@12', for the run's own record. */
  label: string;
  mayAct(act: Act): Promise<ActAnswer>;
  /** Once per run, inside the automation's own transaction. It never throws for a fault of its own write (a savepoint). */
  noteRun(tx: TenantWriteTx, outcome: UnitOutcome): Promise<void>;
}

// registry.ts
export function registerAutomation(def: AutomationDef, server: AutomationServer): void;   // the same def again: nothing; another def with this key: throws
export function automationByKey(key: string): { def: AutomationDef; server: AutomationServer } | undefined;
export function registeredAutomations(): { def: AutomationDef; server: AutomationServer }[];
export function resetAutomationsForTests(): void;
// hash.ts
export function contentSha256(content: Content): string;                                   // sha256Hex(canonicalJson(content))
// definitions.ts: data only, imports no code that runs. The admin app reads it.
export const AUTOMATION_DEFINITIONS: readonly AutomationDef[];                             // empty until S08 adds knowledge.extract

// with-version.ts (S06)
export async function withVersion<T>(input: { tenantId: string; key: string; unit: string; signal: AbortSignal }, run: (v: PickedVersion) => Promise<T>): Promise<T>;
/** Thrown by an automation that wrote nothing because this version failed (`code`): withVersion records the failed unit in a transaction of its own and throws it on.
 *  `code` is one of the constants the automation `key` names in `failureCodes` of its definition (`AutomationDef`, optional: different codes `^[a-z][a-z_]{0,39}$`); anything else becomes 'error'. */
export class VersionFailure extends Error { readonly code: string; constructor(key: string, code: string) }
export const automationHooks: { platform: Pick<PlatformApi, 'automation_state' | 'automation_content' | 'automation_totals_put'> | null; runtime: RuntimeReader | null; now: (() => number) | null };
export function resetAutomationMemoryForTests(): void;
// note.ts (S06)
export function noted<T>(change: Change<T>, v: PickedVersion, outcome: UnitOutcome | ((result: T) => UnitOutcome)): Change<T>;   // the change, whose apply ends with v.noteRun
export function noteQuiet(tx: TenantWriteTx, key: string, unit: string, reason: string): Promise<void>;
// totals.ts (S06)
export async function putTotals(db: TenantDb, key: string, day: string): Promise<void>;    // every (number, trial, stage) of this tenant and UTC day; seq = runs + finished figures + quiet reasons
export async function meanBefore(db: TenantDb, key: string, figure: string, beganAt: string): Promise<number | null>;
```

`@erp/server` (root `index.ts`) exports `AUTOMATION_DEFINITIONS`, `contentSha256`, and the names of `with-version.ts` and `note.ts` stay internal to the package.
`stillInForce` of the design is TSI3's.

## E. `packages/server-admin/src/automations/` (S05: `store.ts`, `register.ts`, `part.ts`; S10: `store.ts` grows, `read.ts`)

```ts
// store.ts: every function takes the SqlRunner of an open transaction of authDb('admin')
export async function lockAutomation(tx, key): Promise<AutomationRow | null>;              // select ... for update
export async function insertVersion(tx, v: { key; parent: number | null; origin; fork?: boolean; format; content; state; createdBy: string | null }): Promise<{ number: number; existed: boolean }>;
/** The one way the pointer moves; null when `rev` is no longer the row's. `byStaff`: the version that is left is set aside when it is the code's. */
export async function movePointer(tx, m: { key: string; rev: number; to: number; byStaff: boolean }): Promise<{ from: number | null; to: number; rev: number } | null>;
export async function insertEvent(tx, e: { key: string; number?: number; event: string; code?: string; detail?: JsonObject; staffId?: string | null }): Promise<void>;
// register.ts
export async function registerBases(defs: readonly AutomationDef[], o: { now: Date; left(): number }): Promise<{ added: number; moved: number }>;
// part.ts
export function automationsPart(deps?: { definitions?: readonly AutomationDef[] } & CursorDbOption): FleetPart;     // name 'automations'
```

`movePointer`: `in_use = to`, `previous = old in_use`, `replaced_at = now()`, `rev = rev + 1`, `burst_put_in_use` becomes `to` when it named the version that is left; the version `to` becomes
`in_use` with `set_aside = false`; the old one becomes `kept` (a `returned` one stays so), with `set_aside = true` when `byStaff` and it is the code's: its origin is `code` **or its number is `automations.base`** (P6). `last_in_use_at` becomes now() on both, so "the last version that was in use" can be read from the rows.

Events of this track: `registered`, `code_ready`, `code_moved`, `upgraded`, `upgrade_failed`, `written`, `put_back` (`detail.reason`), `switched` (`detail: { scope, freeze, base }`). Every event of a
move (`registered`, `code_moved`, `upgraded`, `upgrade_failed`, `put_back`) has `number` = the version that came into use and `detail.from` = the one that was left.

## F. Staff procedures (S10): `automations.*` of `packages/api-contract-admin/src/contract.ts`

Permissions `automations.read` and `automations.manage`: new names of `STAFF_PERMISSIONS`; only the role `owner` holds them (P7).

| Procedure | Permission | Input | Output |
| --- | --- | --- | --- |
| `list` | read | none | `{ all: Switch, items: Summary[] }`, every key of `AUTOMATION_DEFINITIONS` and of the table, by key |
| `tenantSwitches` | read | `{ tenantId }` | `{ tenant: { id, name }, items: (Switch & { key })[] }`: one row for key `''` and one for every key of `list`, also where nothing is stored (then `rev` 0); unknown or closed tenant: `NOT_FOUND` |
| `get` | read | `{ key, number? }` (absent: the one in use, else the newest) | `Summary & { unit, parts: PartDef[], limits, figures, acts, version: Version \| null, tenantsSwitched: number }` (tenants with a switch that is on for this key or for all) |
| `versions` | read | `{ key, cursor?, limit? (1 to 100, default 50) }` | `{ items: VersionHead[], nextCursor }`, newest first |
| `differences` | read | `{ key, number, against? (default: in use) }` | `{ number, against, comparable, changes: { part, before, after }[] }`; `comparable` false when the formats differ |
| `events` | read | `{ key?, number? (only with key), cursor?, limit? }` | `{ items: { id, key, number, from, event, code, reason, scope, staffId, staffName, at }[], nextCursor }`, newest first |
| `write` | manage | `{ key, basedOn: number, content }` | `VersionHead & { existed }` |
| `putBack` (state `kept`, `returned`, or `ready` with `set_aside`) | manage | `{ key, number, rev, reason, confirm? }` | `{ key, inUse, previous, rev }` |
| `switch` | manage | `{ scope, key?, tenantId?, freeze?, base?, rev }` | `Switch` |

`Switch`: `{ freeze, base, rev, setBy, setByName, at }` (no row: false, false, 0, null, null, null). `VersionHead`: `{ number, origin, state, setAside, parent, format, sha256, createdBy, createdByName, createdAt }`. `Version`: head
and `content`. `Summary`: `{ key, inCode, registered, inUse: VersionHead | null, previous: VersionHead | null, isBase, freeze, base, switch: Switch, replacedAt, rev, lastEvent: { event, number, at, staffName } | null }`; `isBase`: the version in use holds the
content of this build's base; `freeze`, `base`: what holds now (all or this automation); `inCode`: this build has the definition.
Names of staff come from `staffNames` (`packages/server-admin/src/auth/names.ts`, the only folder that may read `staff.*`), in the six reads only: they need `automations.read`. The answers of the three `manage` calls carry the ids and null names.
Refusals: `VALIDATION` with `issues` (a content problem has path `content.<part>`), `NOT_FOUND`, `CONFLICT` with `reason` (`stale`, `already_in_use`, `not_used_before`, `needs_confirm`, `other_format`).
