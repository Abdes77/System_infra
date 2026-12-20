# Spec of track T13A: instant start

Part 13 of `docs/plan/BUILD_ORDER.md`, work group F17 of `docs/plan/ROADMAP.md`. The design is
`docs/design/part-13.md` (sections 2.1 to 2.13, 3, 4.1, 5, 6, 9, 10.1); it holds the exact names,
and this spec points at its sections. Step ids `T13AS01` to `T13AS12`. Migration of this track:
tenant `1300` (numbers `1300` to `1309` are this track's). No online step. Branch
`claude/final-build-t13a`.

Words: the *device copy* is what the app keeps in the browser's IndexedDB between visits; an
*entry* is one stored answer; *sealed* means encrypted with AES-GCM under the *device key*, which
the server derives from the session and the app holds only in memory; a *profile* is one user in
one workspace on one browser; the *index* is the sealed list of stored record ids and versions.

## Where the track starts

Track T00 is merged (frozen-contract guard: `pnpm contract:record`, `- CONTRACT` lines in
`docs/DECISIONS.md`, `node tools/checks/frozen.mjs --reviewed`; `--gate` on KPI commands;
`pnpm accept:run --only … --strict`; the findings check). Nothing else is needed (design 2.1):
the copy is re-checked through `getMany` at start, so neither the change feed (T06A) nor part 3
is used. Tracks running beside this one edit some of the same files (design 10.5:
`RuntimeDataProvider.tsx` with T06A, `apps/client/src/api.ts` and `main.tsx` with T04 and T05);
whichever merges later repeats a small merge.

Today: the runtime keeps everything in memory (`packages/runtime/src/data/cache.ts`: "no
persistence plug-in, no `localStorage`, no IndexedDB"); a start asks `me.get`, then
`config.resolved` (router loaders in `apps/client/src/router.tsx`), then the page's data; the
cache is cleared on sign-out, tenant switch and a new `permissionsVersion`. `prefetchPage`
(`packages/runtime/src/nav/prefetch.ts`) warms a page on hover or focus. The session
(`AuthSession`) has `sessionId`, `userId`, `tenantId`, `supportStaffId`; `authSecret()` is in
`packages/server/src/auth/instance.ts`. `getMany` takes at most 200 ids (permissions §5.1).

If `effect` exists in `ProcedureMeta` on `main` (part 1), the new procedures carry it; if not,
they omit it and the track that merges second adds it. If `config.homePageId` exists (part 4),
`warmApp` uses it. If `SchemaView` fields carry `tags` (part 12), `offDevice` lists them.

## Requirements

- **Q13.1 Data.** Tenant migration `1300_device_settings.sql` creates `tenant.device_settings`
  exactly as design section 3 (primary key `tenant_id`, `mode` check, `updated_at`,
  `updated_by`), protected with `tenant_fn.protect`, with its Drizzle definition, row factory
  and client-role grants. `pnpm db:migrate` passes twice; the migration check passes.
- **Q13.2 Feature key.** `device.copy` exists in `packages/config/src/features.ts` with the
  description of design 4.1 and is in no plan.
- **Q13.3 The key.** `deriveDevice(sessionId, userId, tenantId)` returns a 32-byte key and a
  22-character store id by HKDF-SHA256 over `authSecret()` as design 2.2. Unit tests: the same
  inputs give the same outputs; any input changed gives a different key and store id; the key
  never appears in a log line, an error or an audit row.
- **Q13.4 The index.** `openIndex(key, sealed)` opens an AES-256-GCM value sealed by the
  browser's `seal` (12-byte IV, tag at the end, additional data `erp-device-index-v1`) and
  returns `null` for anything that does not open or does not parse. A test seals in the
  browser's code path (Web Crypto in Node) and opens on the server's.
- **Q13.5 `device.open`.** The procedure of design 4.1 with that input and output. Mode
  `memory` (no key, no store id, empty lists) when the session is a support session, the request
  is a preview, or `device_settings.mode` is `memory`. Otherwise: `key`, `storeId`; `fresh: true`
  when `index` is null, does not open, or `storeId` is not this session's; else the items are
  checked as design 2.5: for each type the caller may read, `getMany` in slices of 200; `same`
  (equal version), `changed` (other version, the row, at most 200), dropped ids absent. More
  than 1,000 items or 20 types: `VALIDATION` `index_too_large`. `types` lists every type the
  caller may read with `digest` (design 2.5) and `offDevice` (design 2.6). `me` equals what
  `me.get` returns in the same request (one function, `buildMe`). The answer carries
  `cache-control: no-store`.
- **Q13.6 The tenant's setting.** `device.settingsGet` and `device.settingsSet` (grant
  `customize`) read and write `tenant.device_settings` through `getTenantDb` and `commitChange`
  (audit `device.settings_set` with `{ before, after }`, event `device.settings_changed`).
- **Q13.7 The browser's store.** `packages/runtime/src/device/` as design 4.1 and the storage
  layout of design section 3: database `erp-device` version 1, stores `profiles` and `entries`,
  the row shapes, `DEVICE_FORMAT = 1`, the 25 MB cap with least-recently-used eviction, no entry
  above 1 MB sealed. Unit tests with an in-memory IndexedDB (`fake-indexeddb`, Apache-2.0, a
  development dependency, in the catalog and `THIRD_PARTY.md` if not there).
- **Q13.8 What is written.** `persistQueries` writes successful answers of `me`, the
  configuration, the first page of each list (at most 100 rows), single records and labels,
  sealed, with the `permissionsVersion` and `configVersion` they were taken under; never a
  totals key, never under a preview client, never a value of an `offDevice` field (the row is
  stored without it). Writes are debounced (at most every 2 seconds); the sealed index is
  rewritten with them.
- **Q13.9 What is shown at start.** With a stored profile, `bootDevice` calls `device.open`
  (2-second limit) and, on success, seeds the app's query client with `me`, the configuration
  (only when its two versions equal those of `me`) and the branding, and `hydrate` puts into the
  runtime's client exactly the stored entries whose ids came back `same` or `changed` (changed
  rows replaced by the returned ones, dropped ids removed from lists, entries of a type whose
  digest changed or that is not in `types` dropped whole), each with `updatedAt` = its
  `storedAt` so that it is fetched again on mount. Nothing stored is shown before `device.open`
  answered. On time-out or error the normal start runs.
- **Q13.10 The last screen.** When a page has settled (no request for one second) the runtime
  writes the sealed `lastScreen` (path and query keys). At start these entries are restored
  first, then others by last use until 1,000 ids; entries beyond are deleted.
- **Q13.11 Without a stored profile.** The app starts as today; once `me.features` has
  `device.copy`, it calls `device.open` with no index in the background and starts writing.
- **Q13.12 Wipes.** Each trigger of design 2.9 empties the profile: sign-out (every profile of
  the address), an `UNAUTHENTICATED` answer, `fresh: true`, `mode: 'memory'`, `device.copy`
  missing from `me.features`, a changed `permissionsVersion` or `configVersion` (the entries
  stored under the old ones), another user or tenant (the other profile), another
  `DEVICE_FORMAT`.
- **Q13.13 Nothing readable at rest.** After a visit, the raw stored values in IndexedDB contain
  none of the seeded marker strings; only profile name, store id, format, branding and sizes are
  readable. An entry of an ended session does not unseal with the next session's key and is
  deleted.
- **Q13.14 Wider prefetch.** `warmApp` (design 2.13) runs once per start, after the first page
  settled and the browser is idle: the home page if the configuration names one, then the
  targets of the top-level navigation items, at most eight, one at a time, through
  `prefetchPage`; not when the connection reports a data saver or 2G; only with `device.copy`.
- **Q13.15 Settings page.** `apps/client/src/views/settings/device.tsx` ("Data on devices") for a
  member with `customize`: the two choices and what each means; one line in the settings menu;
  text in catalog namespace `device`; keyboard and screen-reader use as the other settings pages;
  included in the scans of `e2e/a11y`.
- **Q13.16 Frozen clause.** `docs/contracts/permissions.md` gains §5.3 with the wording of design
  section 6, a `- CONTRACT` line and the review report of its step.
- **Q13.17 Isolation.** The isolation suite covers `tenant.device_settings` and the three
  procedures (`packages/server/test/isolation-inputs/device.ts`), and the attack cases T13A 1 to
  11 of design 5.2 pass. K2 gains the grant rows of the two settings procedures where the matrix
  of procedure grants lives on `main`.
- **Q13.18 Measurements.** `tools/kpi/device.mjs` (`pnpm kpi:device`, suite `kpi:device` in
  `tools/accept/suites.json`) measures KI1 (`e2e/perf/warm-start.spec.ts`, production build) and
  KI2 (`packages/server/test/device/open-timing.ts` run by the script) and writes both to
  `autobuild/kpi.json` and `docs/KPI_LOG.md`; `--gate` exits 1 on a miss.
- **Q13.19 Documents.** Added lines only: `docs/ARCHITECTURE.md` (the device copy in the client
  data layer; the procedures), `docs/HOWTO.md` ("what the device copy stores, and how to keep a
  new kind of answer off it"), `docs/RUNBOOK.md` (what `AUTH_SECRET` rotation does to device
  copies; how a tenant switches it off), `docs/THREAT_MODEL.md` (a stolen device; a revoked
  session; XSS), `docs/HUMAN_TODO.md` (design section 8, T13A line), `docs/DECISIONS.md` (the
  defaults below, one line each).

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation leaks | 0; one more tenant table and three more tenant procedures than at the start, all covered; the 11 cases of design 5.2 (T13A) | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| KI1 warm start | warm p95 at most 1,000 ms and warm median at most 60 % of cold median (15 runs each, a list page of 50 rows, production build) | `pnpm kpi:device --gate` |
| KI2 `device.open` | p95 at most 250 ms for 1,000 ids over 10 types (50 calls) | `pnpm kpi:device --gate` |
| KI3 nothing at rest, wipes | 0 marker strings in stored values; 100 % of the wipe cases | `pnpm test:e2e e2e/device` |
| K6 navigation and shell size | at target; the shell grows by at most 8 KB compressed | `pnpm kpi:k6` |
| KA browser suite, KB accessibility | 100 % pass, none skipped; 0 serious or critical findings | `pnpm test:e2e`, `pnpm test:a11y` |
| K3, K5, K7 | not worse than `autobuild/kpi.json` at the start | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k7` |

## What changes for people using the app

At the release: nothing (`device.copy` is in no plan). When staff switch it on for a tenant: the
first start after a sign-in is as today; later starts show the last screen after one short
request, then refresh it in the background; the home page and main menu targets are warmed while
the browser is idle; signing out clears the browser's copy. A tenant admin can choose "keep
nothing on devices" in Settings, "Data on devices". Support sign-ins never write a copy.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/permissions.md` | §5.3 new (copies on a user's device), wording in design section 6 | T13AS03 |

Expected unchanged: every test under `packages/*/test/contract/`; `@erp/blocks` hooks are not
touched.

## Out of scope

Offline use, a key usable without a connection, queued saves (part 21); the change feed (T06A;
the copy follows whatever refreshes the in-memory cache); totals on the device; tagging fields
(part 12); a forced refresh (`MIN_CLIENT_BUILD` is not set); caching API answers in the service
worker.

## Decisions taken by default

Each is decided in the design with its reason.
- The key is derived from the session with HKDF over `authSecret()`; nothing is stored (2.2).
- One round trip: the server opens the sealed index itself (2.3).
- Totals are never stored; tagged fields never; entries above 1 MB never; cap 25 MB (2.4).
- A stored row is shown only when `getMany` returned the same id and version under the same type
  digest (2.5).
- A tenant setting `device` / `memory` with the grant `customize`, beside the feature key (2.8).
- The configuration is reused only when `configVersion` and `permissionsVersion` both match (2.10).
- Boot waits at most 2 seconds for `device.open` (2.11); the warm-start target is 1,000 ms p95 on
  the build machine (designer's number).
- Wider prefetch: at most eight targets, idle time only, not on data saver or 2G (2.13).

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review, by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green on its own.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T13AS01 | Table, feature key, settings procedures | build | Migration `1300`; Drizzle definition, row factory, client-role grants; `device.copy`; `packages/api-contract/src/contract/device.ts` with the two settings procedures; `packages/server/src/procedures/device.ts` (settings only), `device/mode.ts`; isolation inputs; `packages/server/test/device/settings.test.ts`. Proven by `pnpm db:migrate` twice, `pnpm test packages/server/test/device`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, medium | opus, high | Q13.1, Q13.2, Q13.6 |
| T13AS02 | Key, index and digest on the server | build | `packages/server/src/device/key.ts`, `digest.ts` (with `offDeviceFields`); unit tests including a seal made by the browser's code path. Proven by `pnpm test packages/server/test/device` | opus, high | fable, high | Q13.3, Q13.4 |
| T13AS03 | `device.open` | build | The procedure (modes, `fresh`, slices of 200, `same`, `changed`, `types`, `buildMe` shared with `me.get`, `no-store`); `index_too_large`; `packages/server/test/device/open.test.ts` with cases 1 to 5 and 11 of design 5.2; permissions §5.3 with its record line. Proven by the test, `pnpm test:contract`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs` | opus, high | fable, high | Q13.5, Q13.16, Q13.17 |
| T13AS04 | The browser's sealed store | build | `packages/runtime/src/device/format.ts`, `crypto.ts`, `idb.ts`, `store.ts` (eviction, wipe, index, last screen); `fake-indexeddb` as a development dependency; `packages/runtime/test/device/store.test.ts`. Proven by that test, `pnpm check` | opus, high | opus, high | Q13.7 |
| T13AS05 | Writing the copy | build | `persist.ts` (kinds, debounce, `offDevice`, no totals, no preview), case 6 and 7 of design 5.2 as unit tests. Proven by `pnpm test packages/runtime/test/device` | opus, high | opus, high | Q13.8 |
| T13AS06 | Start from the copy | build | `boot.ts` (`bootDevice`, `hydrate`, `attach`), `AppRuntimeProps.device`, `RuntimeDataProvider` (`device` option, wipe on `permissionsVersion`), `apps/client/src/device.ts`, `main.tsx`; the last screen; start without a profile; `packages/runtime/test/device/boot.test.tsx`. Proven by that test, `pnpm test:e2e e2e/smoke.spec.ts e2e/live-data.spec.ts` | opus, high | fable, high | Q13.9, Q13.10, Q13.11 |
| T13AS07 | Wipes | build | Every trigger of design 2.9 (sign-out in `apps/client/src/api.ts`, the `unauthenticated` event, `fresh`, `memory`, the feature, versions, profiles, format); `e2e/device/wipe.spec.ts`, `e2e/device/at-rest.spec.ts` (cases 8 to 10). Proven by `pnpm test:e2e e2e/device` | opus, high | fable, high | Q13.12, Q13.13 |
| T13AS08 | Wider prefetch and the settings page | build | `packages/runtime/src/nav/warm.ts` with its test; `apps/client/src/views/settings/device.tsx`, the menu line, catalog namespace `device`; `e2e/device/settings.spec.ts`; the page in `e2e/a11y`. Proven by `pnpm test packages/runtime/test/nav`, `pnpm test:e2e e2e/device`, `pnpm test:a11y` | sonnet, high | opus, medium | Q13.14, Q13.15 |
| T13AS09 | Harden: the whole flow | harden | Every case of design 5.2 (T13A) present and passing; `docs/THREAT_MODEL.md` lines; repairs of what the reviews of T13AS02 to T13AS07 left open. The review reads the boot, the server check and the wipes end to end. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm test:e2e e2e/device`, `node tools/checks/frozen.mjs --reviewed` | opus, high | fable, high | Q13.13, Q13.17 |
| T13AS10 | Measurements | build | `tools/kpi/device.mjs` (`pnpm kpi:device`, suite `kpi:device`), `e2e/perf/warm-start.spec.ts`, `packages/server/test/device/open-timing.ts`. Proven by `pnpm kpi:device --gate`, `pnpm kpi:k6` | opus, medium | opus, medium | Q13.18 |
| T13AS11 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:device --strict`; `node tools/accept/run.mjs --floor --raise`; `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` compared with the start | sonnet, medium | none | all |
| T13AS12 | Documents | docs | The added lines of Q13.19 | sonnet, medium | sonnet, medium | Q13.19 |

Order and dependencies: T13AS01, T13AS02, T13AS03 in that order. T13AS04 needs nothing of this
track and may come first or after T13AS01. T13AS05 after T13AS04. T13AS06 after T13AS03 and
T13AS05. T13AS07 after T13AS06. T13AS08 after T13AS06. T13AS09 after T13AS07 and T13AS08.
T13AS10 after T13AS06. T13AS11, T13AS12 last.
