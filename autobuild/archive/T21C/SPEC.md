# Spec of track T21C: offline use in the app

Part 21 of `docs/plan/BUILD_ORDER.md`, work group V1 of `docs/plan/ROADMAP.md`. The design is
`docs/design/part-21.md` (sections 2 to 9 and 10.3, 10.4); it holds the exact names, and this spec
points at its sections. Step ids `T21CS01` to `T21CS16`. No migration (numbers `2110` to `2119`
stay free), no online step. Branch `claude/final-build-t21c`.

Words: the *device copy* is T13A's sealed copy in IndexedDB (`erp-device`); the *device key* is
T13A's session key; the *offline key* is a non-extractable AES-GCM key made on the device at
enrolment; `wrap` is the device key sealed under the offline key; the *stamp* holds the time of
the last re-check and the *window* (`until`); a *grant* is the server's row of an enrolled device;
a *working set* is the records of one type kept whole for offline use; the *queue* is T21A's list
of unsent changes; *replay* is sending it; the *overlay* is pending changes shown over rows.

## Where the track starts

Tracks T00, T13A, T03, T06A, T21A and T21B are merged. The first thing the planner does is compare
design section 10.3 ("Assumed of parts not built") with the code and map any name that differs:
- From T13A: `erp-device` version 1 (`profiles`, `entries`), `packages/runtime/src/device/`
  (`format.ts`, `crypto.ts` with `seal`, `unseal`, `importDeviceKey`, `idb.ts`, `store.ts`,
  `persist.ts`, `boot.ts`), `apps/client/src/device.ts` (`startDevice`), `device.open` and its
  checking code, `typeDigest`, `offDeviceFields`, `deviceMode(ctx)`, the feature `device.copy`.
- From T03: `commandId` on `records.create`, `records.update`, `records.remove`; the field merge;
  `CONFLICT` data with `current`, `fields`, `reason: 'referenced'`; `useRecordChanges` with its
  command id.
- From T06A: `changes.since`, `onFeed(listener)` and `useFeedSubject` in
  `packages/runtime/src/data/feed.ts`, the event member `feed: { subject, userId? }`.
- From T21A: `packages/runtime/src/offline/` (`createOfflineQueue`, `classify`, `createReplayer`,
  `createConnection`, `overlay*`, `answer*`, `ChangesView`, `OfflineStatus`, namespace
  `offlineQueue`).
- From T21B: the three tables, `packages/api-contract/src/contract/offline.ts`,
  `packages/server/src/procedures/offline.ts`, `packages/server/src/offline/eligibility.ts`
  (`offlineEligibility`), the admin page, the feature `offline.use`.
If an assumption does not hold, the step stops and reports; it does not rebuild another track's
interface. Tracks running beside this one edit some of the same files (design 10.4): whichever
merges later repeats a small merge.

Today (MVP): `apps/client/src/pwa/sw.ts` precaches the build, answers navigations network-first
with the cached shell as fall-back, and never answers `/api` (pinned by `e2e/pwa/pwa.spec.ts`).
`pnpm test:pwa` and `pnpm test:perf` run against a production build (`--client preview`); `pnpm
test:e2e` ignores `e2e/pwa/**` and `e2e/perf/**`, and GitHub runs only `pnpm test:e2e`.
`apps/client/src/router.tsx` loads `me` and the configuration with `fetchQuery` in
`beforeLoad`. Playwright's `context.setOffline(true)` and `page.clock` are available.

## Requirements

Server
- **Q21.30 `offline.check`.** The procedure of design 4.3 in `contract/offline.ts`: input and
  output as there; a grant that is not `active` checks no item; a device row of another user or
  tenant gives `unknown`; items through `checkItems(ctx, items, { changedMax })` in
  `packages/server/src/device/check.ts`, which `device.open` also uses (its answers unchanged:
  T13A's tests pass untouched); version `0` returns a readable row in `changed`; `too_many_items`
  beyond 500 items or 20 types; `until = now + maxDays`; `last_check_at` written through
  `commitChange` (audit `offline.device_seen`) only when older than 24 hours and the tenant is not
  read-only; `cache-control: no-store`.
- **Q21.31 Eligibility.** `offlineEligibility` adds `device.copy` in the features and
  `deviceMode(ctx) === 'device'` (reason `device_memory`); `offline.enroll` and `offline.check`
  use it.
- **Q21.32 Revocation reaches an online device.** `offline.deviceRevoke` with reason `admin` adds
  `feed: { subject: 'offline.device', userId }` to its event.

Browser storage and keys
- **Q21.33 Version 2.** `DEVICE_DB_VERSION = 2` with the upgrade of design 3.2: `profiles` and
  `entries` unchanged, stores `offline`, `queue`, `worksets`, `rows` with the key paths and rows
  of design 3.2; `QUEUE_FORMAT = 1`; caps `OFFLINE_ROWS_CAP_BYTES` (50 MB). A test opens a version-1
  database written by T13A's code and upgrades it with every entry kept.
- **Q21.34 Enrolment on the device.** `enrollDevice(api, label)` calls `offline.enroll`, makes the
  offline key with `generateKey(..., false, ['encrypt','decrypt'])`, stores the `CryptoKey` in
  `offline`, writes `wrap` and the stamp, and calls `navigator.storage.persist()`; the key is
  never exported, sent or logged.
- **Q21.35 Window and clock guard.** After every `device.open` answer the device key is sealed
  into `wrap`; after every active `offline.check` the stamp gets `checkedAt`, `until`, `maxDays`
  and the two versions; `seenAt` is raised at most once a minute. `windowOpen(stamp, now)` is true
  only while `now < until` and `now >= seenAt - 10 minutes` (design 2.5). Unit tests.
- **Q21.36 The queue on IndexedDB.** `packages/runtime/src/offline/idb-queue.ts`: T21A's
  `QueueStorage` over the `queue` store, each item sealed under the offline key, one IndexedDB
  transaction per `write`, `nextSeq` in the same transaction; a reader for every `QUEUE_FORMAT` up
  to the current one; a `DEVICE_FORMAT` change never empties the queue.

Saving, sending, reading
- **Q21.37 Write first.** With an active grant, `createRecord`, `updateRecord`, `removeRecord` of
  `useRecordChanges` enqueue first and send at once when the connection is not `offline` (design
  2.10): online answers resolve or reject as today (a rejected item is removed from the queue);
  no answer within 20 seconds, or no connection, resolves with the local row and leaves the item
  queued; a full queue or a gone record rejects with the catalog message. Without a grant the
  path of T03 is unchanged.
- **Q21.38 Replay.** `binding.ts` runs T21A's replayer in the one tab that holds the Web Lock
  `erp.offline.<tenant id>:<user id>` and tells other tabs over the `BroadcastChannel` of the same
  name (they `reload()` the queue and invalidate the type's queries). Before every send it checks
  that `me`'s tenant and user equal the queue's profile, else it sends nothing. It sends through
  `records.create`, `records.update`, `records.remove` with `commandId` and `expectedVersion` =
  `base`; `verifyCreate` uses `records.get` and `createdBy`; an applied row replaces the local
  one in the cache; `auth` leads to the sign-in page with the queue kept, `refresh` to the refresh
  prompt.
- **Q21.39 The connection in the app.** One `createConnection` per app with `probe` =
  `GET /api/health`; TanStack Query's `onlineManager` follows it; runtime queries of an enrolled
  device use `networkMode: 'always'`; polling stops while offline; request failures and answer
  times of the API client feed it.
- **Q21.40 Reads offline.** The read options in `packages/runtime/src/data/queries.ts` take a
  `source` that answers as design 2.13: the in-memory cache, then T13A's stored entry of the key,
  then the working set (`answerList`, `answerRecord`, `answerLabels` with the type's
  `labelFieldId`), else the error `OFFLINE` with the catalog text; `useTotals` only from the
  cache. Online, a network error falls back the same way and sets the connection to `offline`.
- **Q21.41 The overlay.** The four reads apply T21A's overlay through `select`, memoised on the
  queue's state, online and offline; the cache and T13A's `persistQueries` hold only server
  answers.

Working sets
- **Q21.42 Download and storage.** `workset.ts`: for each working set of `offline.policy`, pages of
  `records.list` (limit 200, the set's filter, sort `updatedAt` descending) up to `maxRows`;
  `offDevice` values removed; rows sealed under the device key in chunks of 100 in `rows`, the
  manifest in `worksets` (design 3.2); a type whose rule or digest changed is downloaded again;
  a type no longer in the policy is deleted; the 50 MB cap holds.
- **Q21.43 Freshness.** Design 2.8: a full re-check through `offline.check` (slices of 500, one at
  a time) after each start; feed answers: listed ids of working-set types re-checked with their
  versions, unknown ids with version 0 and kept only when the filter holds locally, the newest
  `maxRows` kept; `partial`, `all` or `reset` download the type again at most once per 5 minutes;
  without `changes.feed` a full re-check every 30 minutes; a full download every 24 hours; on a
  data saver or 2G only on "Update now". A test drives each path with a fake API.

Start, wipes, pages
- **Q21.44 Offline start.** Design 2.15: `startDevice()` skips `device.open` when the browser says
  offline; when `device.open` gives no answer within its limit and the profile has an active grant
  with an open window, `bootOffline` opens `wrap`, seeds `me`, the configuration (only when its two
  versions equal those of the stored `me`) and the branding, renders the last screen (the offline banner "Offline, data as of <checkedAt>" is deferred to UI_DEFERRED.md, owner 9 December 2026), and retries `device.open` on the probe's schedule; when it
  answers, T13A's `hydrate` replaces what was shown and `offline.check` runs. `router.tsx` uses
  `ensureQueryData` while the boot is offline. (The page `views/offline/no-connection.tsx` for offline without a usable grant is deferred to UI_DEFERRED.md, owner 9 December 2026.)
- **Q21.45 Wipes.** Every row of the table of design 2.16, each by a test: sign-out; an
  `UNAUTHENTICATED` answer (queue and grant kept, sent after the same user signs in to the same
  tenant); `revoked` with reason `admin` (everything wiped, nothing sent); `revoked` for another
  reason, `not_eligible`, `unknown`, `NOT_FOUND` (queue sent first, then wiped); a changed
  `permissionsVersion`; another user or tenant (its queue kept 14 days after its last re-check);
  a closed window; a changed `DEVICE_FORMAT` (queue kept). A revocation's feed subject starts a
  re-check at once.
- **Q21.46 Sign-out.** With a non-empty queue, sign-out asks ("N changes are not sent yet; signing
  out deletes them"); on confirm it calls `offline.deviceRevoke` (reason `user`, best effort), then
  the server's sign-out, then wipes every store of the address.
- **Q21.47 The service worker.** `apps/client/src/pwa/sw.ts`: a navigation answers with the cached
  shell when the network has not answered within 4 seconds (the network answer is still used if it
  comes first); `/api` is still never answered or cached; `e2e/pwa/pwa.spec.ts` passes unchanged
  and a new case covers the 4-second fall-back.
- **Q21.48 Status and the changes page.** Deferred to UI_DEFERRED.md (owner, 9 December 2026);
  kept for the screens built later: `views/shell.tsx` shows `OfflineStatus` and the banner for a
  profile with a grant; route `/offline` (a lazy chunk) mounts `ChangesView` with the
  configuration's record types and the labels of the device; a start with items that need
  attention shows one notice that links there.
- **Q21.49 The device page.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `views/settings/offline-device.tsx`, linked from the user menu when
  `offline.policy` says eligible or a grant exists: what is kept and for how long (from the
  policy), turn on (enrol), turn off (revoke and wipe, asks when the queue is not empty),
  "Update now", the size kept, whether the browser may clear it
  (`navigator.storage.persisted()`), and the user's devices with revoke. Texts in namespace
  `offline`.
- **Q21.50 Frozen clause.** `docs/contracts/permissions.md` gains the new §5.N of design section 6
  (the next free number of §5 when the step starts), with a `- CONTRACT` line in
  `docs/DECISIONS.md` and the review report of its step.

Proof
- **Q21.51 Isolation.** The server cases T21C 1 to 4 of design 5.2 in
  `packages/server/test/offline/check.test.ts` and the isolation inputs of `offline.check`; the
  browser cases 5 to 11 in `e2e/pwa/offline-*.spec.ts`; cases 12 and 13 against the real server in
  `e2e/pwa/offline-work.spec.ts` (13 also in `binding.test.ts`). K2 gains `offline.check`.
- **Q21.52 KV1 offline start.** Network off, a returning enrolled user's last screen (a list of
  50 rows) p95 at most 1,500 ms over 15 runs, production build.
- **Q21.53 KV2 exactly once.** Design 9: 300 offline changes against 30 concurrent changes of a
  colleague (10 on the same field): 0 lost, 0 applied twice (one audit row per command id), exactly
  10 conflicts shown, all sent within 60 seconds of the reconnect.
- **Q21.54 KV3.** `e2e/pwa/offline-at-rest.spec.ts`, `offline-wipe.spec.ts`,
  `offline-window.spec.ts`, `offline-identity.spec.ts`, `offline-work.spec.ts` (offline start,
  lists from a working set, a create, an update and a remove offline, a conflict kept in the queue (resolving it on the changes page is deferred with the screens, owner 9 December 2026), sign-out question): 0 marker strings in any store; every case passes.
- **Q21.55 KV4.** `offline.check` p95 at most 300 ms for 500 items over 10 types (50 calls)
  (`packages/server/test/offline/check-timing.ts`).
- **Q21.56 KV5.** 2,000 rows of one type downloaded and sealed in at most 15 seconds; a
  colleague's change of a working-set row stored within 20 seconds with the feed on.
- **Q21.57 Measurements tool.** `tools/kpi/offline.mjs` (`pnpm kpi:offline`, suite `kpi:offline`
  in `tools/accept/suites.json`) runs `e2e/perf/offline.spec.ts` (KV1, KV2, KV5) and the timing
  script (KV4), writes the readings to `autobuild/kpi.json` and `docs/KPI_LOG.md`; `--gate` exits 1
  on a miss. K6: the shell grows by at most 10 KB compressed.
- **Q21.58 Accessibility.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: The changes page, the device page and the no-connection page are in the
  scans of `e2e/a11y` (the offline banner state included); keyboard and screen-reader use as the
  other settings pages.
- **Q21.59 Owner's list.** The two lines of design section 8 in `docs/HUMAN_TODO.md`; each
  browser fact of design section 8 checked in the vendor's documentation when it can be reached,
  else kept and noted on the first line.
- **Q21.60 Documents.** Added lines only: `docs/ARCHITECTURE.md` (sections 9 and 14: the offline
  key, the stores, the start, replay, working sets; the worker's fall-back), `docs/HOWTO.md` ("What
  works offline, and how to keep a new write online only"), `docs/RUNBOOK.md` (a user who lost a
  device: revoke it and end their sessions; what a revocation does when the device connects),
  `docs/THREAT_MODEL.md` (a stolen enrolled device; a device clock set back; a shared browser;
  XSS), `docs/DECISIONS.md` (the defaults below, one line each).

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation leaks | 0; one more tenant procedure than at the start, covered; the cases of design 5.2 (T21C) | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| KV1 offline start | p95 at most 1,500 ms (15 runs, list of 50 rows, production build, network off) | `pnpm kpi:offline --gate` |
| KV2 exactly once | 0 lost, 0 twice, exactly the 10 same-field conflicts, all sent within 60 s | `pnpm kpi:offline --gate` |
| KV3 at rest, wipes, window, identity | 0 marker strings; 100 % of the cases | `pnpm test:pwa` |
| KV4 `offline.check` | p95 at most 300 ms, 500 items over 10 types | `pnpm kpi:offline --gate` |
| KV5 working sets | 2,000 rows in at most 15 s; a colleague's change stored within 20 s | `pnpm kpi:offline --gate` |
| K6 navigation and shell size | at target; shell growth at most 10 KB compressed | `pnpm kpi:k6` |
| KA browser suite, KB accessibility | 100 % pass, none skipped; 0 serious or critical | `pnpm test:e2e`, `pnpm test:a11y` |
| K3, K4, K5, K7 | not worse than `autobuild/kpi.json` at the start | `pnpm kpi:k3`, `pnpm kpi:k4`, `pnpm kpi:k5`, `pnpm kpi:k7` |

## What changes for people using the app

At the release: nothing (`offline.use` is in no plan); the new service worker takes over at the
next load and falls back to the installed copy after 4 seconds without an answer on a navigation.
In a tenant whose admins allowed offline use: users see "This device offline" in their menu and
enrol per device. On an enrolled device: without a connection the app opens on the device's
copy with a banner, shows lists, records and working sets, and keeps saves in a queue that is
sent when the connection returns; the status shows waiting changes and those that need a
decision; "Changes not sent" lets the user keep their value or take the colleague's, send again
or discard; signing out with waiting changes asks first. Totals, search, the chat, files and
server actions say "needs a connection".

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/permissions.md` | §5.N new (showing a device copy without a connection), wording in design section 6 | T21CS09 |

Expected unchanged: every test under `packages/*/test/contract/`; `e2e/pwa/pwa.spec.ts`;
`@erp/blocks` hooks; `docs/contracts/records.md`.

## Out of scope

Unlocking with a passkey; sending from the service worker; totals, search, AI, files and server
actions offline; editing a refused change in a form; formulas and validation rules on the device;
a free expression editor for working sets; any migration.

## Decisions taken by default

Each is decided in the design with its reason.
- The offline key is made on the device, non-extractable, never sent; the device key is kept
  sealed under it (2.3).
- The window is closed by a device clock more than 10 minutes behind the latest time seen (2.5).
- Every save of an enrolled device is written to the queue first (2.10).
- The page sends the queue, one tab per profile; the worker never answers `/api` (2.9).
- A revocation by an admin discards the queue; every other end of offline use sends it first
  (2.16).
- `UNAUTHENTICATED` keeps the queue for the same user and tenant (2.16).
- Working sets re-checked at each start, by the feed, every 30 minutes without the feed, and
  downloaded again every 24 hours (2.8).
- Reads offline: cache, stored entry, working set, else `OFFLINE`; totals only from the cache
  (2.13).
- A navigation falls back to the cached shell after 4 seconds (2.9).
- Targets KV1 to KV5 are the designer's numbers on the build machine (9).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T21CS09 (part) | Offline banner ("Offline, data as of <checkedAt>") on an offline start; the no-connection page `views/offline/no-connection.tsx` | `device.open`, `offline.check` |
| old T21CS12 | `OfflineStatus` and the banner in `views/shell.tsx`; route `/offline` mounting `ChangesView` with the configuration's types and the device's labels, one notice on start linking there; device page `settings/offline-device` (what is kept and how long, turn on, turn off with wipe, "Update now", size, persisted storage, the user's devices with revoke) with a user-menu line; namespace `offline`; the three pages in `e2e/a11y`; the conflict resolved on the changes page in `e2e/pwa/offline-work.spec.ts` | `offline.policy`, `offline.enroll`, `offline.devices`, `offline.deviceRevoke`, `offline.check`; the runtime queue |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T21CS13 → T21CS12, T21CS14 → T21CS13, T21CS15 → T21CS14, T21CS16 → T21CS15, T21CS17 → T21CS16; removed: T21CS12.

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review, by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green on its own.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T21CS01 | `offline.check` and eligibility | build | `packages/server/src/device/check.ts` (`checkItems`, `device.open` moved onto it), `packages/server/src/offline/check.ts`, the procedure, eligibility conditions, the feed subject; isolation inputs; `packages/server/test/offline/check.test.ts` with cases 1 to 4 of design 5.2. Proven by that test, `pnpm test packages/server/test/device`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q21.30, Q21.31, Q21.32 |
| T21CS02 | Version 2, offline key, window | build | `format.ts` version 2 and its upgrade test; `grant.ts` (enrolment, `wrap`, stamp, `windowOpen`, clock guard); `packages/runtime/test/offline/grant.test.ts` (with `fake-indexeddb`). Proven by `pnpm test packages/runtime/test/offline` | opus, high | fable, high | Q21.33, Q21.34, Q21.35 |
| T21CS03 | The queue on IndexedDB | build | `idb-queue.ts`; tests: sealing, atomic writes, format readers, a format change keeps the queue. Proven by `pnpm test packages/runtime/test/offline` | opus, high | opus, high | Q21.36 |
| T21CS04 | Connection, reads offline, overlay | build | The connection in the app; `queries.ts` sources; `cache.ts`; the overlay `select` in `RuntimeDataProvider.tsx`; the `OFFLINE` error and its text; `packages/runtime/test/data/offline-reads.test.tsx`. Proven by that test, `pnpm test:e2e e2e/live-data.spec.ts e2e/blocks-list.spec.ts` | opus, high | opus, high | Q21.39, Q21.40, Q21.41 |
| T21CS05 | Write first | build | `useRecordChanges` through the queue with a grant; tests of the online, no-answer and offline paths and of the unchanged path without a grant. Proven by `pnpm test packages/runtime/test/data`, `pnpm test:e2e e2e/blocks-form.spec.ts` | opus, high | opus, high | Q21.37 |
| T21CS06 | Replay in the app | build | `binding.ts` (lock, channel, profile check, senders, `verifyCreate`, `auth` and `refresh`); `packages/runtime/test/offline/binding.test.ts` including case 13 against a fake server. Proven by `pnpm test packages/runtime/test/offline` | opus, high | fable, high | Q21.38 |
| T21CS07 | Working sets: download and storage | build | `workset.ts` download, chunks, manifest, cap, rule and digest changes; tests with a fake API. Proven by `pnpm test packages/runtime/test/offline` | opus, high | opus, high | Q21.42 |
| T21CS08 | Working sets: freshness | build | Start re-check, feed listener, 30-minute and 24-hour timers, data saver; tests with a fake clock and feed. Proven by `pnpm test packages/runtime/test/offline` | opus, high | opus, high | Q21.43 |
| T21CS09 | Offline start and the permissions clause | build | `boot-offline.ts`, the `bootDevice` option, `apps/client/src/offline.ts`, `startDevice()` changes, `router.tsx` (`ensureQueryData`); permissions §5.N with its record line. Proven by `pnpm test packages/runtime/test/device`, `pnpm test:pwa`, `node tools/checks/frozen.mjs` | opus, high | fable, high | Q21.44, Q21.50 |
| T21CS10 | Wipes and sign-out | build | Every row of design 2.16; the sign-out question and order in `apps/client/src/api.ts`; unit tests per trigger. Proven by `pnpm test packages/runtime/test/offline`, `pnpm test:e2e e2e/signin.spec.ts` | opus, high | fable, high | Q21.45, Q21.46 |
| T21CS11 | The service worker's fall-back | build | `sw.ts` 4-second navigation fall-back; a case in `e2e/pwa/offline-work.spec.ts` with a delayed network. Proven by `pnpm test:pwa` | sonnet, high | opus, medium | Q21.47 |
| T21CS12 | Offline browser cases | test | `e2e/pwa/offline-at-rest.spec.ts`, `offline-wipe.spec.ts`, `offline-window.spec.ts`, `offline-identity.spec.ts`, `offline-work.spec.ts` (cases 5 to 13 of design 5.2 and the work flow); repairs with tests. Proven by `pnpm test:pwa` | opus, high | opus, high | Q21.51, Q21.54 |
| T21CS13 | Harden: the whole flow | harden | Every case of design 5.2 (T21C) present and passing; `docs/THREAT_MODEL.md` lines; repairs of what the reviews of T21CS01 to T21CS10 left open. The review reads enrolment, the offline start, replay and the wipes end to end against design 5.4. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm test:pwa`, `node tools/checks/frozen.mjs --reviewed` | opus, high | fable, high | Q21.45, Q21.51 |
| T21CS14 | Measurements | build | `tools/kpi/offline.mjs`, `e2e/perf/offline.spec.ts`, `packages/server/test/offline/check-timing.ts`, suite `kpi:offline`. Proven by `pnpm kpi:offline --gate`, `pnpm kpi:k6` | opus, medium | opus, medium | Q21.52, Q21.53, Q21.55, Q21.56, Q21.57 |
| T21CS15 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,test:pwa,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:offline --strict`; `node tools/accept/run.mjs --floor --raise`; `pnpm kpi:k3`, `pnpm kpi:k4`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` compared with the start | sonnet, medium | none | all |
| T21CS16 | Documents | docs | The added lines of Q21.59 and Q21.60 | sonnet, medium | sonnet, medium | Q21.59, Q21.60 |

Order and dependencies: T21CS01 first (the browser steps call `offline.check`). T21CS02 after
T21CS01; T21CS03 after T21CS02. T21CS04 after T21CS02. T21CS05 after T21CS03 and T21CS04. T21CS06
after T21CS05. T21CS07 after T21CS02 and T21CS04; T21CS08 after T21CS07. T21CS09 after T21CS06
and T21CS08. T21CS10 after T21CS09. T21CS11 needs nothing of this track and may come any time
before T21CS12. T21CS12 after T21CS10 and T21CS11. T21CS13 after
T21CS12. T21CS14 after T21CS09. T21CS15, T21CS16 last.
