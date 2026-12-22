# TDSNS12 review

No changes needed.

What was checked (diff c82638cb..d65df5d8):

- Client `loadBranding` (`apps/client/src/api.ts`): `design` is kept only when `isDesignPackKey`, otherwise
  `default`. The new `designDefaultQuery` (`['branding', 'design-default']`) never throws: a non-ok answer, a
  timeout or an unknown key gives `default`. It is disabled off the app host. An `invalidateQueries(['branding'])`
  therefore refetches only the active one. The device copy logic (`apps/client/src/device.ts`) matches
  `['branding']` exactly (`sameKey` is a JSON equality), so the platform-default answer is never stored as the
  workspace's branding. `forgetSession` keeps both keys, as intended.
- A branding copy seeded from the device store has no `design` (the runtime `Branding` type has none). `designOfKey`
  maps `undefined` and unknown keys to the `default` pack, so a stored copy cannot break or change the theme.
- Client `Root`: it awaits the first answer of the branding (workspace) or of the platform default (app host)
  before drawing, as before (no flash). The design is memoised on the key, and the `ThemeProvider` tree is the same
  for every design, so nothing remounts. `TenantShell` passes `layout` and `sidebarVariant` to `RuntimeShell`,
  which spreads them into `AppShell` (the test proves `data-layout="topbar"` and the top nav).
- Admin `Root`/`StaffShell`: the platform default is read once, without a session; a failed read keeps `default`
  with no error. `onNavigate` is kept. Drawing at once with `default` and then switching in place is a documented
  choice (the `docs/DECISIONS.md` line for TDSNS12). The brief asks for no blank wait on the admin side.
- Security: both routes are pack-key-only, public reads that already existed (TDSNS08/09). No tenant data crosses.
  The key is validated against the registry before it is used, and no secret is involved.
- Tests (`apps/client/test/design-switch.test.tsx`, `apps/admin/test/design-switch.test.tsx`): they render the real
  `Root` and shells with only the API and `fetch` faked. They cover every point of the brief:
  - `default` has no pack variables;
  - the switch sets `data-design`, `dark` and the top bar, while the counter keeps its state and DOM node and the
    href is unchanged;
  - an unknown key gives `default`;
  - the app host and the admin sign-in page show the platform default.

  No existing test was changed or loosened.
- Imports come only from `@erp/config/design`. The lockfile change is just the new workspace link. The
  `autobuild/kpi.json` and `docs/KPI_LOG.md` lines come from the K6 measurement (the shell grew 4.36 kB, within
  the 5 kB limit).
- No frozen contract file changed (`packages/*/test/contract/**`, `docs/contracts/**` untouched). Nothing was
  copied from elsewhere, so no `THIRD_PARTY.md` row is needed.

Commands run:

- `pnpm test apps/client/test apps/admin/test apps/admin/src/views/shell.test.tsx`: 29 files, 277 tests passed.
- `pnpm verify`: `verify: ok in 1017.1 s`, exit 0.
