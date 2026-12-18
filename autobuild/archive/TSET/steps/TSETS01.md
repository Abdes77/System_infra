# TSETS01 · Package `@erp/settings-registry`, part 1: field builders, declarations, hash

## Outcome

A pure, browser-safe package `packages/settings-registry` (`@erp/settings-registry`) in which a module declares
each of its settings once: a typed value plus a form description drawn from the same builder call (design part
37 M1, M6; `autobuild/SPEC.md` Q37.120). No database, no network, no Node built-in, no `@erp/server` import.
TSETS02 adds validate, resolve and docs to the same package; TSETS04–TSETS07 build on both.

It is ported from the owner's repository (builder rule 15), adapted, not written anew: `git clone --depth 1
--branch claude/autobuild https://github.com/Abdes77/customer-support <scratch>/cs` (commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1`; the planning agent's clone worked). Port from
`packages/settings/src/`: `fields.ts`, `define.ts`, `hash.ts` (only `fingerprint`, see reuse), the
size-then-schema check of `validate.ts` (see below) and the tests `fields.test.ts`, `hash.test.ts`,
`entry.test.ts`, against a small fixture module of your own (`test/fixtures.ts`, which TSETS02 reuses). Keep
every case that still applies; list dropped cases in your report. Not ported, ever: `registry/*` (the source's
catalogue), `presets.ts`, `access.ts`, `target.ts`, `templates.ts`, `server/demo.ts`.

Adaptations (CLAUDE.md):
- Labels are catalog keys, never text: `labelKey`, optional `helpKey` on a setting; `labelKey` on every choice
  option and object property; `nullLabelKey` on a nullable field. A catalog key is `<namespace>:<dotted.path>`.
- Builders: `f.text`, `f.number` (option `integer`), `f.boolean`, `f.choice` (option `multiple`: the source's
  select and multi-select), `f.list`, `f.object` (strict), `f.nullable`, and new: `f.money` (value `{ amount,
  currency }`, `amount` a safe integer in minor units, `currency` checked with `isCurrency` of `@erp/money`; the
  shape of `moneySchema` in `packages/api-contract/src/schemas/records.ts`; options `currencies`, `min`, `max`),
  `f.duration` (whole seconds, `min`, `max`), `f.time` (24-hour `HH:MM`, a time of day without a zone). Text
  formats keep `plain`, `email`, `url`, `color`, `slug`, `domain`; drop the rest and `US_STATE_CODES`,
  `renderTemplate`, `templateVariablesIn`, `weeklyHours`, `dailyWindow`.
- Every field carries `schema` (zod 4) and a JSON-only description a form can be drawn from. `.ts` imports, biome.
- The one value check is `validateSetting` in `src/validate.ts` (size, then schema), used by `define.ts`.
- `entry.test.ts` must not use the TypeScript compiler API (TypeScript 7 native has no `ts.preProcessFile`):
  read the import graph with a small regex over the `from '<specifier>'` of each file reached from `src/index.ts`.

## Contract (exports of `src/index.ts` after this step)

```ts
export const MODULE_PATTERN: RegExp; /* /^[a-z][a-z0-9_]{0,39}$/ */ export const KEY_PATTERN: RegExp; /* /^(?=.{1,64}$)[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/ */
export const LABEL_KEY_PATTERN: RegExp; /* /^[a-z][A-Za-z0-9_]*:[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*$/ */ export const MAX_VALUE_BYTES = 16384; // UTF-8 bytes of canonicalJson(value)
export const SETTING_LAYERS: readonly ['default', 'preset', 'tenant']; export type SettingLayer = (typeof SETTING_LAYERS)[number]; export type StoredLayer = 'preset' | 'tenant';
export const f: { text; number; boolean; choice; list; object; money; duration; time; nullable }; export type AnyField; export type FieldKind; export type FieldValue<F>;
export interface FieldDescription { kind: FieldKind /* + limits, unit, options, item, properties, inner */ } export function describeField(field: AnyField): string; // one line, for docs
export interface SettingSpec<F extends AnyField> {
  module: string; key: string; field: F; default: FieldValue<F>;
  scopes?: readonly StoredLayer[];  // default ['preset', 'tenant']
  tenantEditable?: boolean;         // default false; true needs 'tenant' in scopes
  labelKey: string; helpKey?: string; sensitive?: boolean;  // sensitive: audit and logs say "changed", never the value
}
export interface SettingDeclaration<T = unknown> {
  module: string; key: string; field: AnyField; schema: z.ZodType<T>; default: T; // deep-frozen
  scopes: readonly StoredLayer[]; tenantEditable: boolean; labelKey: string; helpKey: string | null; sensitive: boolean;
}
export class SettingDeclarationError extends Error {}
export function defineSetting<F extends AnyField>(spec: SettingSpec<F>): SettingDeclaration<FieldValue<F>>;
  // throws: bad module, key or label key; default failing the schema or MAX_VALUE_BYTES;
  // tenantEditable without 'tenant'; empty or unknown scopes
export interface ModuleSettings { module: string; settings: readonly SettingDeclaration[]; find(key: string): SettingDeclaration | undefined }
export function defineModule(module: string, settings: readonly SettingDeclaration[]): ModuleSettings; // same module, no duplicate key
export interface SettingsRegistry { modules(): readonly ModuleSettings[]; module(name: string): ModuleSettings | undefined; find(module: string, key: string): SettingDeclaration | undefined }
export function createRegistry(modules: readonly ModuleSettings[]): SettingsRegistry; // no duplicate module; sorted by name
export interface SettingProblem { path: (string | number)[]; code: string } // zod issue code, or 'too_large'
export type SettingCheck<T> = { ok: true; value: T } | { ok: false; problems: SettingProblem[] };
export function validateSetting<T>(declaration: SettingDeclaration<T>, value: unknown): SettingCheck<T>;
  // MAX_VALUE_BYTES of canonicalJson first (a value over it never reaches the schema), then the schema; the tidied value
export function hashValue(value: unknown): string; /* first 16 hex digits of SHA-256 of canonicalJson */ export function sameValue(a: unknown, b: unknown): boolean;
```
`find` returns nothing for `__proto__`, `constructor` or other object internals.

## Reuse before port (owner, 15 December 2026; rule 15) and rule 14

Use what `main` has, and write these lines at the end of `docs/DECISIONS.md`, one each:
1. `TSETS01: reuse existing canonicalJson of @erp/workflow (new subpath export @erp/workflow/canonical, packages/workflow/src/canonical.ts) instead of port of the source's canonicalJson and jsonEqual`
2. `TSETS01: reuse existing @noble/hashes sha256 (installed, MIT) instead of port of the source's hand-written sha256Hex` (add `"@noble/hashes": 2.4.0`, the installed version, to the catalog of `pnpm-workspace.yaml` and the package's dependencies)
3. `TSETS01: reuse existing isCurrency of @erp/money and the records money shape { amount, currency } instead of port (the source has no money field)`
4. `TSETS01: reuse existing plans (the tenant runtime's planKey, preset "plan:<key>" built by the server) instead of port of the source's segment presets (presets.ts, server/presets.ts)`
5. `TSETS01: reuse existing grant customize and the request path's feature and grant checks instead of port of the source's access.ts`
6. `TSETS01: reuse existing commitChange audit and outbox instead of port of the source's settings history (server/store.ts listSettingHistory); a reset keeps a tombstone row so versions keep counting`
7. `TSETS01: reuse existing contract errors and @erp/db ValidationError instead of port of the source's server/errors.ts`
8. `TSETS01: reuse existing contract inputs (zod in @erp/api-contract) instead of port of the source's target.ts scopes`
9. `TSETS01: reuse existing staff permissions plans.write and tenants.read and the staff audit instead of port of the source's agency-admin checks`
10. `TSETS01: reuse existing platform.tenant_overrides row (new column setting_preset, read by platform_api.module_setting_preset_name, which returns only that column) instead of port of a per-business preset assignment`
11. `TSETS01: the source's catalogue (registry/*), templates.ts and server/demo.ts are not ported: each module declares its own settings (design part 37 M6)`
12. `TSETS01: names resolveSetting and resolveModule (design part 37 section 10) instead of the spec's resolve(declaration, layers)`
13. `TSETS01: spec correction: staff.settingPresets.assign and platform_api.module_setting_preset_name added, so staff can give one tenant a named preset (the spec's default decision)`
14. `TSETS01: spec correction: the K1 target is what tools/kpi/k1.mjs counts (tenant.module_settings and the three settings.module.* procedures); the platform table and the two platform_api functions are proven by client-functions.test.ts and TSET attack 2`
15. `TSETS01: plan.models is ["haiku","sonnet","opus"], not the four tiers of autobuild/CHAIN.md step 3: Fable builds nothing and reviews run on Opus (owner, 9 and 15-17 December 2026), and ab.mjs would climb retries and reviews to the top tier listed`
16. `TSETS01: the acceptance step leaves pnpm test:e2e out of its accept:run: the closing step 6c of autobuild/CHAIN.md runs it after merging main, and an empty git diff --stat origin/main...HEAD -- e2e proves the suite untouched`

Rule 14 (owner, 8 December 2026): for anything the source lacks, an installed package first (`zod`,
`@noble/hashes`), then npm; allowed licences only; nothing from n8n or `docs/SPEC.md` §4; report what you searched.

## Wiring the package in

- `package.json` (`@erp/settings-registry`, `"type": "module"`, `"sideEffects": false`, `exports` `"."` only,
  `typecheck` script; `zod`, `@noble/hashes` as `catalog:`, `@erp/money`, `@erp/workflow` as `workspace:*`);
  `tsconfig.json` like `packages/money`; tests in `test/`.
- `packages/workflow/package.json`: an additive subpath export `"./canonical": "./src/canonical.ts"`; the
  registry imports only `@erp/workflow/canonical`.
- `tools/checks/layout.mjs`: add `settings-registry`. `.dependency-cruiser.cjs`: add the folder; it may import
  `money` and only the `canonical` subpath of `workflow`; `server`, `server-admin`, `apps/client`, `apps/admin`
  may import it (browser-safe). The matching line in the table of `docs/ARCHITECTURE.md` section 2 and a bullet
  like the `packages/money` one (added lines only).
- Insert each entry of a shared list (`layout.mjs`, `.dependency-cruiser.cjs`, `vitest.config.ts`
  `nodePackages`, ARCHITECTURE section 2, the `pnpm-workspace.yaml` catalog) in sorted position. `pnpm install`.
  If the ported tests need the `node` vitest project (`node:crypto`), add `'settings-registry'` to `nodePackages`.
- `THIRD_PARTY.md`: a row per ported file and test (source `https://github.com/Abdes77/customer-support branch
  claude/autobuild, packages/settings/src/<file>`, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`, `owner's own code`, changes).

## Read

- `docs/design/part-37.md` M1, M6, section 10; `autobuild/SPEC.md` Q37.120
- The source's `fields.ts`, `define.ts`, `hash.ts` and their tests (in your clone)
- `packages/money/package.json`, `tsconfig.json`, `src/index.ts`; `packages/workflow/src/canonical.ts` 1–10
- `.dependency-cruiser.cjs` lines 1–100, `tools/checks/layout.mjs`, `docs/ARCHITECTURE.md` lines 32–104
- `THIRD_PARTY.md` lines 1–16 and the rows naming `customer-support`

## Owns

- `packages/settings-registry/**` (new); `packages/workflow/package.json` (one export); `tools/checks/layout.mjs`,
  `.dependency-cruiser.cjs`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `vitest.config.ts` (additions);
  `docs/ARCHITECTURE.md` section 2 (added lines), `docs/DECISIONS.md` (end), `THIRD_PARTY.md` (rows)

## Do not change

Every frozen file; `packages/server/**`, `packages/server-admin/**`, `packages/db/**`.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/settings-registry` passes: the kept cases of `fields.test.ts`, `hash.test.ts` (SHA-256
  against `node:crypto`), `entry.test.ts` (the import graph of `src/index.ts` reaches only `zod`,
  `@noble/hashes`, `@erp/money`, `@erp/workflow/canonical`, no `node:` module), plus cases for `money`,
  `duration`, `time`, the three patterns, each `defineSetting` refusal, `defineModule` and `createRegistry`
  refusals, `find('__proto__')`, a value over `MAX_VALUE_BYTES` refused before the schema runs
- `pnpm check:imports`, `node tools/checks/layout.mjs`, `pnpm check:licences` pass
- `docs/DECISIONS.md` ends with the sixteen `TSETS01:` lines; `THIRD_PARTY.md` has a row per ported file

## Out of scope

Resolve, `moduleView`, `renderSettingsDocs` (TSETS02); anything of the server.
