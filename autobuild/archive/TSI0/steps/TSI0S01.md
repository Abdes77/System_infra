# TSI0S01 · Package and contract

## Outcome
The package `@erp/automations` exists in `packages/automations` with its whole public contract: every type, and every function exported under its final name. The function bodies are not written yet: each throws `not built: TSI0S0n`, says so in its file, and is filled by the step named there. Later steps never touch `src/index.ts`. A test keeps `src` pure: no import from outside `src`, no clock, no chance, no process.

This track is "the guards as arithmetic" of part 44 (automations that improve themselves): which version runs, whether an act is allowed, whether a version goes back or moves on. No database, no network, no clock, no random numbers.

## Read
- docs/design/part-44.md lines 488 to 641 (section 7.1, the contract; it wins over everything here)
- packages/ads-signals: `package.json`, `tsconfig.json`, `src/index.ts`, `test/surface.test.ts`, `test/imports.test.ts`, the exports of `test/source-tokens.ts` and `test/source.test.ts` (the model for this package)
- .dependency-cruiser.cjs lines 1 to 90; tools/checks/layout.mjs lines 1 to 50; the end of `allowedMajor` in tools/checks/pins.mjs; the catalog in pnpm-workspace.yaml

## Owns
- packages/automations: `package.json`, `tsconfig.json`, `tsconfig.test.json`, `src/*.ts`, `test/surface.test.ts`, `test/pure.test.ts`
- .dependency-cruiser.cjs: `'packages/automations',` in `folders` and `'packages/automations': [],` in `allowed`
- tools/checks/layout.mjs: `'automations',` in `expected.packages`
- pnpm-workspace.yaml: `"fast-check": 5.0.1` in the catalog; tools/checks/pins.mjs: `'fast-check': '5',` among the companions with a comment (property tests of @erp/automations, TSI0; MIT, development only); pnpm-lock.yaml through `pnpm install`

Nothing else in those shared files. Track TADK adds the same two `fast-check` lines; write them exactly so. None of these files is frozen (`tools/contract-frozen.json`). Make no folder `test/contract`: the frozen-contract guard would freeze it. Leave `vitest.config.ts` alone.

## Interfaces
`package.json` like that of ads-signals: `"sideEffects": false`, `exports` `{ ".": "./src/index.ts" }`, script `typecheck` `tsc --noEmit && tsc --noEmit -p tsconfig.test.json`, no `dependencies`, `devDependencies` `@types/node`, `fast-check`, `typescript`, `vitest`, all `catalog:`. `tsconfig.json` is that of ads-signals (only `src`, no Node types, so `src` cannot name one); `tsconfig.test.json` includes `src` and `test` with `"types": ["node"]`, so the tests and cases are type-checked too. Imports inside the package name the file with `.ts`; only erasable TypeScript, because plain `node` loads the package (the KPI tool of S07).

**`src/contract.ts`**: all types and interfaces of the `ts` block of design 7.1 (lines 493 to 636), letter for letter with their comments, plus these (the formatter decides the line breaks), which the design leaves to this track (spec Q44.101: they "hold only numbers, times and codes that sections 5.4 and 5.5 name"):

```ts
/** One stage of section 5.5. */
export interface StageRule {
  stage: 1 | 2 | 3 | 4;
  /** Share of new case units on the new version. */
  share: number;
  /** Most units on the new version; 'early': `stageMost`; null: no limit. */
  most: number | 'early' | null;
  /** Least time in hours: unit a case, unit a tenant. */
  hours: number; tenantHours: number;
}
/** The totals of one figure in one stage. `nonZero`: only for ratios, how many are not zero. */
export interface FigureStage extends StageTotals {
  stage: 1 | 2 | 3 | 4;
  nonZero?: { new: number; old: number };
}
/** A figure of the trial with its mean from before the trial and its totals, stage by stage. */
export interface FigureFacts extends FigureDef {
  mean: number;
  stages: readonly FigureStage[];
}
/** Tenants as units: a figure with the changes at the end of the present stage. Both lists are empty until the
 * stage's time has passed; then the caller stores them and never hands in later ones (compared three times only).
 * The arm of a tenant is `place < tenantsOnNew(stage, tenants)`, places from 0. A change is `(after - before) / before`.
 * Not handed in: a tenant whose `before` is zero, and tenant number one (placed, not drawn). A tenant that left counts
 * with the worst change (-1 for 'more', +1 for 'less') at the end of the stage in which it left, and has no arm later. */
export interface TenantFigure extends FigureDef {
  new: readonly number[]; old: readonly number[];
}
/** Different counted case units (`Choice.counted`) of the present stage. */
export interface SplitCount { new: number; old: number }
/** What `shouldReturn` looks at: one version. While a trial is in stage 1 to 3 the caller asks twice: for the
 * candidate with its `stage`, and for the version in use with `stage: null`. In stage 4 it asks once, for the
 * version in use with stage 4; without a trial once, with null. */
export interface ReturnFacts {
  /** Stage of the trial in which this version is the new one; null: this version is on no trial ("later"). */
  stage: 1 | 2 | 3 | 4 | null;
  now: string;
  isBase: boolean; // the version in use is the base
  /** Different units of this version that touched a `never` limit: with a stage since the trial began, with
   * null in the last 24 hours. `code`: the limit touched last. */
  touches: { units: number; tenants: number; code: string } | null;
  /** The new version's share of the draw in this stage (tenants as units: the real one); null with `stage: null`. */
  share: number | null;
  failures: SplitCount; most: SplitCount;
  quietEnds: readonly ({ code: string } & SplitCount)[];
  /** Case units; empty when the units are tenants, and with `stage: null`. Empty lists judge nothing here. */
  figures: readonly FigureFacts[];
  /** Tenants as units: every figure of the trial, in every stage; empty when the units are cases. */
  tenantFigures: readonly TenantFigure[];
  /** Different failing units of the version in use in the last 10 minutes, without the tenant with the
   * most unless only one uses the automation; and `burstLeast` as stored. */
  burst: { units: number; least: number | null } | null;
  /** Set when a burst put the version in use there: the time of the last burst. */
  burstPutInUse: { lastBurstAt: string } | null;
  /** Tenants that got the switch `base` by itself for this version within 24 hours, and tenants that
   * used the automation in these 24 hours. */
  switched: { tenants: number; active: number } | null;
}
export interface StageFacts {
  unit: 'case' | 'tenant';
  stage: 1 | 2 | 3 | 4;
  now: string;
  trialSince: string; stageSince: string;
  readAt: string | null; // the tick's own clock mark of when it last read the totals
  frozen: boolean;
  /** The draw of this stage is closed because its most is reached: units on the new version, or, for a grade in
   * stage 1, 60 pairs that are there to be graded (the caller counts them; `stageMost` answers 360 for a grade). */
  full: boolean;
  /** Units of this stage that are not finished; graded units or pairs that still wait. */
  unitsOpen: number; gradesWaiting: number;
  paidOut: boolean; // the month's amount for AI is used up: no grades come
  limitsComplete: boolean;
  compares: boolean; // false: put in use by staff without a trial
  mode: 'apply' | 'show'; // the AI applies it, or staff see it first
  /** What the test of part 43 names the winner; 'none': no difference; null: not yet. */
  verdict: 'new' | 'old' | 'none' | null;
  figures: readonly FigureFacts[];
  tenantFigures: readonly TenantFigure[];
}
```

**Files and exports.** `src/index.ts` names each export in clauses (no star export, the form of ads-signals) and is final. The files hold the function with its final signature from design 7.1:

| File | Exports | Filled by |
| --- | --- | --- |
| `define.ts` | `defineAutomation` | S03 |
| `content.ts` | `checkContent`, `differences` | S03 |
| `limits.ts` | `mayAct` | S03 |
| `choose.ts` | `drawOpen`, `choose` | S04 |
| `harm.ts` | `harm` | S05 |
| `tenants.ts` | `harmOfTenants`, `tenantsOnNew` | S05 |
| `split.ts` | `splitByChance`, `splitLeast` | S05 |
| `return.ts` | `shouldReturn`, `burstLeast` | S06 |
| `stages.ts` | `nextStep`, `stageMost`, `STAGES` | S06 |
| `order.ts` | `tenantOrder` | S06 |

A body is `return notBuilt('TSI0S03');` with `src/not-built.ts` (`(step: string): never`, throws `Error('not built: ' + step)`); S06 deletes that file. This is asked for here and is not a stub in the sense of rule 5. `STAGES` is written now, deeply frozen (stage, share, most, hours, tenantHours): `1, 0.05, 'early', 24, 168`; `2, 0.15, 500, 72, 72`; `3, 0.5, null, 168, 168`; `4, 0.9, null, 336, 336`.

**`test/surface.test.ts`**: the exported values are exactly the 17 of the table, the exported types exactly those of `contract.ts` (26: 19 of the design, 7 of this brief; write the list out); one `"."` entry, no `dependencies`.

**`test/pure.test.ts`** (first line `// @vitest-environment node`, as in every test of this package): reads every file of `src` with `tokens` of `../../ads-signals/test/source-tokens.ts` (import it, copy nothing) and refuses: an import that is no relative path inside `src`, dynamic `import()`, `require`; `Date.now`, `Date(` and `new Date(` in any form (`Date.parse` is allowed: it reads a time that was handed in); `Math.random`, `performance`, `crypto`, `process`, `globalThis`, `fetch`, `Intl`, `localeCompare`, `eval`, `Function`, timers. One small source text per rule proves that it bites. Together with the empty list in `.dependency-cruiser.cjs` this is what keeps the package pure.

## Done when
- `pnpm install --frozen-lockfile` passes after your `pnpm install`
- `node autobuild/steps/tsi0-checks.mjs tests surface pure` passes (it runs vitest once on `packages/automations/test/<name>.test.ts`)
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0 (a type error put into a test for a moment makes typecheck fail)
- `node -e "import('/home/user/System_infra/packages/automations/src/index.ts').then(m=>console.log(Object.keys(m).length))"` prints 17
- `git diff` of the shared files shows only the lines named under Owns

The full `pnpm verify` is not run in this step (the spec: one at the end of the track, TSI0S08).

## Out of scope
- Any function body (S03 to S06), any case (S02), documents (S09), an import of the package by another one (TSI1).
