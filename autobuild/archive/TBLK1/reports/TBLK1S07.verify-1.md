# The first full verify of TBLK1S07 (30 December 2026, 08:03 to 10:27 UTC): red, read by the track session

Commit 8d3e36833e, 5 of 150,458 tests failed, exit 1 in 8,618 s. Facts; the judgment is the reviewer's.

1. `tools/seed/platform.test.ts`, two cases: `standard` had `blocks.general`. After the run 151 plans of `erp_test` had it, each with `builder` and `core`. Writer: `ensurePlan` of `packages/server/src/testing.ts` gives a new test plan `TENANT_FEATURES`, every key that is not on the exclusion list there; the keys that start off are on it, `blocks.general` is not. So this comes from this step. `docs/HOWTO.md`, "Add a feature key", does not name that list.
2. `packages/server-admin/test/trials/lock-order.test.ts`, "... an extension, a saved subscription and a plan change go on after it": the extension answered 422 in place of 200. Alone, right after: green (198 ms). Green in the runs of S05 and S06. Cause not known; not looked into whether 1 can cause it.
3. `packages/server-admin/test/export-delete/export-delete.test.ts`, "refuses to export or delete a tenant another region serves ...": out of its 5 s (5,003 ms); alone 4,349 ms on an idle machine.
4. `packages/ads-wire-linkedin/test/results-generated.test.ts`, "no answer read holds one ...": out of its 5 s (5,271 ms); alone 2,497 ms.

For 3 and 4: the machine was slower in this run: `refunds.test.ts` took 271 s (180 to 232 s in the five runs before), the whole run 8,618 s (5,818 to 7,382 s). `erp_test` is rebuilt for a run and small (39 MB), so it is not the size of the database.
