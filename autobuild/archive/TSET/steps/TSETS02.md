# TSETS02 · Package `@erp/settings-registry`, part 2: validate, resolve through layers, view, docs

## Outcome

The package resolves a module's settings through the layers platform default → staff preset →
tenant value, validates values, gives the per-setting view a settings form needs, and renders
Markdown documentation of every declared setting (`autobuild/SPEC.md` Q37.120; design part 37
M6, section 10). Pure and browser-safe like part 1 (TSETS01). TSETS04 (server reader),
TSETS05 (`settings.module.get`), TSETS06 (staff validation) and TSETS07 (`pnpm settings:docs`)
call exactly the exports below.

Port from the owner's repository (rule 15; clone as `autobuild/steps/TSETS01.md` says, commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1`): `packages/settings/src/validate.ts`, `resolve.ts`
(with `buildSettingsView`), `docs.ts` and the tests `resolve.test.ts`, `docs.test.ts`, adapted
from the source's scopes (global, segment, business), channels and catalogue to the layers
`preset` and `tenant` and the fixture module of `packages/settings-registry/test/fixtures.ts`
(TSETS01; extend it). Keep every case that still applies (defaults; precedence; order of rows
does not matter; a value replaces the whole value, lists and objects are not merged; explicit
null where allowed; the tidied value; the hash changes exactly when a resolved value changes;
invalid rows fall back and are reported without the value; unknown keys including object
internals skipped; a row at a layer outside `scopes` skipped; the view shows value, source,
inherited value and the tenant's own row, an invalid tenant row as stored but not in force and
still resettable); list dropped cases in your report. `THIRD_PARTY.md` rows for each ported file
and test (format of TSETS01's rows). Rule 14 applies as in TSETS01 (no new dependency is
expected).

## Contract (added to `src/index.ts`)

`validateSetting`, `SettingProblem` and `SettingCheck` exist in `src/validate.ts` since TSETS01:
use them and extend that file if the port needs more (the source's `summarizeProblems`), never a
second check.

```ts
export interface StoredValue {
  key: string; value: unknown; version: number | null; updatedAt: string | null;
  cleared?: boolean;   // a tenant row kept as a tombstone after a reset: counts as absent, keeps its version
}
export interface SettingLayers { preset?: readonly StoredValue[]; tenant?: readonly StoredValue[] }
export interface ResolvedSetting<T = unknown> { key: string; value: T; source: SettingLayer; version: number | null; updatedAt: string | null }
export interface SettingIssue { layer: StoredLayer; key: string; reason: 'unknown_key' | 'scope_not_allowed' | 'invalid_value'; problems: SettingProblem[] } // never the value
export function resolveSetting<T>(declaration: SettingDeclaration<T>, layers: SettingLayers): { setting: ResolvedSetting<T>; issues: SettingIssue[] };
export interface ResolvedModule { module: string; settings: Readonly<Record<string, ResolvedSetting>>; issues: readonly SettingIssue[]; hash: string } // frozen; hash = hashValue({ key: value, ... })
export function resolveModule(mod: ModuleSettings, layers: SettingLayers): ResolvedModule;
export interface SettingViewEntry {
  key: string; value: unknown; source: SettingLayer;
  inherited: { value: unknown; source: 'default' | 'preset' };              // what applies without the tenant's row
  tenant: { value: unknown; version: number | null; valid: boolean } | null; // the tenant's live row, even if invalid; null when none or cleared
  tenantVersion: number | null;  // the version a set must name: the row's, a tombstone's too; null when no row ever existed
  tenantEditable: boolean;
}
export function moduleView(mod: ModuleSettings, layers: SettingLayers): { entries: SettingViewEntry[]; issues: SettingIssue[] };
export function renderSettingsDocs(registry: SettingsRegistry, label: (catalogKey: string) => string | undefined): string;
  // deterministic Markdown: a heading per module (sorted), a table row per setting (sorted by key):
  // key, label (English, through `label`), what it accepts (describeField), default (JSON),
  // layers (scopes), tenant-editable; a line saying no module declares settings when the
  // registry is empty; throws an Error naming the key when `label` returns undefined
```

Precedence per setting: default < preset < tenant. A stored value counts only when its layer is
in the setting's `scopes` and `validateSetting` accepts it; otherwise it is skipped with an issue
and the layer below applies. A `cleared` tenant row is skipped without an issue. Rows are looked up by own keys only (a `Map`, never `obj[key]` on a
plain object). `resolveModule` returns frozen data.

## Read

- `autobuild/SPEC.md` Q37.120; `docs/design/part-37.md` M6, section 10
- `packages/settings-registry/src/index.ts` and `test/fixtures.ts` (TSETS01)
- The source's `validate.ts`, `resolve.ts`, `docs.ts`, `resolve.test.ts`, `docs.test.ts`

## Owns

- `packages/settings-registry/src/{validate,resolve,docs}.ts`, `src/index.ts` (exports),
  `packages/settings-registry/test/**` (new files; additions to `fixtures.ts`)
- `THIRD_PARTY.md` (rows), `docs/DECISIONS.md` (lines at the end, for choices you make)

## Do not change

- TSETS01's `fields.ts`, `define.ts`, `hash.ts` and its tests (report a defect there instead);
  every frozen file; anything outside the package except the two documents above.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/settings-registry` passes, with the kept cases of `resolve.test.ts` and
  `docs.test.ts` and new cases for: `moduleView` with each source, an invalid tenant row and a
  cleared one (`tenant` null, `tenantVersion` the tombstone's); `__proto__` and `constructor`
  rows reported as `unknown_key` without polluting anything; the hash stable across row order
- `test $(grep -c '^| packages/settings-registry/' THIRD_PARTY.md) -ge 10`

## Out of scope

- Storage, server code, the `pnpm settings:docs` command (TSETS07).
