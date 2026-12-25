# TADRS02a · [free] Pure pieces: `live.json`, and the capacity limit

## Outcome

Small pure pieces that later steps only call: reading and judging a platform's `live.json`, which change waits while a fact about money is open, and how many accounts a platform may hold.

## Read

- `autobuild/steps/TADR-common.md`; `C req Q41.1502 Q41.2202 Q41.2209`
- `PS/facts-cases.ts`, `PS/cases-facts/{live-file,claim}.json`; `CT/cases.ts`, `CT/cases/limit.json`
- `packages/server/src/advertising/transport/platforms.ts` (`BuiltAdsPlatform`); one existing zod schema for a stored setting, for the style (`grep -rln "z.strictObject" packages/server/src | head -3`)

## Owns

- `P/live-file.ts`, `PS/live-file.test.ts`, `P/facts-rule.ts`, `PS/facts-rule.test.ts`
- `CAP/defaults.ts`, `CAP/limit.ts`, `CT/limit.test.ts`

## Interfaces

**What a change does to spending is not worked out here**: the core says it. These files take its word as an argument.

```ts
// P/facts-rule.ts (pure): the rule of Q41.2208, 1; TADRS09 only calls it.
/** The core's word; null when nobody gave it. Four words written out: `@erp/ads` cannot be imported yet, and TADS's `SpendEffect` fits by shape. */
export type SpendWord = 'lowers' | 'raises' | 'neither' | null;
export function heldByFacts(action: { kind: string; status?: string }, effect: SpendWord): boolean;

// P/live-file.ts (pure)
export type PointState = 'open' | 'confirmed' | 'differs';
export interface LiveFile { apiVersion: string; checkedOn: string | null; everPassed: boolean; points: Readonly<Record<string, PointState>>; money: readonly string[] }
/** Throws an Error whose text names the member, never its value. */
export function readLive(value: unknown): LiveFile;
/** Local always; elsewhere only after a live check that passed once. */
export function mayRegister(live: LiveFile, at: { local: boolean }): boolean;
/** Every money point is confirmed, for the version the wire speaks now. */
export function factsHold(live: LiveFile, wireVersion: string): boolean;
/** 'never' | 'passed' | 'live_check_old' | 'differs', and the points that are not confirmed (Q41.1512). */
export function liveCheckOf(live: LiveFile, wireVersion: string): { liveCheck: LiveCheck; openPoints: string[] };

// CAP/defaults.ts: one row for each platform; the last step of each binding replaces its row by what KAD30 measured
export interface CapacityNumbers { accounts: number; forms: number | null; dailyRequests: number | null; perAccountDaily: number | null }
export const CAPACITY_DEFAULTS: Readonly<Record<BuiltAdsPlatform, Readonly<CapacityNumbers>>>;
// CAP/limit.ts (pure)
export interface CapacitySetting extends CapacityNumbers { on: boolean; passes: readonly string[] }
/** What staff may store under the key `capacity`: per platform, each member optional. TADRS11a gives it to TADM's settingSchemas. */
export const capacitySchema: z.ZodType;
/** `broken`: '<platform>' or '<platform>.<member>', to be logged by the caller. */
export function capacityOf(platform: BuiltAdsPlatform, stored: unknown): { setting: CapacitySetting; broken: string[] };
export function accountLimit(setting: CapacityNumbers): number;
```

**Settled**

- `mayRegister` takes `local` as a value, not the environment: `auth/instance.ts`, which holds `LOCAL_ENVS`, loads the whole sign-in; the caller (TADRS05b) looks there. `readLive` does not take the wire's version (the spec's second argument): the version is asked only by `factsHold` and `liveCheckOf`.
- `heldByFacts`: true for `set_status` `active` and for a kind or status nobody knows, whatever `effect` says; true for `set_budget` and `set_end_day` unless `effect` is exactly `lowers`; a word that is none of the four counts as null; false, whatever `effect` says, for creates, `set_bid`, keywords, lead forms, pauses, removals.
- **`set_account_cap` is named nowhere here**: its rule is not confirmed and is TADRS02g's. Until then it falls under "a kind nobody knows" and is held. The test lists the kind as left to TADRS02g and asserts nothing about it.
- `liveCheckOf`: `checkedOn` null is `never`; a point `differs` wins over an old version; another `apiVersion` is `live_check_old`.
- The reasons beside each default: whose estimate it is and that a fifth for `safety` is taken off, as the table of Q41.2209 says.

## Done when

- `PS/live-file.test.ts`: every case of `live-file.json`; no error text holds a value of the file; `LiveFile` is frozen
- `CT/limit.test.ts`: every case of `limit.json`; 1,000 generated values (fast-check, seeded): never a throw, always a whole number from 0
- `PS/facts-rule.test.ts`: every row of `claim.json` that is a change; every kind of `ChangeAction` (by type, from `packages/ads/src/index.ts`) has a row, `set_account_cap` alone is named as left to TADRS02g; planted, found by the cases: null read as `lowers`, `neither` read as `lowers`, a pause held
- the frozen cases are untouched
- `C quick PS/ CT/`, `C types`, `C free`, `C scope TADRS02a` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`

## Out of scope

- Reading a file from disk, registering, the setting's table, the lock and the places (TADRS05b, 10, 11a).
