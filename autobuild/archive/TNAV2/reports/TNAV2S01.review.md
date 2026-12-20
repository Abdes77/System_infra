No changes needed.

Review of TNAV2S01 (diff 84ec33c6..94e330f2). What I checked:

- **Correctness of the loaders** (`apps/admin/src/router.tsx`):
  - `loadFresh` calls `queryClient.fetchQuery` inside a catch. It never rethrows, so no loader can show TanStack's default error view.
  - On `UNAUTHENTICATED` it removes only that query (`exact: true`).
  - The four routes (staff roles, staff users, tenant, template) each have `gcTime: 0` and a loader that awaits its queries in parallel through `Promise.all`:
    - staff roles: the roles.
    - staff users: the users and the roles.
    - tenant: the tenant, the overrides and the plans.
    - template: the template and its versions.
  - These are the queries each page draws at first paint. `staff.me` was already cached by `beforeLoad` and stays fresh for 30 s.
  - There are no preloads and no `router.invalidate` calls that the loaders could interact with.
- **Use sites:** only the six page files' `useQuery` calls changed. The page-level queries got `refetchOnMount: false` and `retryOnMount: false`. The plan and billing tabs keep the defaults (rule 4). The forbidden, failed and not-found branches, `if (!data) return null` and the permission conditions are unchanged.
- **Other uses of the same queries:**
  - The tenants list, the create dialog, upgrades, review and the editor use the default options. They are unaffected.
  - Mutations still refresh the active queries through `invalidateQueries`.
- **Sign-in and guards:**
  - Every `beforeLoad` and `hasSession` matches the base commit (5 blocks in the admin router, 3 in the client router).
  - I ran the QNAV2.2 removed-line and added-line greps against the base commit 84ec33c6 (not only HEAD), and the pending grep. None found a match.
  - `api.ts`, `root.tsx`, `shell.tsx`, `login.tsx`, `apps/client` and `packages/` are untouched.
  - No frozen contract file changed.
- **Cold start:** an `UNAUTHENTICATED` answer during the loader removes the query. The page then asks again once `Root` listens, and the app ends at `/login`. I checked this with a mutation test: with the removal line taken out, only the cold-start test fails (1 failed, 8 passed). I then restored the file and confirmed it matches HEAD.
- **Tests** (`apps/admin/test/page-data.test.tsx`):
  - They use the real router and query client, with only the oRPC client faked.
  - States are observed with a `MutationObserver` on `main`, counts are exact per navigation, and there are no skip, only or todo markers.
  - The fake answers one macrotask late and raises the app's own "session ended" event. Both deviations are reasonable and stated in the builder's report.
  - All nine titles and the six `PAGES` names are present. No existing test changed.
- **DECISIONS:** the `- TNAV2S01:` lines are appended at the end and cover rules 1 to 5 and the tenant loader's three parallel reads.
- **Third-party code:** nothing was copied and no dependency was added, so `THIRD_PARTY.md` needs no row.
- **Commands run:**
  - `pnpm verify`: exit 0, 787 test files passed.
  - All non-browser checks of the step in `autobuild/plan.json`: passed. The vitest part gave 3 files, 21 tests.
  - `pnpm test:e2e e2e/admin e2e/a11y/admin.spec.ts e2e/extras/admin-audit-usage.spec.ts e2e/support.spec.ts`: 45 passed, exit 0. No server is left running.
