# TDSNS12 · Both apps apply the chosen pack live: client from the branding answer, admin from the platform default

## Outcome

Choosing a design changes the whole of both apps at once, live, without a page reload and without
remounting the app (the goal of the spec; QDSN.3, QDSN.4). With pack `default` everything looks and
behaves exactly as before, and the browser suite passes unchanged.

- **Client app.** `apps/client/package.json` gains `"@erp/config": "workspace:*"` (then
  `pnpm install`; `pnpm-lock.yaml` updated). `loadBranding` (`apps/client/src/api.ts`) reads `design`
  from the `/api/branding/colors` answer (TDSNS08) and keeps it only when `isDesignPackKey` (else
  `'default'`), so `Branding` gains `design: string`. On the app host (`isAppHost()`, where no
  branding is read) the client reads `GET /api/design/default` instead. `Root`
  (`apps/client/src/views/root.tsx`) passes `design={appliedDesign(designPack(key) ??
  designPack('default'))}` to `ThemeProvider`, memoised on the key, on the sign-in page and in the
  workspace alike; while branding loads it keeps today's behaviour (nothing drawn until the first
  answer, so no flash). `TenantShell` (`apps/client/src/views/shell.tsx`) passes `layout` and
  `sidebarVariant` from `useDesign()` to `RuntimeShell`, which hands every `AppShell` prop through
  except `nav` and `onNavigate` (it sets those itself since TNAV). When the branding answer changes (a refetch,
  or the future picker invalidating `['branding']`), the new pack applies in place.
- **Admin app.** `Root` (`apps/admin/src/views/root.tsx`) reads `GET /api/design/default` of the admin
  host (TDSNS09) once at start, with no session, so the sign-in page and the shell show the platform
  default; a failed read keeps `default` without an error. `StaffShell`
  (`apps/admin/src/views/shell.tsx`, which since TNAV passes `onNavigate` to `AppShell`; keep it)
  passes `layout` and `sidebarVariant` from `useDesign()` to `AppShell`.
- Imports only from `@erp/config/design` (the browser entry, no schema). K6: the client shell stays
  at most 350 kB gzip and grows by at most 5 kB over main's reading as last merged into the track
  (297.79 kB; navigation p95 57 ms, at most + 15 ms); the third check of this step measures it.
- Tests (happy-dom, no browser test): `apps/client/test/design-switch.test.tsx` and
  `apps/admin/test/design-switch.test.tsx`, rendering the real `Root`/shell components with the API
  and router stubbed the way the existing tests of each app do (`apps/client/test/home.test.tsx`,
  `apps/admin/src/views/shell.test.tsx`; or the real router with a fake API, as TNAV and TNAV2 do in
  `apps/client/test/navigation.test.tsx`, `apps/client/test/page-data-settings.test.tsx` and
  `apps/admin/test/shell-navigation.test.tsx`), prove: with `design: 'default'` the root has
  `data-design="default"` and no pack variables; an answer switching to `compact-dark-topbar` sets
  `data-design`, the class `dark` and the top bar, while a stateful child inside the outlet keeps its
  state and DOM node and `window.location` is untouched (no reload); an unknown key gives `default`;
  the client's app host and the admin sign-in page show the platform default.

Rule 14 of `autobuild/RULES.md` does not come into play (wiring of our own packages).

## Read

- `apps/client/src/api.ts` lines 130 to 170, `apps/client/src/host.ts`, `apps/client/src/views/root.tsx`,
  `apps/client/src/views/shell.tsx` lines 100 to 130; `apps/client/src/router.tsx` (since TNAV2 the
  settings routes have loaders; `authRoute` renders `TenantShell`); `apps/client/test/home.test.tsx`,
  `apps/client/test/navigation.test.tsx` lines 1 to 120
- `apps/admin/src/views/root.tsx`, `apps/admin/src/views/shell.tsx`, `apps/admin/src/views/shell.test.tsx`,
  `apps/admin/test/shell-navigation.test.tsx` lines 1 to 80
- `packages/runtime/src/nav/RuntimeShell.tsx`; `packages/ui/src/layout/app-shell.tsx` lines 60 to 90
  and 320 to 410 (props, the `Suspense` around the content)
- `packages/config/src/design/index.ts`; `packages/ui/src/theme/design.ts`

## Owns

- `apps/client/src/**`, `apps/client/package.json`, `apps/admin/src/**`, `pnpm-lock.yaml`
- `apps/client/test/design-switch.test.tsx`, `apps/admin/test/design-switch.test.tsx`; existing app
  tests (also TNAV's and TNAV2's, which render the real `Root` and shells) only where a stub must
  learn the new `design` member or the `/api/design/default` read (no assertion loosened)
- This is the track's integrate step: where the apps expose a seam fault in what TDSNS01 to TDSNS11
  built in `packages/ui/src/theme/**`, `packages/ui/src/layout/**`, `packages/config/src/design/**` or
  `packages/runtime/src/nav/**`, fix it there with a test that fails before the fix and list it
  under Deviations. A fault in the routes, procedures or migrations (protected) goes under Deviations
  with the failing test.
- `docs/DECISIONS.md`: `- TDSNS12:` lines at the end

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: frozen contract files, the
  browser suite, `default.json` and the two tests of TDSNS02, the routes and procedures of TDSNS08
  and TDSNS09 and their tests, the migrations, the isolation suite, the owner's documents.

## Interfaces

- Consumes: `/api/branding/colors` `design`, both `/api/design/default` routes (TDSNS08, TDSNS09);
  `appliedDesign`, `designPack`, `isDesignPackKey` (TDSNS01); `ThemeProvider` `design`, `useDesign`
  (TDSNS03); `AppShell` `layout`, `sidebarVariant` (TDSNS04); pack `compact-dark-topbar` (TDSNS11).
- Provides: the apps as TDSNS14 measures them.

## Done when

- `pnpm verify` exits 0.
- `pnpm test apps/client/test apps/admin/test apps/admin/src/views/shell.test.tsx` passes, with the
  two new files proving the points above.
- The browser checks of this step pass unchanged (sign-in colours, the builder theme, right-to-left,
  staff sign-in, both accessibility scans), and `pnpm test:pwa` passes.
- The K6 check of this step passes (targets met, shell at most 5 kB gzip and navigation p95 at most
  15 ms over main's reading at the last merge of main).

## Out of scope

- A picker screen (deferred, TDSNS13); the packs and the API themselves.
