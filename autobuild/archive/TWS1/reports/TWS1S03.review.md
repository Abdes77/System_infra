# Review of TWS1S03

No changes needed. No code, test or document was changed; two remarks below, both low and left as they are.

## Remarks

1. **Low, by the spec: a removed name can be shown for 90 s, not under 90.** The host is kept 30 s (Q45.107) and the network keeps a page 60 s. `dropSiteHost` helps only in the process that removes the name, and the removal runs in another app than the one that serves. After a removal the name may already belong to another tenant; until the 30 s are over it still leads to the first tenant's site, whole and never mixed (tried). The builder's report and `docs/DECISIONS.md` say the 90 s; the brief fixes the 30 s.
2. **Low, for S08a1: waiting comes on top of the kept times.** The gate takes switch and features first and then may wait up to 2 s for a place of the tenant's database work, plus the statement. The sums below leave room for it.

## The kept times of every "off", with the network's 60 s

| Off | Kept | Sum |
| --- | --- | --- |
| switch | 10 s | 70 s |
| feature `sites.core`, `sites.domains`, `shut`, closed tenant | 20 s | 80 s |
| paused, stopped, other or no version | 10 s | 70 s |
| removed name | 30 s, counted from the question | 90 s |

The first three count from the answer, so the time of the read is added.

## Tried in order to break it

A test file of my own, deleted again, 4 of 4 passed:

- 300 questions at once through one gate with cold caches, three tenants, free and own names: each answer had its own tenant, site, version, approval and main address.
- A name let go by A and taken by B: A's site up to 30 s, then B's; `isActiveSiteAddress` false for A and true for B after the drop.
- Odd hostnames (two ports, a null character, a line break, a comma, `%00`, `[::1]`, `__proto__`, `constructor`, an ideographic full stop, the Kelvin sign): `unknown` and no own site. A port of any length is dropped, as elsewhere.
- New yes, the old version withdrawn, pointer back refused with `SITE_NO_YES`; then paused, then the tenant closed: each "off" after its time.

The code broken in 12 ways, one at a time, each restored: 10 caught. The two that stayed green change nothing that can happen:

- `freeHost ?? host` replaced by `host`: without `sites.domains` only the free address itself gets that far.
- `billing.stage` replaced by `billing.state` for `restricted`: `billing_state` (migration 0641) gives both together.

## Callers followed

- `runtimeReaderWith`: the new last argument has the old 30 s as its default; the member API and the portal do not pass it.
- `packages/server/src/sites/`: imported by its three test files only; no app uses it yet.
- `setTenantWorkLimit` stands after the runtime and before the first transaction of the tenant, as in `portalStateStage`.
- A bundle of `src/sites/index.ts` (391 files) holds nothing of `auth/`, `billing/`, `procedures/` and no `better-auth`.

## Read

The brief; the whole diff; `portal/host.ts`, `portal/domain.ts`, `portal/state.ts` from line 100, `domain.ts`, `middleware/cache.ts`, `runtime.ts`, `allowance.ts`; `tenant-work.ts` in part; migrations 4500 (the site functions), 4501 to 4508, 0641 in part; Q45.106 to Q45.116; the briefs of S03b and S04. The builder's deviations are sound and stand in the report. No file was copied from elsewhere, no package added, no frozen contract file changed.

## Commands run

- `pnpm test packages/server/test/sites packages/server/test/isolation/sites.test.ts`: 3 files, 40 tests passed; with `ERP_TEST_ENV=split` two full runs, 40 passed each. A split run before them printed "close timed out" of Vite at its end; I kept only the end of its output, and it did not come back.
- `pnpm test packages/server/test/portal packages/server/test/billing-stage/state-rules.test.ts packages/server/test/billing-stage/states.test.ts packages/server/test/front-door packages/server/test/network/harden.test.ts`: 19 files, 294 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`. The type check came from the cache; `tsc --noEmit` of `packages/server` alone: exit 0.
- No full `pnpm verify`: nothing outside `autobuild/` changed. The builder's log `.tmp/verify-TWS1S03.out` ends with `VERIFY EXIT 0`, 76,293 tests passed.
