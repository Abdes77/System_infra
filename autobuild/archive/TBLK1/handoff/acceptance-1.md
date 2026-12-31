STATUS: BLOCKED

# TBLK1S09: Acceptance, first run (31 December 2026)

The orchestrator started the brief's command of point 3 itself, so that no agent waits for it; it ran whole in 3,682 s on the code of 2ecba6baa3 (main ac70546eec merged).

Ten of eleven suites passed: test:a11y, check:selftest, frozen:reviewed, e2e-gate:reviewed, kpi:k1 (0 leaks), k2 (100 %), k3 (p95 26.1 ms), k4 (0 failed), k6 (p95 76.9 ms, shell 342.55 kB), k7 (100 %).

**`test:e2e` failed, and not on time:** 274 passed, 1 failed in 2,189 s: `e2e/admin/tenants.spec.ts:65`, line 71, no row `acme` in the staff list.

Cause, shown by a second run: the list has 20 rows a page (`PAGE_SIZE`, `apps/admin/src/api.ts`), newest first, and `acme` is the oldest tenant. The 40 spec files up to this one, run in the order of the suite, left 21 tenants before the file and 22 after its second test makes one more; the same test failed at the same line. With `e2e/admin` alone (15 tenants) it passed. GitHub's three shards each begin with a new database and stay below 20, so its run 52973812430 is green on the same code.

The spec and the page size are the same in main. No file of this track makes a tenant. The spec relies on `acme` standing on the first page of a list that grows with every new browser test; this step may change no test, so a step with a review repairs it.
