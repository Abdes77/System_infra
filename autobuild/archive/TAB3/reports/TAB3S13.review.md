# Review of TAB3S13

One fault found and repaired (low), one missing attack added, one contract sentence written. No finding is open at high or medium.

Changed frozen files:

- `docs/contracts/tenancy.md` (§3, `experiment_touch`), with `tools/contract-frozen.json` rebuilt by `pnpm contract:record` and its record line at the end of docs/DECISIONS.md.

## Found

1. **Low, repaired: `purgeTenantUnits` had the same fault as F2.** The step made every move and the confirmation refuse a `commit` of another tenant than their handle (`mustBeOf`), but not this function, which takes both too. With A's handle, a commit of B and one test id in both tenants, it deleted B's units (3 of 3 in my case). Without such an id it would still have written an audit row and an event in B. No product code hands in a foreign commit, so only a caller who holds both handles could do it. The existing `TAB1 attack 4` case uses the right commit only.
   - Repair: `validate` in packages/server/src/experiments/steps/purge-units.ts now calls `mustBeOf`.
   - Case: `TAB3 attack 23: old units of B stay when A's handle comes with a commit of B, also under one test id`. It failed before the repair.
   - The other two functions that take both, `measureTenantSlice` and `keepTenantVerdict`, write in neither tenant (`TAB2 attack 1`).
2. **Missing attack, held.** Attack 24 tried the kept answers of switch, tests and list, but not the refusals of a page, which `tenantArmsFor` keeps for 10 seconds. If they crossed tenants, a refusal in A would keep B's version in use.
   - Case: `TAB3 attack 24: a refusal that a page of A reported does not hold back B's, also under one test id`. The code is right. With the tenant taken out of the key, the case fails (tried, then put back).
3. **The contract.** Migration 4380 stands, so docs/contracts/tenancy.md now says what it does, in the builder's words. TAB3S14b reads this edit independently.

## Judged, nothing changed

- **Migration 4380.** Compared with 4323, the body of `experiment_touch` differs only in the branch without a tenant. The id is looked for among the platform's tests first, so a wrong index row does not stop their brake (attack 20 has the case). No new lock; the grants are repeated.
- **`mustBeOf` in `commitMove`** is the right place: every move goes through it.
- **The cases with figures** each show that the same totals move the tenant's own test. Refusals are checked by code, or by a comparison of all rows and of what is in use, so an error that is swallowed does not pass as a refusal.
- **Attack 30** swaps the tables with the real functions but does not run the whole restore engine. The report says so.
- **KTB 3.** The first run missed (1.028, one statement added), the second met (1.0009). The added statement is `plans_public()`, which packages/server/src/shell/plans.ts reads at most once in five minutes. The builder's explanation fits the code; it was not traced, and the harness can miss again for this reason.
- **recheck.test.ts**: `700` became `\b700\b`. It still finds the price as a value, and no longer trips over an id.
- TAB3-F1 and TAB3-F2 are rightly lines in autobuild/FINDINGS.md: a limit could refuse a true row, and no real tenant has a test.

## Run after my changes

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each; `check` again after the last edit of a document. `node tools/checks/frozen.mjs`: 54 files match.
- vitest over packages/db/test/contract, the touch test, both `experiments` test folders, experiments-guard.test.ts and experiments.test.ts: 69 files, 3,553 tests passed.
- `pnpm kpi:k1 --gate`: 0 leaks, 4,628 cases, exit 0. `pnpm kpi:k2 --gate`: 24,545 of 24,545, exit 0.
- `node tools/kpi/experiments.mjs --only KTB7 --gate`: 0 broken in 1,000 histories, exit 0. I started it without `KTB_STEP`, so its row in docs/KPI_LOG.md was written as TAB3S11; I corrected the step to TAB3S13 by hand.
- `tab3-checks.mjs`: `needs`, `tab2-files`, `reading TAB3S13 KTB3` and `attacks 20 33` pass.

Not run: the full `pnpm verify` (TAB3-common.md leaves it to the next step's run; the recorded full run of this step did not see my changes), and KTB 3 again, because no code of the app's pages changed.

Rule 7: nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `docs/contracts/tenancy.md`
- `tools/contract-frozen.json`
