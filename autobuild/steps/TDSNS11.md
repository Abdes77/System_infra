# TDSNS11 · Both apps apply the chosen pack live: client from the branding answer, admin from the platform default

## Outcome

Choosing a design changes the whole of both apps at once, live, without a page reload and without
remounting the app (the goal of the spec; QDSN.3, QDSN.4). With pack `default` everything looks and
behaves exactly as before, and the browser suite passes unchanged.

- **Client app.** `apps/client/package.json` gains `"@erp/config": "workspace:*"` (then
  `pnpm install`, and commit-ready `pnpm-lock.yaml`). `loadBranding` (`apps/client/src/api.ts`)
  reads `design` from the `/api/branding/colors` answer (TDSNS08) and keeps it only when
  `isDesignPackKey` (else `'default'`), so `Branding` gains `design: string`. `Root`
  (`apps/client/src/views/root.tsx`) passes `design={appliedDesign(designPack(key) ??
  designPack('default'))}` to `ThemeProvider`, memoised on the key, on the sign-in page and in the
  workspace alike; while branding loads it keeps today's behaviour (nothing drawn until the first
  answer, so no flash). `TenantShell` (`apps/client/src/views/shell.tsx`) passes `layout` and
  `sidebarVariant` from `useDesign()` to `RuntimeShell`. When the branding query's answer changes
  (a later refetch, or the future picker invalidating `['branding']`), the new pack applies in place.
- **Admin app.** The platform default (`design.platformGet`, TDSNS08) applies once a staff session
  exists; the sign-in page keeps `default` and asks nothing extra (the staff API answers
  `UNAUTHENTICATED` there, and `Root` reacts to that event). Suggested shape: `Root`
  (`apps/admin/src/views/root.tsx`) holds the design and gives a setter through a small context;
  `StaffShell` (`apps/admin/src/views/shell.tsx`), which already waits for `staff.me`, reads
  `design.platformGet` with TanStack Query and sets it; sign-out returns to `default`. `StaffShell`
  passes `layout` and `sidebarVariant` from `useDesign()` to `AppShell`. A staff role whose
  `design.platformGet` is refused keeps `default` without an error toast.
- Imports only from `@erp/config/design` (the browser entry, no schema), so the client shell grows
  by the two pack files and a few functions (K6: shell at most 350 kB gzip, not worse than main by
  more than 5 kB).
- Tests (happy-dom, no browser test): `apps/client/test/design-switch.test.tsx` and
  `apps/admin/test/design-switch.test.tsx`, rendering the real `Root`/shell components with the API
  and router stubbed the way the existing tests of each app do (`apps/client/test/home.test.tsx`,
  `apps/admin/src/views/shell.test.tsx`), prove: with `design: 'default'` the root has
  `data-design="default"` and no pack variables; an answer switching to `compact-dark-topbar` sets
  `data-design`, the class `dark` and the top bar, while a stateful child inside the outlet keeps its
  state and DOM node and `window.location` is untouched (no reload); an unknown key gives `default`;
  in the admin app the sign-in page shows `default` and the shell the platform default.

Rule 14 of `autobuild/RULES.md` does not come into play (wiring of our own packages).

## Read

- `apps/client/src/api.ts` lines 130 to 170, `apps/client/src/views/root.tsx`, `apps/client/src/views/shell.tsx`
  lines 100 to 130; `apps/client/test/home.test.tsx` (how the app is rendered in a test)
- `apps/admin/src/views/root.tsx`, `apps/admin/src/views/shell.tsx`, `apps/admin/src/api.ts` lines 1 to 60,
  `apps/admin/src/views/shell.test.tsx`
- `packages/config/src/design/index.ts`; `packages/ui/src/theme/design.ts`

## Owns

- `apps/client/src/**`, `apps/client/package.json`, `apps/admin/src/**`, `pnpm-lock.yaml`
- `apps/client/test/design-switch.test.tsx`, `apps/admin/test/design-switch.test.tsx`; existing app
  tests only where a stub must learn the new `design` member (no assertion loosened)
- This is the track's integrate step: where the apps expose a seam fault in what TDSNS01 to TDSNS10
  built (`packages/ui/src/theme/**`, `packages/ui/src/layout/**`, `packages/config/src/design/**`,
  `packages/runtime/src/nav/**`, `apps/client/server/index.ts`), fix it there with a test that fails
  before the fix, and list it under Deviations; the procedures and their tests of TDSNS08/TDSNS09
  are not changed here (a fault there goes under Deviations with the failing test).
- `docs/DECISIONS.md`: `- TDSNS11:` lines at the end

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: frozen contract files, the
  browser suite, `default.json` and the two tests of TDSNS02, the owner's documents.
- Any other path under `packages/` than the seam paths named under Owns.

## Interfaces

- Consumes: `/api/branding/colors` `design`, `design.platformGet` (TDSNS08); `appliedDesign`,
  `designPack`, `isDesignPackKey` (TDSNS01); `ThemeProvider` `design`, `useDesign` (TDSNS03);
  `AppShell` `layout`, `sidebarVariant` (TDSNS04); pack `compact-dark-topbar` (TDSNS10).
- Provides: the apps as TDSNS12 measures them.

## Done when

- `pnpm verify` exits 0.
- `pnpm test apps/client/test apps/admin/test apps/admin/src/views/shell.test.tsx` passes, with the
  two new files proving the points above.
- The browser checks of this step pass unchanged (sign-in colours, the builder theme, right-to-left,
  staff sign-in, both accessibility scans).

## Out of scope

- A picker screen (deferred, TDSNS13); the packs and the API themselves.
