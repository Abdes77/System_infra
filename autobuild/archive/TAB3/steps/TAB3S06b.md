# TAB3S06b · `tenantArmFor` and `tenantArmsFor`: the same for a tenant's own things

## Outcome

A tenant's site, mail or job asks which version of the tenant's own thing acts, through the same guard; and a page that is made near the visitor gets what the guard allows for the next 10 seconds and draws among that itself. Neither ever says which test is running to the visitor.

## Read

- autobuild/steps/TAB3-common.md
- packages/server/src/experiments/{arm,guard-run,open,policy,touch,tenant-units,kinds}.ts; packages/experiments/src/draw.ts; packages/experiment-rules/src/guard.ts
- packages/server-admin/test/experiments/guard/{home,arm,touch}.ts (frozen), platform-guard-home.ts, tenant-guard-home.ts

## Owns

- packages/server/src/experiments/tenant-arm.ts (new) with its index line, small additions to guard-run.ts; `pageArm` in packages/experiments/src/page.ts with its line in index.ts and test/page.test.ts (new; TAB1 has none); packages/server/test/experiments/tenant-arm.test.ts (new); `arm` in tenant-guard-home.ts, the groups `arm,touch` in tenant-guard.test.ts

## Interfaces (design 7.3)

```ts
export function tenantArmFor(db: TenantDb, input: { tenantId: string; kind: string; subject: string; unit: string | null; act: string; facts?: Json; stage?: number }):
  Promise<Arm & { stage: number | null; share: number | null }>;
export function tenantArmsFor(db: TenantDb, input: { tenantId: string; kind: string; subject: string }): Promise<{
  testId: string | null; allowed: readonly { version: VersionKey; ref: string; content: Json }[];
  stages: readonly Stage[]; current: VersionKey; validUntil: string }>;
```

- **`tenantArmFor`** reads `openTenantTests` (10 seconds) and draws with `drawArm`, with the caller's `stage` when it kept one. It writes no unit: the caller notes it afterwards with `noteTenantUnits(tx, testId, [{ unit, version, stage, seenAt }])` in its own change and goes on with `stored` of its answer; a unit that is missing there was not noted. It is called before that change opens, never inside it (a touch commits a change of its own). A new unit is drawn only while the test takes new ones, by the condition `noteTenantUnits` has (`tookUnits` in tenant-units.ts: `watching` always, `running` before `intakeUntil`, `waits` never); make it one function for both. Else a caller without `stage` gets the version in use, uncounted; with `stage` the unit is a known one. A `stage` the test does not have makes `drawArm` throw a `RangeError`: treat it as a unit without a stage. `off` is `tenantOff(kind, tenantId)`, asked here and in `tenantArmsFor` at every call, whatever the start did: that TAB3S04 starts nothing while it is off replaces no check here. `tenantId` must be `db.tenantId`, else a `TypeError`. Clock and time limit are those of guard-run.ts. A touch goes through `reportTouch` with the tenant's database, which for a `never` limit does write (design 7.3 says "writes nothing"; Q43.306 asks for it in the tenant: this is meant for units).
- **`tenantArmsFor`**: the versions left after the act `use`, `a` first, each checked as the guard would; a refused one is left out and its touch reported once in 10 seconds per process. Paused, returning, off, or a tenant without the feature: `a` only. `current` is the version in use. `validUntil` is **the oldest read** + 10 seconds, not now + 10: after it only `a` may be given, uncounted, so nothing is older than 10 seconds in total. When `a` itself is refused `allowed` is empty. `stages` of a paused test are answered empty, so that a page can draw nobody.
- **The page's half** is a pure function for TWS to use, in `packages/experiments` beside `drawArm`, with the tests in both window types as the others there (`test/<name>-run.ts` with its two callers): `pageArm(answer, testUnit, now)` → version and stage, or `a` uncounted. It is the only place that says what a page does with a version that is not in `allowed`. Its rule is "not in `allowed`: `a`, still counted in the drawn version; after `validUntil`, no stages or no unit: `current` while `current` is allowed and the answer is valid, else `a`, uncounted", with a table of cases.
- Nothing in either answer names the test's name, goals, limits, codes or figures. `testId` is for the server that notes the unit; a comment says it must not reach the visitor.

## Done when

- `needs TAB3S06b` passes; `told tenant arm,touch …/tenant-guard.test.ts` passes (17 stories)
- `tenant-arm.test.ts` has: for 2,000 units and every state (running, waits, paused, returning, off, dropped, watching, intake over) the page's answer equals `tenantArmFor`'s; a drop between the page's answer and its `validUntil`; tenants A and B with the same kind and subject at once, and after an error of A's database; a `tenantId` of B with A's database; a unit that kept a stage in which its version has a share and one in which it has none now; **an open test, then switched off for all, its kind and its tenant: both functions give `a` alone, after at most 10 seconds, and another tenant goes on** (`all` is never committed, in tenant-guard-home.ts neither: TAB3-common.md, "Test tools")
- `pnpm test:split packages/server/test/experiments`, `pnpm test packages/experiments packages/server/test/experiments packages/server-admin/test/experiments`, `pnpm check:imports`, `node tools/checks/experiments-imports.mjs` exit 0
- the three phases and one full `pnpm verify` exit 0; the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- Any route, site or page that uses it (TWS); speed (TAB3S12). No review follows: TAB3S07 reviews it.
