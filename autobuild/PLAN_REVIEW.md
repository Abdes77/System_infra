# Plan review of track T12B

Three read-only critics (completeness and architecture, step design, model, effort and cost)
read `autobuild/PLANNING.md`, `autobuild/SPEC.md`, `docs/design/part-12.md`, the plan and the
briefs. Their findings were sent to the planning agent as one list.

## Round 1

Every finding below was applied unless it says "answered". `node autobuild/ab.mjs validate`
after the round: valid, 11 steps, 0 errors, 1 warning (no step of kind `harden`, answered
below).

1. **T12BS05 depends on T12BS04.** Applied: `depends_on` now lists T12BS01 to T12BS04.
2. **The closure suite runs only the closure file.** Applied: `test:org-closure` and the check
   of T12BS10 point at `pnpm test packages/permissions/test/org/units.test.ts` (timeout 60 kept).
   T12BS02 caps the property test at about 20 s (30 s limit) and gains the check
   `timeout 45 pnpm test packages/permissions/test/org/units.test.ts`. KC's `how` is updated.
3. **The integrate step runs on opus.** Applied: T12BS09 (integrate) is opus/high with an
   opus/high review.
4. **T12BS01 review.** Applied: opus/high. The isolation of the tables is proven by commands
   (the frozen RLS, client-role and SQL-isolation tests, K1 over the new tables), and design 5.4
   names only the closure for T12B's independent look. T12BS02, T12BS04 and T12BS05 keep their
   Fable reviews.
5. **T12BS03 builder.** Applied: opus/high (was medium); review opus/high.
6. **Efforts and the last review.** Applied: the accessibility step (now T12BS08) runs at high.
   The documents step (now T12BS11) is reviewed by opus/medium. It stays kind `accept`: the plan
   check warns when the last step is not `accept`, and track T01C did the same.
7. **Concurrency.** Applied:
   - T12BS02 adds a concurrent-move test: `Promise.all` of A under B and B under A gives exactly
     one `cycle`, and the closure stays exact.
   - Every `saveOrgUnit` write takes the per-tenant org advisory lock (`lockOrg(tx)`).
   - T12BS03 takes the same lock in `setMembership` when it adds units or groups, in
     `setGroupMembers` and in group creation. It maps 23505 on `user_org_units_primary_key` to
     `primary_not_unique`, with one concurrent test each for membership, group members and group
     creation (same key, the limit).
   - Checks grep for `Promise.all`, `pg_advisory_xact_lock` and the index name.
8. **`docs/ARCHITECTURE.md` section 10.** Applied: T12BS05 no longer protects
   `docs/ARCHITECTURE.md`. It adds the two `org` rows that
   `packages/api-contract/test/contract.test.ts` reads (added lines only, checked by the
   no-deletion check), adds `org.units` to that test's feature-key list and updates its title.
   A check greps for the row.
9. **`ORG_UNIT_KINDS` from `@erp/api-contract`.** Applied: exported by
   `packages/api-contract/src/index.ts`, with a check.
10. **The design 5.2 cases.** Applied: a T12BS05 check greps
    `packages/server/test/isolation/org-units.test.ts` for `unknown_org_unit`, `unknown_group`,
    `getUserAttributes`, `org_unit_closure` and the procedure names.
11. **Tenant runtime cache.** Applied: T12BS05 writes `features` and `limits` in the same
    `platform.tenant_overrides` row before the first call (`RUNTIME_TTL_MS` is 30 s). The "no
    key" case uses a separate workspace and its own `testApp()`.
12. **Read pointers.** Applied: T12BS02 reads `packages/db/src/contract.ts` lines 9 to 28 and
    187 to 312. T12BS05 maps `CONFLICT` as `procedures/builder.ts` line 35 does.
13. **`colleagues` always holds the user.** Applied:
    - T12BS04: a valid user id with no rows gives `colleagues = [userId]`, with a test.
    - The integrate step (now T12BS09): after `members.remove`, the removed member has all lists
      empty except `colleagues = [userId]`.
14. **Other feature-key filters.** Applied: `org.units` is also left out in `ensureStandardPlan`
    of `packages/server/test/billing/support.ts`. The grep found no other filter besides the
    isolation world's, which takes every tenant key on purpose. Both are in T12BS05's Read and
    Owns, with a check.
15. **Group members only for admins.** Applied:
    - `listGroups(db, { withMembers })` gives `memberCount` always and `memberIds` only on
      request. `org.groupsList` asks for them only when `holdsGrant(ctx, 'manageMembers')`.
    - Tested in `org.test.ts` and with a sales member in `org-units.test.ts`.
    - A `- T12BS05:` line in `docs/DECISIONS.md` records it.
16. **One call for the member dialog.** Applied:
    - `setMembership` takes optional `options.groupIds` and `org.membershipSet` takes optional
      `groupIds`, saved in the same `commitChange`. The dialog (T12BS07) makes one call.
    - Archived units and groups are offered only when already assigned.
    - The catalog texts for `primary_not_unique`, `archived_org_unit`, `out_of_range`,
      `NOT_FOUND` and `archived_group` are named.
17. **The read/write split for the closing merge.** Applied:
    - A `- T12BS05:` line in `docs/DECISIONS.md` records each procedure's read or write and its
      grant, for T01A's `effect` and T04's `ctx.grants`.
    - `org.test.ts` asserts the grant matrix by procedure name.
    - T12BS11 names it in `docs/BUILD_REPORT.md` as a merge-time item (checked).
18. **Isolation inputs.** Applied:
    - A fixed group key `k1_group` in both tenants.
    - `org.unitSave` passes `parentId: null`, `kind` and `name` with the version.
    - `refresh()` reads both versions again; it runs before every call, so each call sees the
      version the previous valid call left.
19. **T12BS06 was too big.** Applied: split into T12BS06 and T12BS07, and the later steps are
    renumbered with their dependencies kept (accessibility T12BS08, integrate T12BS09,
    acceptance T12BS10, documents T12BS11).
    - T12BS06 builds the organisation page, its lazy route and menu entry, and the tree tests of
      `e2e/org-units.spec.ts`.
    - T12BS07 builds the groups page with its route and menu entry, the member dialog, and adds
      its own tests to the same spec without editing T12BS06's.
    - Each of the two steps runs the spec and the shell-size check.
20. **Plan-level decisions.** Applied: T12BS01 writes both as `- T12BS01:` lines in
    `docs/DECISIONS.md`, citing Q12.19, design 4.5 and CLAUDE.md (checked: seven lines, one naming
    `blocks`, one naming K6).
    - The settings pages use `api.org.*` through TanStack Query, not `@erp/blocks` hooks.
    - K6 "not worse" means at most 1 kB more gzip shell, with navigation p95 within 150 ms.
    - `ORG_UNIT_KINDS` is imported only inside the lazy modules.
    - T12BS11 names both decisions in `docs/BUILD_REPORT.md` under "By decision" (checked).
21. **Acceptance time.** Applied: T12BS10 says about 20 minutes in all (browser suite about
    10), waited for with a few blocking waits of up to 9 minutes rather than many short polls.

### Answers (no change)

- **No step of kind `harden`.** T12B adds no new trust boundary. The five tables fall under the
  existing inventory row "client database role to tenant rows": protected with
  `tenant_fn.protect`, reached only through `getTenantDb`, proven by K1. Independent Fable
  reviews cover the parts that become rights (T12BS02 closure, T12BS04 attributes, T12BS05
  procedures and isolation). K1 and K2 run in the integrate and acceptance steps. Nothing reads
  the attributes before T12C, whose own plan carries the security pass of the rules.
- **The retry ladder can reach `fable`.** This track does not edit `autobuild/ab.mjs`. The run
  follows this rule: any build (attempt or retry) the tool sends to `fable` is started on `opus`
  at `high` instead, and it is logged in `autobuild/FABLE_OWED.md` only if it was a review.
  Fable builds nothing.
- **T12BS03's review stays on opus/high.** It is an agent that did not see the work, which is
  what docs/REQUIREMENTS.md section 12 asks for, and the chain runs at most two Fable agents at a
  time. Isolation itself is enforced by `getTenantDb` and row-level security, and is tested by K1
  and the isolation cases of T12BS05.
