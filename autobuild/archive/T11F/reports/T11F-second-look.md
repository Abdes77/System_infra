# Second look at T11FS01, 05, 08, 09 and 10 (23 December 2026, at commit 41ba16ad3)

The independent second review owed by `autobuild/FABLE_OWED.md` for the five isolation and
permission steps. The reviewer did not see the work and changed nothing. This file is the track
session's record of what the reviewer handed back.

**Result: 0 must-fix, 3 should-fix (all in `packages/server-admin/src/lifecycle/delete.ts`).**

1. The tenant's status was read only in phase `check`; a tenant reopened later was still deleted.
   Repaired as C of `T11F-closing-repairs.md`.
2. Audit rows staff wrote after the retained tail were purged without being kept. Repaired as D
   (`staffTenantDb` refuses a tenant whose deletion runs), completed by the review of it.
3. `audit_keep_years` was fixed at `check`, so a change of the years during the deletion was lost.
   Repaired as E, completed by the review of it.

Notes, not repaired: `erp_admin` has the DELETE right on the permanent records of migration 1130;
export reads rely on the row policy without a `tenant_id` condition of their own; an export that
runs over 24 hours loses its Neon branch; the owner's archive drop writes without a check of the
number of rows.
