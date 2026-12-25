# TAB1S01 · The pure package `@erp/experiments`

## Outcome

`packages/experiments` holds what a test with real visitors is, says what is wrong with a test, and draws a
unit's version. It knows no database, has no dependency and no Node built-in, because it also runs in a
browser and at a hosting provider's edge. Every later step uses these names, and **the draw may never
change again**: another result would give running units another version, so its examples are fixed below.

## Read

- autobuild/steps/TAB1-common.md
- packages/ads-signals: `package.json`, `tsconfig.json`, `src/index.ts`, `test/imports.test.ts`,
  `test/source-tokens.ts`, `test/split.test.ts` with `test/split.node.test.ts` and `test/split-run.ts` (the
  shape of a pure package, and how one test body runs in happy-dom and in node)
- .dependency-cruiser.cjs lines 1 to 260; tools/checks/layout.mjs lines 1 to 55

## Owns

- packages/experiments/** (new): `src/{index,types,check,draw,state}.ts`, `test/**`
- one line each in `.dependency-cruiser.cjs` (`folders`; `allowed`: `'packages/experiments': []`; `T('experiments')`
  in the lists of `packages/server` and `packages/server-admin`) and `tools/checks/layout.mjs`
- `"@erp/experiments": "workspace:*"` in packages/server/package.json and packages/server-admin/package.json;
  pnpm-lock.yaml by `pnpm install`

## Interfaces (exactly these names; design part 43, 7.1)

```ts
export type Json = null | boolean | number | string | readonly Json[] | { readonly [k: string]: Json };
export type Scope = 'platform' | 'tenant';
export type VersionKey = 'a' | 'b' | 'c' | 'd';
export interface TestVersion {
  key: VersionKey;
  ref: string;               // the kind's own id of this version, at most 200 characters
  content: Json;             // at most 16 KB; never a secret or a person's data
  droppedAt: string | null; dropCode: string | null;
}
export interface Stage { no: number; from: string; shares: Readonly<Partial<Record<VersionKey, number>>> } // no: 1, 2, 3 …; from: ISO, UTC
export interface Goal {
  key: string;               // 'revenue_60d'
  measure: 'share' | 'amount' | 'rate';   // share: 0 or 1 per unit. amount: minor units. rate: tries and hits, delivery 'outside' only
  better: 'more' | 'less';
  role: 'winner' | 'guard' | 'shown';     // exactly one 'winner'; 'guard' can only stop; 'shown' is only shown
  afterHours: number;        // hours after a unit was drawn at which its result is read
  baseline: number; capMinor: number | null;
  uncutCapMinor: number | null; uncutBaseline: number | null;   // measure 'amount' only
  currency: string | null; tolerance: number;                   // 0.1
}
export type TestState = 'draft' | 'running' | 'waits' | 'watching' | 'ended';
export type Outcome = 'applied' | 'returned' | 'no_better' | 'no_difference' | 'undecided' | 'broken' | 'declined' | 'stopped';
export interface TestInput {
  kind: string; subject: string; name: string; key?: string;    // key: creating twice with one key gives the first test
  versions: readonly { ref: string; content: Json }[];          // 2 to 4; the first is the one in use
  shares: Readonly<Partial<Record<VersionKey, number>>>;
  goals: readonly Goal[]; minDays: number; maxDays: number;
}
export interface OpenTest {
  id: string; scope: Scope; kind: string; subject: string; state: 'running' | 'waits' | 'watching';
  delivery: 'drawn' | 'outside'; watchedBy: 'engine' | 'kind';
  versions: readonly TestVersion[]; stages: readonly Stage[];
  winner: VersionKey | null; intakeUntil: string; watchedUntil: string | null;
  limitsRev: number | null; returnWanted: string | null; rev: number; waived: readonly string[];
}
export interface Draw { version: VersionKey; stage: number; share: number }
export interface DueUnit { unit: string; seenAt: string; userId: string | null; version: VersionKey }
export type TestEvent = 'start' | 'decide' | 'apply' | 'decline' | 'finish' | 'return' | 'stop';
export function checkTest(input: unknown): { path: string; code: string }[];
export function drawArm(test: Pick<OpenTest, 'id' | 'stages'>, unit: string, stage?: number): Draw;
export function nextState(from: TestState, event: TestEvent): TestState | null;
```

**`nextState`**: `start` draft→running; `decide` running→waits (a winner is found, staff decide); `apply`
running or waits→watching; `decline` waits→ended; `finish` watching→ended; `return` watching→ended (the
previous version is back); `stop` running, waits or watching→ended. Everything else null (a draft cannot be stopped).

**`checkTest`** answers all problems at once, never throws (any input: null, a list, cycles, getters that
throw), each with a path such as `shares.b`, `goals[1].capMinor` and a lower-case code. Beside `TestInput` it
reads three optional fields of the same object: `delivery` (default `drawn`), `watchedBy` (default `engine`),
`state` (default `running`, the strictest). The rules:

- `kind`, `subject`, `name` texts of 1 to 80, 200, 200 characters; `key` at most 120;
- 2 to 4 versions, `ref` 1 to 200 characters and all different, `content` JSON of at most 16,384 bytes of UTF-8 text;
- a share for every version and for no other, whole parts of 10,000, together 10,000, `a` at least 1,000. While `watchedBy` is `engine` and
  `state` is `running` no challenger has a larger share than `a`. In `watching`, and for `watchedBy: 'kind'`, only `a` ≥ 1,000 holds. A share of 0 is
  allowed for a challenger (a dropped version);
- 1 to 4 goals with different keys, exactly one `winner`; `rate` only with delivery `outside` and exactly two versions; `amount` with a currency
  (three capital letters), `capMinor`, `uncutCapMinor` (at least `capMinor`) and `uncutBaseline`; numbers finite, `afterHours` ≥ 0, `tolerance` 0 to 1;
- `minDays` whole, 1 to 90; `maxDays` whole, from `minDays` to 365.

**`drawArm`**: FNV-1a (32 bit) over the UTF-8 bytes of `<test id>:<stage>:<unit>`, then the finaliser of MurmurHash3 (`h^=h>>>16; h*=0x85ebca6b;
h^=h>>>13; h*=0xc2b2ae35; h^=h>>>16`, all modulo 2^32), modulo 10,000. The versions take their parts in the order `a` to `d`; `share` is the share of
the drawn version in that stage. Without `stage` the newest one. A stage number the test does not have throws a `RangeError`.
These points were computed by two separate programs. A = `0190f200-0000-7000-8000-00000000ab01`, B = the same with `ab02`, P = `user:0190f200-0000-7000-8000-000000000001`:

| test:stage:unit | point | | test:stage:unit | point |
| --- | --- | --- | --- | --- |
| `A:1:P` | 9801 | | `A:1:1` | 4819 |
| `A:2:P` | 118 | | `A:1:2` | 3789 |
| `A:3:P` | 9950 | | `A:1:` (empty unit) | 773 |
| `B:1:P` | 3383 | | `A:1:visitor:Zoë-東京-🙂` | 8326 |

The tests pin them through `drawArm` alone (choose shares whose borders lie at the point and one beside it) and through the internal function.

## Done when

- `pnpm test packages/experiments` passes, in happy-dom and in node, with: the eight points; borders of the shares; every rule of `checkTest`
  with a case that breaks only it and one that just holds; 1,000 generated broken inputs without a throw; every pair of `nextState`
- the split check at full size is `packages/experiments/test/split.slow.test.ts` (node; `*.slow.test.ts` files run only with `ERP_SLOW_TESTS=1`, so `pnpm verify`
  does not get 40 million more hashes): 2,000 tests with 20,000 units each (half random ids, half numbered units), at most 10 fail a chi-square at 0.001 (about 2 by
  chance; the critical values are 10.828, 13.816 and 16.266 for 1, 2 and 3 degrees of freedom), and two stages of one test are independent. The gate runs it.
  The ordinary tests hold a sample of it that takes under 2 s
- `test/imports.test.ts` proves that `src` imports only relative paths inside `src`; no Node built-in, no `Buffer`, no `process`
- `pnpm check:imports` and `node tools/checks/layout.mjs` exit 0; the diff of the three shared files is added lines only
- the three phases and one full `pnpm verify` exit 0; the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:`

## For the reviewer

Compute the eight points with a program of your own that shares no code with the package. Try to find an input that `checkTest` lets through although
a rule forbids it (`-0`, `1e4` as text, a share for a version that is not there, a key twice), and one that makes it throw.

## Out of scope

- Naming a winner, limits, the guard (track TAB7); any table, server code or document.
