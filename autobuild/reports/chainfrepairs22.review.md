# Review of the frozen contract change of chain F repairs 22

Independent Claude review. The reviewer did not see the work. Branch `claude/chain-f-repairs-22`
at `44ae1e6eeb`, the change `990c3c9974..44ae1e6eeb`. The full review, with the planted faults
and the probes, is `autobuild/reviews/chain-f/R22b-repairs-22.md`. Verdict: APPROVED.

One frozen contract changed, `docs/contracts/tenancy.md`. No contract test changed.

- §1.7: `erp_admin` may execute `tenant_fn.close_tenant_writes` (migration `tenant/1136`). Matches
  the catalog of every tenant database: owner `erp_migrator`, `execute` for `erp_admin` only,
  nothing for `public` or `erp_client`. Right.
- §2.5: what the function does. It waits for the tenant's writes under way, sets the tenant's row
  of `hosting.tenants` from `active`, or from no row, to `read_only`, changes no other state and no
  other tenant, and no app role can undo it. Matches the migration and
  `packages/db/src/purge.ts` (`closeTenantToChanges`), and the one caller,
  `packages/server-admin/src/lifecycle/delete.ts`, which calls it only past the deletion's line.
  Right.

Read beside the contract: CLAUDE.md, `docs/DECISIONS.md` (repairs 21 and 22), migration
`tenant/3001`, `packages/db/src/tenant-db.ts`, the lifecycle runner and its tick, the list of
deletions (`lifecycle/deleted.ts`, `ops-store.ts`, `tools/lifecycle/deletions-check.mjs`), the
readiness code `mail-missing`, the order of the quotas, and the RUNBOOK parts of the change.

What was judged and holds: the mark touches one tenant, also in a shared database; another
tenant's writes are not delayed; the function follows the rules for definer functions; the
migration applies on a new and on a running database; the wait is bounded; a deletion that ends
before its line marks nothing; one that fails after it stays closed and says so to staff.

Open points, none of which stops the merge:

- The list of deletions leaves out a workspace whose restored database still holds the same
  deletion as waiting. The comparison should leave out only operations that are running or failed.
- When the store cannot take the entry for several tries at the last step, the deletion fails and
  the certificate of the next one counts only its own run. The earlier counts should be taken over.
- The state `read_only` is also the window of a future move between databases. The design of the
  move should say that it never opens a tenant whose deletion began.
- §2.5 says "every write of an app role"; exact is "every write that enters through
  `hosting.enter`", which is every write of the product.
- Some cases are missing in the tests; the full review lists them.

Proof: 36 planted faults, each restored; 26 are caught by a test of the branch, one has no
effect, one is the cure of the first open point, eight show a missing case. Own probes for the interleavings no test has. Tests ran in a
private database of the reviewer. Not run: the full `pnpm verify`, the browser suites, a real
bucket.
