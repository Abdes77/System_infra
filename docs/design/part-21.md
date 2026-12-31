# Design of part 21: offline use (V1)

Part 21 of `docs/plan/BUILD_ORDER.md`, work group V1 of `docs/plan/ROADMAP.md`. Decision record
013 (the client data layer) decides the frame; part 13 (T13A, the device copy), part 3 (T03,
repeat-safe commands and the field merge) and part 6 (T06A, the change feed) build what this part
stands on. Requirement ids `Q21.<n>`. Migration block `2100` to `2199`. The code was read on
`claude/final-build` (the MVP plus T00); the designs of parts 3, 4, 6, 13 and 34 were read for
what they build.

| Track | Holds | Needs | Steps | Migrations (tenant) | Spec |
| --- | --- | --- | ---: | --- | --- |
| T21A | The queue engine: queued changes, their order and merging, sending again, conflicts, local answers, the "changes not sent" view; pure browser code with no storage of its own | none | 11 | none | `autobuild/archive/T21A/SPEC.md` |
| T21B | Offline settings and device grants on the server: the tenant's consent, the working sets, enrolled devices, revocation, the admin settings page | none | 8 | `2100` | `autobuild/archive/T21B/SPEC.md` |
| T21C | Offline use in the app: the offline key, the offline start, the queue on the device, working sets fed by the change feed, `offline.check`, the wipe rules, the screens | T13A, T03, T06A, T21A, T21B | 17 | none | `autobuild/specs/T21C/SPEC.md` |

Requirement ids per track: T21A `Q21.1` to `Q21.14`, T21B `Q21.15` to `Q21.29`, T21C `Q21.30` to
`Q21.60`. Numbers inside the block: T21B `2100` to `2109`; T21C keeps `2110` to `2119` free (it
adds no migration). No platform migration and no online step in this part.

Words used below.
- The **device copy** is T13A's sealed copy in the browser's IndexedDB (database `erp-device`).
- **Sealed** means encrypted with AES-GCM, as in part 13.
- The **device key** is T13A's key, derived by the server from the session and held in memory.
- The **offline key** is a second AES-GCM key, made on the device at enrolment, kept in IndexedDB
  as a non-extractable `CryptoKey` (the browser can use it but no script can read its bytes).
- A **grant** is the server's record that this user enrolled this device for offline use
  (`tenant.offline_devices`), with the tenant's consent and window.
- The **window** is how long the device may show its copy without a connection: at most
  `max_days` (1 to 13) after the last successful re-check.
- A **working set** is the records of one type that an enrolled device keeps whole for offline
  use (all the user may read, or only the user's own), newest first, up to a row limit.
- The **queue** is the list of changes (create, update, remove of a record) made on the device and
  not yet confirmed by the server.
- A **command** is one queued change with its id (`commandId`, part 3's repeat-safe key).
- **Overlay** is the queue's pending changes shown on top of server or stored rows, without
  changing them.
- **Replay** is sending the queue, one command at a time, when the connection is back.

## 1. What this part delivers, and what stays out

When a tenant allows it, a user turns on "Use this device offline" on a phone or laptop. From then
on the app keeps, besides T13A's copy of what the user has seen, the working sets the tenant
chose (for example "my visits", up to 500 rows), and keeps them fresh through the change feed
while online. Without a connection, or when the network does not answer within a few seconds,
the app starts and works from that copy for up to the tenant's window: pages, lists, records and
labels come from the device, a banner says the screen is offline and as of when. Creating,
editing and deleting records still works: each change is written first to a sealed queue on the
device, shown at once in every list and record, and sent through the ordinary record procedures
when the connection returns, each exactly once. A change that clashes with a colleague's change of
the same field, or that the server refuses, lands on a page "Changes not sent", where the user
keeps their value or takes the colleague's, sends again, or discards. Totals, search, the AI
chat, file uploads and every action that runs on the server need the connection and say so.
Signing out with unsent changes asks first. Everything is behind the feature key `offline.use`
(starts off) and the tenant's own consent.

**Stays out**, each with where it goes or why:
- Totals, charts and KPI figures offline: never stored (T13A, permissions §5.2); offline they say
  "needs a connection".
- Search, AI, file upload and download, CSV import and export, workflows and every action that the
  server runs (posting, approving, numbering a legal document): online only (decision 013: "a
  property of the law, not of the design").
- Running formula validation rules and computed fields on the device: the device runs the field
  checks the form already runs; rules and computed values are the server's when the command is
  sent (2.10).
- Unlocking the offline copy with a passkey (WebAuthn PRF): a later improvement once part 5 is
  merged and the browsers that matter support it; the tenant's consent and the window are the
  protection now (2.3).
- Sending queued changes from the service worker while no page is open (Background Sync): not
  in Safari or Firefox, and a clash needs a screen (2.9).
- A sync engine for whole record types (decision 013 rejected them); working sets are bounded by
  the tenant (2.7).
- Editing a refused change in a form from the "Changes not sent" page: the page offers send
  again, discard, and the values to copy (2.12).

## 2. Design decisions

**2.1 Three tracks, two of which start today.** The queue's logic (order, merging, sending again,
conflicts, local answers) is pure code over a storage interface and needs nothing that is not
merged: it is T21A. The server side of consent and devices (three tenant tables, procedures, the
admin settings page) touches no file of T13A, T03 or T06A: it is T21B. Everything that binds them
to the device copy, the change feed and the repeat-safe commands is T21C. **Rejected:** one track
(15 steps estimated; the outline is 36, and half of it would wait for three other tracks);
splitting T21C into "core" and "working sets" (both raise `DEVICE_DB_VERSION` in
`packages/runtime/src/device/format.ts`, both edit `RuntimeDataProvider.tsx`; they cannot be
built at the same time).

**2.2 What needs the change feed, and what does not.** The working sets stay fresh through
T06A's feed (`onFeed`), as the roadmap says. The copy is never trusted because of the feed: every
stored row passes a re-check through `getMany` of the caller's own store before it is shown
online again (`device.open` for T13A's entries, `offline.check` for working sets), because a
record can leave a user's reach without a change of rules or of the record (part 13, 2.5). So
T21C needs T06A for freshness only; a tenant without `changes.feed` gets its working sets
re-checked every 30 minutes and at each start instead (2.8).

**2.3 The offline key is made on the device and never leaves it.** Decision 013 says the unlock
key without a connection "weakens rule 2 and needs the tenant's explicit consent". **Choice:** at
enrolment the browser makes an AES-GCM 256 key with `crypto.subtle.generateKey(...,
extractable: false, ['encrypt','decrypt'])` and stores the `CryptoKey` object in the new store
`offline`. While online, each time `device.open` hands out the device key, the browser seals the
device key's text under the offline key (`wrap`). Offline, it opens `wrap` with the offline key
and reads T13A's entries with the device key as usual. The queue is sealed under the offline key
itself, so it outlives the session (2.10). **Reason:** a server-made offline key would also have
to sit on the device, so it adds nothing; a non-extractable key cannot be read out by a script
(it can be used by one, as the device key in memory can today). What protects a stolen device is
the device's own lock and disk encryption, the window (at most 13 days), and the wipe at the next
connection; the consent text says so plainly (7). **Rejected:** a PIN that derives the key (a
six-digit PIN falls to a search in seconds on a copied disk); a passkey's PRF output (part 5 not
merged, uneven browser support; listed as a later improvement); keeping the device key itself
in IndexedDB (it would make T13A's copy readable offline for every user, without consent).

**2.4 The tenant consents, the user enrols, the server keeps the list.** Offline use needs all
of: the feature key `offline.use` (staff, per plan or tenant); the tenant's setting
`offline_settings.allowed = true`, set by an admin with the grant `customize` after a consent
text; the user's roles inside `role_ids` (null: every member); T13A's feature `device.copy` and
device mode `device` (T13A 2.7, 2.8); not a support session and not a preview. The user then
enrols each device (`offline.enroll`), at most 10 active devices per user. **Reason:** decision
013's consent, kept as data the admin can change; the per-device enrolment makes the list of
devices that may hold data visible to the user and to admins (`manageMembers`), who can revoke
any of them. **Rejected:** offline for every device of an allowed tenant (nobody would know which
devices hold data).

**2.5 The window.** `offline_settings.max_days`, 1 to 13, default 3. A device may show its copy
without a connection until `until` = the time of the last successful re-check plus `max_days`.
After that, offline, it shows only the "no connection" page and the queue (2.12). The upper
bound 13 is the change feed's cursor life (part 6, 2.2) and stays inside the 14 days for which
the server remembers a command id (part 3, D6). **Clock guard:** the sealed stamp keeps the
largest device time seen (`seenAt`, written at most once a minute); a device clock more than 10
minutes behind it closes the window until the next re-check. **Rejected:** a server-signed expiry
(the device must judge it offline anyway; a signature proves nothing to code that the attacker
can change).

**2.6 What a re-check answers, and the grant states.** `offline.check` takes the device id and
up to 500 `{ typeId, id, version }` items (at most 20 types) and answers as `device.open` does
for its items (`same`, `changed` rows, absent ids dropped, `types` with digest and `offDevice`;
T13A 2.5, 2.6), plus the grant: `active` (with the new `until`), `revoked` (with its reason),
`not_eligible` (with the reason of 2.4) or `unknown`. A version `0` asks for the row (it is in
`changed` if readable), which is how the device reads given ids, since the API has no `getMany`
of its own. The check logic is one server function shared with `device.open`
(`packages/server/src/device/check.ts`, `checkItems`); T21C moves it there if T13A kept it inside
the procedure. **Reason:** one place decides what a stored row may show. **Rejected:** a
re-check by the feed alone (2.2).

**2.7 Working sets are tenant data, bounded, and simple to state.** Table
`tenant.offline_working_sets`, one row per record type: `filter` (an expression document, JSON,
or null for every record the user may read), `max_rows` (1 to 2,000); at most 20 types and 5,000
rows in all per tenant. The settings page offers two scopes, "every record the user can see" and
"records the user owns" (`{ v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var:
'user.id' } } }`); the procedure accepts any valid expression, so a later editor can write richer
ones. Order: newest change first (`updatedAt` descending), so the row limit keeps the newest.
The device downloads a working set through `records.list` (pages of 200, the user's own rights),
so nothing new reads records. **Reason:** decision 013's "choosing and bounding the working set
per user", with the filter evaluated by the server under the user's policy; the two scopes need
no builder (the builder's expression editor belongs to part 4, which rewrites
`packages/builder`). **Rejected:** a member on the record type in the configuration (a
configuration format change in part 4's files and a frozen clause, for a setting that is about
devices, not about the app's shape); whole types (unbounded).

**2.8 How working sets stay fresh.** Online and enrolled: (a) at each start, after `device.open`,
a full re-check of every working-set row with `offline.check` (slices of 500, one at a time, idle
time first); (b) every feed answer: ids of working-set types go to `offline.check` with their
stored versions (unknown ids with version 0; a returned row is kept only if it matches the filter
evaluated locally, and the newest `max_rows` are kept); `partial`, `all` or `reset` for a type
download that type again, at most once per 5 minutes per type; (c) without the feed, a full
re-check every 30 minutes; (d) a full download again every 24 hours, and at once when the type's
digest or the rule changed. On a data saver or a 2G connection (a) and (d) wait until the user
presses "Update now". **Reason:** freshness within one feed poll for the rows the feed names, and
correctness by the re-check for everything else.

**2.9 The page sends the queue, not the service worker.** One tab per profile replays: the one
that holds the Web Lock `erp.offline.<tenant id>:<user id>`; the others follow over the
`BroadcastChannel` of the same name (the pattern of T06A 2.7). The service worker keeps answering
navigations and never answers `/api` (the frozen expectation of `e2e/pwa/pwa.spec.ts`). Its one
change: a navigation falls back to the cached shell when the network has not answered within 4
seconds, so a weak connection starts the app as fast as no connection. **Reason:** a clash needs a
screen; Background Sync is not in Safari or Firefox; an API cache in the worker would be a second,
unsealed copy of record data. This corrects the build order's "the installed app starts handling
data requests" (section 11).

**2.10 Write first, then send: one path for every save of an enrolled device.** With an active
grant, `createRecord`, `updateRecord` and `removeRecord` of the runtime write the command to the
sealed queue first (one IndexedDB transaction), then send it at once if the connection is up.
Online, the promise resolves with the server's row and a refusal rejects as today, so the form
shows its own conflict and validation messages (the item is removed from the queue: the user is
looking at it). When the send gets no answer (no network, 20 seconds without an answer), the
promise resolves with the local row and the item stays queued. Without a grant, today's path (part
3's `useRecordChanges` with its command id) is unchanged. The form's own field checks run before
a change is queued, as today; formula rules and computed values are the server's when the command
is sent, and a refusal then lands on "Changes not sent". **Reason:** a change made a second
before the connection drops is not lost; one path is tested once. **Rejected:** queueing only
while offline (two paths, and a race at the moment the connection drops).

**2.11 Order, merging and the version a command is sent with.** Rules of the engine (T21A):
- Commands of one profile carry a sequence number and are sent in that order, one at a time.
- A new change to a record whose latest command is `pending` or `held` is merged into it: an
  update into a create (the create's values take the patch; a cleared field stays as `null`, so
  that the store gives it no default), an update
  into an update (patches merged, the first one's base kept), a remove into an update (the
  update becomes a remove with the update's base), a remove into a create (both disappear, nothing
  is sent). A change to a record with a pending remove is refused locally (the record is gone on
  the device).
- A change to a record whose command is sending, in conflict, refused or old is queued after it with
  `after` = that command's sequence number. When that command is applied, the later one's base
  becomes the version the server returned; when it is discarded, the later one takes its base;
  while it is in conflict, refused or old, the later one is `held`.
- A create whose values name the id of another queued create (a reference) waits for it; if that
  create is refused, it is `held` with the reason "depends on a change that was not sent".
- A command older than 13 days is not sent by itself: it waits in "needs attention" with the
  reason "too old to send safely" (the server forgets command ids after 14 days); the user sends
  it again (a new command id) or discards it.
- At most 1,000 commands and 5 MB sealed per profile; beyond, a save is refused locally with a
  message ("Too many changes waiting; connect to send them").

**2.12 What a send can end in.** The engine classifies each answer (`classify.ts`):

| Answer | Outcome | What happens |
| --- | --- | --- |
| the row (create, update), `{ id }` (remove) | `applied` | item removed; later items rebased; the row replaces the local one |
| no answer, network error, 5xx, time-out | `retry` | stays `pending`; next attempt after 5, 15, 30, 60, 120 s (±10 %), at once when the connection returns; same command id |
| `RATE_LIMITED`, `TENANT_READ_ONLY`, `TENANT_LOCKED`, `QUOTA_EXCEEDED` | `wait` | stays `pending` with the message; tried again after 60 s or at the next start |
| `CONFLICT` with `current` (and `fields` after part 3) | `conflict` | "needs attention": per field the user's and the colleague's value; later items of the record `held` |
| `CONFLICT` with `reason: 'referenced'`, `VALIDATION`, `FORBIDDEN`, `NOT_FOUND` | `refused` | "needs attention" with the reason and the field issues |
| `VALIDATION` `id_taken` on a create | `verify` | `records.get` of the id: it exists and `createdBy` is the user: applied; else refused |
| `UNAUTHENTICATED` | `auth` | replay stops; queue kept; the sign-in page; replay resumes after the same user signed in to the same tenant |
| `REFRESH_REQUIRED` | `refresh` | replay stops; the refresh prompt; the queue is read again by the new build |

A resolved conflict is sent as a new command (new id) with `expectedVersion` = `current.version`
and only the fields the user kept as theirs; "take theirs" on every field discards the item.
"Send again" of a refused item uses the same command id (a refused write left no claim, part 3
D6). Discarding asks once. **Reason:** the user decides every clash, nothing is silently
overwritten (rule 4 of decision 013), and nothing is applied twice.

**2.13 Reads while offline.** The four reads of the runtime answer, in this order: (1) the
in-memory cache, if it holds the query; (2) T13A's stored entry of the same query key; (3) for
`useRecords`, `useRecord` and `useLabels`, the type's working set: filtered with `evaluate` of
`@erp/records/expr` under the page's scope, sorted locally (nulls last, ties by id), cut to the
requested limit, with no next page; (4) otherwise the error `OFFLINE` (catalog text "Not
available offline"). `useTotals` answers only from the in-memory cache, else `OFFLINE`. Online,
reads go to the server as today, and on a network error a query falls back to (2) and (3) and
the connection becomes `offline`. The overlay of the queue is applied on top of every answer,
online or not, through TanStack Query's `select`, so the cache keeps only server answers and
T13A's `persistQueries` keeps writing only those. **Reason:** blocks see the same hooks and
states (`@erp/blocks` is not changed); a list that was never seen still shows what the working
set holds. **Rejected:** a new `source` member in `RecordsState` (a change to the blocks
contract for what the shell banner already says).

**2.14 The connection.** Three states, `online`, `weak`, `offline`, from the browser's online
and offline events, request failures (a network error means `offline` until a probe succeeds)
and slow answers (three answers in a row over 5 seconds mean `weak`). Probe: `GET /api/health`
every 15 seconds while offline, 60 seconds while the tab is hidden. TanStack Query's
`onlineManager` follows the state, and runtime queries of an enrolled device use
`networkMode: 'always'` so that their query functions can answer from the device. Polling stops
while offline. **Rejected:** trusting `navigator.onLine` alone (it says "online" on a captive
portal or a dead Wi-Fi).

**2.15 The start without a connection.** `startDevice()` (T13A) skips `device.open` when the
browser says offline and the grant opens the copy (without a usable grant it is asked all the same:
a browser may say offline although the server answers; keeper's repairs 4, K4R1); otherwise it
waits for it as T13A does (2 seconds). Then, when the answer
did not come and the profile holds an active grant whose window is open: `bootOffline` opens
`wrap`, reads the stored `me`, configuration and branding, seeds the query client (with
`updatedAt` now, so the router's loaders do not fetch), and renders with the offline banner.
`device.open` is then retried in the background on the probe's schedule; when it answers, the
app switches to online: T13A's `hydrate` replaces everything shown offline by the checked state,
dropped rows disappear, and `offline.check` renews the window and re-checks the working sets.
Offline with no usable grant, the app shows a "No connection" page instead of an error. The
router's `hasSession` and the auth loader use `ensureQueryData` while the boot is offline.

**2.16 Wipes.** T13A's rules stay; this part adds the stores `offline`, `queue`, `rows` and
`worksets` (section 3) and these rules:

| Trigger | T13A entries | Working sets (`rows`, `worksets`) | `wrap` | Queue | Grant and offline key |
| --- | --- | --- | --- | --- | --- |
| Sign-out (asks first when the queue is not empty) | wiped | wiped | wiped | wiped | wiped; `offline.deviceRevoke` (reason `user`) is called first, best effort |
| `UNAUTHENTICATED` | wiped (T13A) | wiped | wiped | **kept**, sent only after the same user signs in to the same tenant | kept |
| `offline.check`: `revoked` with reason `admin` | wiped | wiped | wiped | **wiped, not sent** | wiped |
| `offline.check`: `revoked` (`user`, `settings`), `not_eligible`, `unknown`; `NOT_FOUND` (feature gone) | wiped | wiped | wiped | sent first, then wiped | wiped after the queue is empty |
| `permissionsVersion` changed | T13A rule | wiped, downloaded again | kept | kept | kept |
| Another user or tenant signs in on this browser | T13A rule | wiped | wiped | kept 14 days after its profile's last re-check, then deleted at a start | same |
| Window ended, offline | kept, not shown | kept, not shown | kept | kept | kept |
| `DEVICE_FORMAT` changed (T13A) | wiped | wiped | wiped | **kept**: the queue has its own `QUEUE_FORMAT`, and every later build reads every earlier one | kept |

An admin revocation is published as a feed subject (`offline.device`, for the device's user), so
an online device re-checks within one poll. **Reason:** a revocation by an admin means "this
device is not to be trusted": nothing of it is sent. Every other end of offline use keeps the
user's work and sends it through the ordinary procedures, under the user's current rights.

**2.17 Who sends what.** Before any send the replayer checks that the signed-in session's
tenant and user (from `me`) equal the queue's profile; otherwise it sends nothing. Every
command goes through `records.create`, `records.update` or `records.remove` with its
`commandId`, under the session's own rights: a right removed while the device was offline
refuses the command (`FORBIDDEN`), a field that became hidden or read-only is refused or dropped
as permissions §4 says. No new write procedure exists. **Reason:** one write path, the frozen
rules of permissions §4 and records §6.8 to §6.11 hold unchanged.

**2.18 Weak connections help everyone with a grant, not only the offline ones.** Reads already
show T13A's copy first. On top: a send waits at most 20 seconds, a navigation at most 4 seconds
(2.9), and a read that has a stored answer shows it while the network is slow (T13A's
stale-while-revalidate). No change without a grant.

**2.19 The pages.**
- Admin: Settings, "Offline use" (`apps/client/src/views/settings/offline.tsx`, T21B): the consent
  text, allow or not, the window in days, the roles (all, or chosen), the working sets (record
  type, scope, row limit), and the list of enrolled devices with revoke (devices for members
  with `manageMembers`).
- User: the user menu's "This device offline" (`apps/client/src/views/settings/offline-device.tsx`,
  T21C): what is kept, for how long, turn on (enrol, and `navigator.storage.persist()`), turn off,
  "Update now", the size kept, my devices with revoke.
- Everyone with a grant: the status in the shell (`OfflineStatus`: online, weak, offline, the
  number of unsent changes, a link when some need attention) and the page "Changes not sent"
  at `/offline` (`ChangesView`).
The view components are T21A's (`packages/runtime/src/offline/`), mounted by T21C.

## 3. Data

### 3.1 Server (T21B): `packages/db/migrations/tenant/2100_offline.sql`

All three tables are in schema `tenant`, start their primary key with `tenant_id`, and get
`select tenant_fn.protect('tenant.<name>')`, a row factory in `packages/db/test/tenant-rows.ts`,
their grants in `packages/db/test/client-role.extras.json`, and Drizzle definitions in
`packages/db/src/schema/tenant.ts`.

`tenant.offline_settings`, one row per tenant; no row means "not allowed":

| Column | Type | Rule |
| --- | --- | --- |
| `tenant_id` | `uuid not null` | primary key |
| `allowed` | `boolean not null default false` | |
| `max_days` | `int not null default 3` | check `between 1 and 13` |
| `role_ids` | `uuid[]` | null: every member; else at most 100 ids |
| `consent_at` | `timestamptz` | set when `allowed` became true |
| `consent_by` | `uuid` | the user who allowed it |
| `updated_at` | `timestamptz not null default now()` | |
| `updated_by` | `uuid` | |

`tenant.offline_working_sets`:

| Column | Type | Rule |
| --- | --- | --- |
| `tenant_id` | `uuid not null` | primary key with `type_id` |
| `type_id` | `uuid not null` | a record type of the published schema when written |
| `filter` | `jsonb` | an expression document (`{ v: 1, root }`) or null |
| `max_rows` | `int not null default 500` | check `between 1 and 2000` |
| `updated_at` | `timestamptz not null default now()` | |
| `updated_by` | `uuid` | |

`tenant.offline_devices`:

| Column | Type | Rule |
| --- | --- | --- |
| `tenant_id` | `uuid not null` | primary key with `id` |
| `id` | `uuid not null` | `newId()` |
| `user_id` | `uuid not null` | |
| `label` | `text not null` | at most 80 characters, for example "Chrome on Android" |
| `created_at` | `timestamptz not null default now()` | |
| `last_check_at` | `timestamptz not null default now()` | written at most once a day |
| `revoked_at` | `timestamptz` | |
| `revoked_by` | `uuid` | null when revoked by the settings |
| `revoked_reason` | `text` | check in `('user','admin','settings')` or null |

Index `offline_devices_user_idx on (tenant_id, user_id) where revoked_at is null`. Grants to
`erp_client` on the three tables: `select, insert, update` (no delete: rows of devices are kept as
the tenant's record of which devices held data).

**Existing tenants.** Nothing is converted: no row means "not allowed", so no tenant changes until
an admin allows it. No online step. `tenant_fn.purge_tenant` reads the table list and clears the
three tables; its test gains them.

### 3.2 Browser (T21C): `erp-device` version 2

T21C raises `DEVICE_DB_VERSION` to 2 in `packages/runtime/src/device/format.ts`; the upgrade
from 1 keeps `profiles` and `entries` as they are and adds four stores. No field of T13A's rows
changes meaning (part 13, 10.1).

| Store | Key path | Row | Sealed under |
| --- | --- | --- | --- |
| `offline` | `profile` | `{ profile, deviceId, key: CryptoKey, wrap: Sealed \| null, stamp: Sealed, format: 1 }`; `stamp` opens to `{ checkedAt, until, maxDays, seenAt, permissionsVersion, configVersion }` | `wrap`, `stamp`: the offline key |
| `queue` | `['profile', 'seq']` | `{ profile, seq, format: QUEUE_FORMAT, sealed: Sealed }`; `sealed` opens to a `QueueItem` (section 4.1) | the offline key |
| `worksets` | `['profile', 'typeId']` | `{ profile, typeId, sealed: Sealed, bytes }`; opens to `{ digest, ruleDigest, downloadedAt, checkedAt, chunks: number, ids: { id, version, updatedAt, chunk }[] }` | the device key |
| `rows` | `['profile', 'typeId', 'chunk']` | `{ profile, typeId, chunk, sealed: Sealed, bytes }`; opens to `RecordRow[]` (at most 100, `offDevice` values removed) | the device key |

`QUEUE_FORMAT = 1`. Readable at rest: profile names, type ids, chunk and sequence numbers, the
device id (an id of `tenant.offline_devices`, not record data) and sizes. Record ids, values and
queued changes are sealed. Caps: working sets 50 MB per profile (`OFFLINE_ROWS_CAP_BYTES`); the
queue 5 MB and 1,000 items (`QUEUE_MAX_ITEMS`, `QUEUE_MAX_BYTES`); T13A's 25 MB for entries is
unchanged.

## 4. Server and API, client

Every new client procedure names the feature key `offline.use`, scope `tenant`, and, where part
1's `effect` exists in `ProcedureMeta` when the track starts, an effect (else the track that
merges second adds it). Grants are the ones `main` has when the track starts: `customize` for the
settings (the grant the custom-domain procedures carry, if part 4 renamed it), `manageMembers`
for other members' devices (the grant of the members procedures).

**Feature key** (T21B) `offline.use`: "Use the app without a connection: an enrolled device keeps
the tenant's working sets and the user's changes for a set number of days and sends the changes
when the connection returns; off unless granted".

### 4.1 T21A: the queue engine (`packages/runtime/src/offline/`, exported from `@erp/runtime`)

No storage, no network, no React state outside the two views. Tests in
`packages/runtime/test/offline/`.

- `types.ts`:
  `type QueueKind = 'create' | 'update' | 'remove'`;
  `type QueueState = 'pending' | 'sending' | 'held' | 'conflict' | 'refused' | 'old'`;
  `interface QueueItem { seq: number; commandId: string; kind: QueueKind; typeId: string;
  recordId: string; base: number | null; after: number | null; values: ValuesPatch |
  null; madeAt: string; tenantId: string; userId: string; state: QueueState; attempts: number;
  nextAttemptAt: string | null; problem: QueueProblem | null }`;
  `interface QueueProblem { code: string; message: string; fields?: string[]; reason?: string;
  issues?: { path: string; code: string; ruleId?: string }[]; current?: RecordRow | null; waitReason?: string }`;
  `type QueueChange = { kind: 'create'; typeId; recordId; values: ValuesPatch } | { kind: 'update';
  typeId; recordId; base: number; values: ValuesPatch } | { kind: 'remove'; typeId; recordId;
  base: number }`;
  `interface QueueStorage { load(): Promise<QueueItem[]>; write(put: QueueItem[], remove:
  number[]): Promise<void>; nextSeq(): Promise<number>; bytes(): Promise<number> }` (one call is
  one atomic write); `memoryQueueStorage()` for tests and for a device without a grant.
  `QUEUE_MAX_ITEMS = 1000`, `QUEUE_MAX_BYTES = 5 * 1024 * 1024`, `QUEUE_SEND_AFTER_DAYS = 13`.
- `queue.ts`: `createOfflineQueue({ storage, profile: { tenantId, userId }, newId, now }):
  Promise<OfflineQueue>` with `items()`, `subscribe(listener)`, `enqueue(change):
  Promise<QueueItem>` (the merge rules of 2.11; throws `QueueFullError` or
  `QueueRecordGoneError`), `next(now): QueueItem | null`, `markSending(seq)`,
  `settle(seq, outcome: SendOutcome)`, `resolveConflict(seq, keep: Record<string, 'mine' |
  'theirs'>)`, `discard(seq)`, `retry(seq)`, `pending(): PendingView`, `counts(): { waiting:
  number; attention: number }`, `reload()` (after another tab wrote). After a restart every item
  in `sending` is `pending` again (its command id makes a resend safe).
- `classify.ts`: `classify(error: unknown, item: QueueItem): SendOutcome` with
  `SendOutcome = { kind: 'applied'; row: RecordRow | null } | { kind: 'retry' } | { kind: 'wait';
  problem } | { kind: 'conflict'; problem } | { kind: 'refused'; problem } | { kind: 'verify' }
  | { kind: 'auth' } | { kind: 'refresh' }` (table of 2.12; it reads the error shapes of
  `packages/runtime/src/data/errors.ts` and the `data` of oRPC errors: `current`, `fields`,
  `reason`, `issues`).
- `replay.ts`: `createReplayer({ queue, send(item): Promise<RecordRow | null>, verifyCreate(item):
  Promise<boolean>, connection, now, timeoutMs = 20_000, onApplied(item, row), onAuth(),
  onRefresh() }): { start(): void; stop(): void; kick(): void }`: one command at a time, the
  back-off of 2.12, the time-out (an aborted send is `retry`).
- `connection.ts`: `createConnection({ probe(): Promise<boolean>, now, events?: Window })` with
  `state(): 'online' | 'weak' | 'offline'`, `subscribe`, `reportFailure(error)`,
  `reportAnswer(ms)`, `stop()` (2.14).
- `overlay.ts`: `PendingView` (per type: created rows, patches, removed ids, from the items in
  order); `overlayRecord(row, typeId, id, view)`, `overlayList(data: ListData, query:
  RecordsQuery, view, scope: Scope)` (creates enter a list only when the query's filter holds for
  them, placed as `insertRow` of `packages/runtime/src/data/optimistic.ts` places them; removed
  rows leave; patched rows change), `overlayLabels(labels, typeId, ids, view, labelFieldId)`.
- `local.ts`: `answerList(rows, query, scope): ListPage`, `answerRecord(rows, id)`,
  `answerLabels(rows, ids, labelFieldId)`, `compareRows(sort)` (2.13).
- `ChangesView.tsx`: props `{ queue: OfflineQueue; recordTypes: readonly ResolvedRecordType[];
  labelOf?(typeId, id): string | null }`. Two groups, "Needs attention" and "Waiting to be sent";
  per item the type's name, the record's label, the time it was made (the user's locale), the
  fields it changes; for a conflict, per field the user's value and the colleague's (`FieldValue`
  of `@erp/blocks`) with "Keep mine" and "Take theirs", then "Send"; for a refused or old item,
  the reason, "Send again", "Discard" (asks once), and the values. Keyboard and screen reader use
  as the settings pages; logical directions.
- `OfflineStatus.tsx`: props `{ connection, queue, onOpen(): void }`; one button in the shell with
  an `aria-live="polite"` text ("Offline", "Weak connection", "3 changes waiting", "1 change needs
  attention").
- Catalog namespace `offlineQueue` (all texts of the two views and the local errors).
- `packages/runtime/test/offline/model.test.ts`: a reference-model test with an own seeded
  generator (no new dependency): a fake server that applies the merge rule of part 3 (D5: an
  older base merges when no field clashes; a remove with an old base is refused) and remembers
  command ids, random sequences of local changes, sends, lost answers, time-outs, clashes made by a
  colleague, refusals and restarts; checked after each sequence: no command applied twice, no
  change lost or reordered for a record, the server's final rows equal the model's, every clash
  shown as a conflict. 2,000 sequences of up to 40 steps run in `pnpm test`.

### 4.2 T21B: settings and devices

**Contract** `packages/api-contract/src/contract/offline.ts`, added to `contract/index.ts`:

| Procedure | Grant, effect | Input | Output |
| --- | --- | --- | --- |
| `offline.settingsGet` | `customize`, read | none | `{ allowed, maxDays, roleIds: string[] \| null, consentAt: string \| null, workingSets: { typeId, filter: ExprDocument \| null, maxRows }[] }` |
| `offline.settingsSet` | `customize`, change | `{ allowed: boolean, maxDays: 1..13, roleIds: string[] \| null }` | as `settingsGet` |
| `offline.workingSetSet` | `customize`, change | `{ typeId, filter: ExprDocument \| null, maxRows: 1..2000 }` | `{ workingSets }` |
| `offline.workingSetRemove` | `customize`, change | `{ typeId }` | `{ workingSets }` |
| `offline.policy` | none, read | none | `{ eligible: boolean, reason: 'not_allowed' \| 'role' \| 'support' \| 'preview' \| null, maxDays, workingSets: { typeId, filter, maxRows }[] }` (only types the caller may read) |
| `offline.enroll` | none, change | `{ label: string (1..80) }` | `{ deviceId, until, maxDays }` |
| `offline.devices` | none, read | none | `{ devices: { id, label, createdAt, lastCheckAt, revokedAt, revokedReason }[] }` (the caller's) |
| `offline.devicesAll` | `manageMembers`, read | none | `{ devices: { id, userId, label, createdAt, lastCheckAt, revokedAt, revokedReason }[] }` (newest first, at most 500) |
| `offline.deviceRevoke` | none, change | `{ deviceId }` | `{ id, revokedAt }`; the caller's own device (reason `user`), or any device of the tenant with `manageMembers` (reason `admin` when not the caller's own); otherwise `NOT_FOUND` |

Refusals: `offline.enroll` gives `FORBIDDEN` with `data.reason` = the reason of `offline.policy`
when not eligible, and `VALIDATION` `too_many_devices` beyond 10 active devices of the user.
`offline.settingsSet`: `VALIDATION` `unknown_role` for an id that is not a role of the published
configuration. `offline.workingSetSet`: `VALIDATION` with path `typeId` `unknown_type` (not in the
published schema), path `filter` with the codes of `parseExpr` and of the expression check
against the type's schema view, `too_many_types` (more than 20), `too_many_rows` (the sum over
types above 5,000).

**Server** `packages/server/src/offline/`:
- `settings.ts`: `readSettings(ctx)`, `writeSettings(ctx, input)`, `setWorkingSet`,
  `removeWorkingSet`; every write is one `commitChange` (audit `offline.settings_set` with
  `{ before, after }`, `offline.working_set_set`, `offline.working_set_remove`; event
  `offline.settings_changed`). `allowed` turned false revokes every active device in the same
  change (`revoked_reason = 'settings'`).
- `eligibility.ts`: `offlineEligibility(ctx): Promise<{ eligible, reason }>` (2.4: settings,
  roles through the role ids the context loaded, support session, preview). T21C adds the
  device-copy conditions here.
- `devices.ts`: `enroll`, `listMine`, `listAll`, `revoke` (audit `offline.device_enroll`,
  `offline.device_revoke`; events `offline.device_enrolled`, `offline.device_revoked`).
- `packages/server/src/procedures/offline.ts`, added to `procedures/index.ts`.
- Isolation inputs `packages/server/test/isolation-inputs/offline.ts`.

**Admin page** `apps/client/src/views/settings/offline.tsx`, route `/settings/offline`, one line in
the settings menu (members with `customize`): the consent text (what is kept, for how long, that a
lost device's data is removed only when it connects again, that devices can be revoked), the
switch, the window, the roles, the working sets (type, scope "every record the user can see" or
"records the user owns", row limit), and the devices list with revoke for members with
`manageMembers`. Catalog namespace `offlineSettings`.

No job and no `outboxHandlers` entry.

### 4.3 T21C: offline use in the app

**Contract**: `offline.check` added to `contract/offline.ts`:

| Procedure | Effect | Input | Output |
| --- | --- | --- | --- |
| `offline.check` | read | `{ deviceId, items: { typeId, id, version: int >= 0 }[] }` (at most 500 items, 20 types) | `{ grant: { state: 'active' \| 'revoked' \| 'not_eligible' \| 'unknown', reason: string \| null, until: string \| null, maxDays: number }, permissionsVersion, configVersion, types: { typeId, digest, offDevice: string[] }[], same: { typeId, ids }[], changed: RecordRow[], checkedAt }` |

Rules: a grant that is not `active` checks no item (empty `same`, `changed`, `types`). The device
row is the caller's (tenant and user), else `unknown`. `active` gives `until = now + maxDays`; the
row's `last_check_at` is written through `commitChange` (audit `offline.device_seen`) only when it
is older than 24 hours and the tenant is not read-only. More than 500 items or 20 types:
`VALIDATION` `too_many_items`. `cache-control: no-store`.

**Server** changes: `packages/server/src/device/check.ts` with `checkItems(ctx, items, {
changedMax })` used by `device.open` (unchanged answers) and `offline.check`;
`packages/server/src/offline/check.ts`; `offlineEligibility` adds `device.copy` in
`ctx.features` and `deviceMode(ctx) === 'device'` (reason `device_memory`), and `offline.enroll`
refuses with it; `offline.deviceRevoke` with reason `admin` adds the event's `feed: { subject:
'offline.device', userId }` (T06A).

**Browser** `packages/runtime/src/offline/` (bindings; exported):
- `format.ts` changes of 3.2 in `packages/runtime/src/device/format.ts`; `idb-queue.ts`:
  `QueueStorage` over the `queue` store, sealing with the offline key.
- `grant.ts`: `enrollDevice(api, label)`, `loadGrant(profile)`, `saveStamp`, `wrapDeviceKey(key,
  raw)`, `unwrapDeviceKey(key)`, `windowOpen(stamp, now)` (2.5), `forgetGrant(profile)`.
- `workset.ts`: `createWorkingSets({ api, store, profile, policy, connection })` with `syncAll()`,
  `recheckAll()`, `onFeedAnswer(answer)`, `rows(typeId)`, `wipe()` (2.8).
- `boot-offline.ts`: `bootOffline(profile, now): Promise<DeviceBoot & { offline: true; checkedAt }
  | null>` (2.15); `bootDevice` of T13A gains the option `offline?: () => Promise<...>`.
- `binding.ts`: `startOffline({ api, client, me, connection })` creates the queue on IndexedDB,
  the replayer (lock and channel of 2.9; profile check of 2.17), the working sets, the feed
  listener, and returns `{ queue, connection, workingSets, stop() }`.
- `packages/runtime/src/data/queries.ts`: the read options take a `source` (2.13);
  `RuntimeDataProvider.tsx`: the `offline` option, the overlay `select`, `useRecordChanges`
  through the queue when a grant is active (2.10), the wipe of 2.16 on `permissionsVersion`;
  `cache.ts`: `networkMode: 'always'` and no polling while offline for an enrolled device.
- `apps/client/src/offline.ts`: `startOfflineApp()` called by `startDevice()`; the sign-out
  confirmation and order of 2.16 in `apps/client/src/api.ts`; `views/shell.tsx`: `OfflineStatus`
  and the banner; `views/offline/changes.tsx` at route `/offline` (lazy, mounts `ChangesView`);
  `views/offline/no-connection.tsx`; `views/settings/offline-device.tsx`, linked from the user
  menu; `router.tsx`: the routes and `ensureQueryData` while offline (2.15).
- `apps/client/src/pwa/sw.ts`: the 4-second navigation fallback (2.9).
- Catalog namespace `offline` (banner, status, device page, no-connection page, the `OFFLINE`
  error text, the sign-out question).

**Events.** `offline.settings_changed`, `offline.device_enrolled`, `offline.device_revoked` (T21B)
carry identifiers only; no handler is registered.

## 5. Isolation, sign-in and permissions

### 5.1 What changes

- T21B: three tenant tables and nine procedures; the tenant's consent decides whether record data
  may be shown without a server check. Sign-in does not change.
- T21C: record data of an enrolled device is shown without the re-check of permissions §5.3 while
  no answer of the server can be had, for at most the window; a second key on the device; queued
  writes are sent later under the user's rights at that time. The server's rules do not change:
  `offline.check` reads only through `getMany` of the caller's store, as `device.open` does.

### 5.2 Attack cases for K1 (`packages/server/test/isolation`) and the suites of each track

T21B (`packages/server/test/offline/*.test.ts`):
1. The three tables: the usual table cases (no read, insert, update or delete across tenants;
   `with check` refuses a row for another tenant).
2. `offline.deviceRevoke` with the id of another user's device without `manageMembers`, and with
   the id of a device of another tenant with `manageMembers`: `NOT_FOUND`, nothing written.
3. `offline.devices` lists only the caller's devices; `offline.devicesAll` without
   `manageMembers` is `FORBIDDEN`; with it, only the tenant's devices.
4. `offline.enroll` in a support session, in a preview request, with `allowed = false`, with a role
   outside `role_ids`: `FORBIDDEN` with the reason; no row.
5. `offline.workingSetSet` with a type id of another tenant's schema or of no type, with an
   expression that names an unknown field or a field of another type: `VALIDATION`.
6. `offline.policy` lists no working set of a type the caller may not read.
7. `offline.settingsSet` with `allowed = false` revokes every active device of the tenant and of
   no other tenant.
8. The settings procedures without `customize`: `FORBIDDEN`.

T21C (`packages/server/test/offline/check.test.ts`, `e2e/pwa/offline-*.spec.ts`):
1. `offline.check` with a device id of another user, of another tenant, or unknown: `unknown`, no
   item checked.
2. Items naming records of tenant B, or of the caller's tenant that the caller may not read: in
   neither `same` nor `changed`.
3. A field hidden after the row was stored: the type digest differs; `changed` rows lack it.
4. A revoked device, a tenant that disallowed offline use, a user whose role left `role_ids`, a
   tenant in device mode `memory`, a tenant without `device.copy`, a support session: no item
   checked, the grant state says why.
5. User A's queue on a browser where user B then signs in: nothing is sent; the server's audit
   holds no record change by B carrying A's command ids.
6. A queue made in tenant A is never sent under a session of tenant B.
7. An admin revokes the device while it is online: within one feed poll the raw IndexedDB holds no
   record data and no queue item; none of its queued commands reached the server.
8. The window: with the browser's clock moved past `until` (Playwright's `page.clock`), offline,
   no record value is on screen; with the clock set back more than 10 minutes behind `seenAt`,
   likewise.
9. At rest: after a visit, working sets and queued changes, no marker string of the seeded data
   or of the typed values in any stored value of any store (`entries`, `rows`, `worksets`,
   `queue`, `offline`).
10. `UNAUTHENTICATED` with a queue: the copy and working sets are wiped, the queue stays sealed and
    is sent after the same user signs in again, once.
11. Sign-out with a waiting queue asks; after confirming, every store is empty and the device row
    is revoked (reason `user`).
12. A queued update of a record whose update right was removed while offline: `FORBIDDEN`, shown
    as refused, nothing written; a queued value of a field that became read-only is refused as
    permissions §4 says.
13. A queued create sent twice (answer lost, then resent): one record, one audit row.

### 5.3 The permission matrix (K2)

New procedure grants: `offline.settingsGet`, `offline.settingsSet`, `offline.workingSetSet`,
`offline.workingSetRemove` (`customize`); `offline.devicesAll` (`manageMembers`);
`offline.deviceRevoke` (own device, or `manageMembers`); `offline.policy`, `offline.enroll`,
`offline.devices`, `offline.check` (every member; content by policy). Each gets its rows where the
matrix of procedure grants lives on `main` at the track's start (part 4 adds that file); record
rights do not change, so no case of `packages/permissions/test/matrix` is added.

### 5.4 What the independent reviewer examines

- T21B: the grants of `2100`; that eligibility is computed from the server's own session (support,
  preview) and roles, never from input; the revocation by settings; the cross-user and
  cross-tenant paths of revoke and the lists.
- T21C: that the offline key is non-extractable, never sent, never logged (`scrubError`); the
  window and the clock guard; that offline answers only ever come from this profile's stores; the
  wipe table of 2.16 trigger by trigger; that the replayer checks tenant and user before every
  send and sends only through `records.*` with the session's rights; that a revocation by an
  admin sends nothing; `offline.check` against `device.open` (same rules); the at-rest test; the
  new permissions clause.

## 6. Frozen contract clauses changed

| Track | File | Clause | New wording | Why |
| --- | --- | --- | --- | --- |
| T21C | `docs/contracts/permissions.md` | §5.N, new, after the last clause of §5 on `main` when the step starts (parts 3 and 13 add §5.3 and §5.4) | "**5.N** Showing a device copy without a connection (V1). Where the tenant allows offline use and the user enrolled the device (`tenant.offline_devices`), the browser may show rows of its device copy and of its working sets without the re-check of the device-copy clause only while no answer of the server can be had, and only until the time of the last successful re-check of that device (`device.open` or `offline.check`) plus the tenant's `max_days` (1 to 13). A screen shown this way says that it is offline and since when. When the server answers again, every stored row passes that re-check before it is shown again. Working-set rows are downloaded through `records.list` and re-checked through `offline.check`, which applies the rules of `device.open`. Changes made offline are sent through `records.create`, `records.update` and `records.remove` under the rights of the user at the time they are sent. A device revoked by an admin sends none of its queued changes and is emptied at its next answer. Totals and fields with a tag are never stored, offline or not." | 2.5, 2.13, 2.16, 2.17 |

It has a `- CONTRACT` line in `docs/DECISIONS.md` and the review report of its step. If T13A's or
T03's subsection is merged after this one, the file gets a merge line (part 0).

Not changed: `docs/contracts/records.md` §6.9 and §6.11 (the audit of 7 December 2026 listed them
for V1; part 3 already rewrites them, and this part adds no store behaviour); the hooks of
`@erp/blocks` and `packages/blocks/test/contract/hooks.test.tsx` (2.13); `docs/contracts/tenancy.md`
(no write path change); `e2e/pwa/pwa.spec.ts` (the worker still never answers `/api`). If a step
finds that another frozen test fails, it stops and reports.

## 7. What people using the app notice, and how it is kept small

- **At the release: nothing.** `offline.use` is in no plan. The service worker of the new build
  takes over at the next load, as with every release; it now falls back to the installed copy of
  the app after 4 seconds without an answer on a navigation, which only makes slow starts faster.
  No refresh is forced (`MIN_CLIENT_BUILD` is not set).
- **When staff switch the key on for a tenant:** its admins see Settings, "Offline use", off. To
  allow it they read and accept a text: data stays readable on enrolled devices without a
  connection for up to the chosen number of days; a lost device is emptied only when it connects
  again; devices can be revoked; the device's own screen lock protects it meanwhile.
- **Users of an allowed tenant** see "This device offline" in their menu and choose per device.
  The first update downloads the working sets (a few seconds for hundreds of rows), in idle time.
- **Without a connection:** the app opens on the device's copy with a banner "Offline, data as of
  <time>". Lists and records the user saw, and the working sets, are there; totals, search and the
  chat say "needs a connection". Saves work and show at once; the status says how many wait.
- **When the connection returns:** changes are sent within seconds. A clash with a colleague's
  change of the same field, or a refusal, shows in the status and on "Changes not sent"; nothing
  is overwritten without the user's choice.
- **Sign-out** with waiting changes asks first.
- Kept small: the bindings load at start only for a profile with a grant (lazy otherwise); the
  views are lazy chunks; the shell grows by at most 10 KB compressed (K6).

## 8. Stand-ins and lines for `docs/HUMAN_TODO.md`

No vendor and no account: nothing is stood in. Browser facts written from memory, which each
step's builder checks in the vendor's documentation if it can be reached (else keeps the choice
and adds the line below): a non-extractable `CryptoKey` can be stored in IndexedDB in Chromium,
Firefox and Safari (MDN, "CryptoKey", structured clone); `navigator.storage.persist()` and Safari's
rule that removes a site's script-written storage after a period without use, from which apps
added to the home screen are exempt (WebKit's storage policy); Web Locks and `BroadcastChannel` in
the same browsers (T06A relies on them too).

Lines for `docs/HUMAN_TODO.md` (T21C):
- "Offline use on real phones: on an iPhone (Safari, app added to the home screen) and an Android
  phone (Chrome, installed), enrol, use the app, switch to airplane mode, close and reopen the
  app the next day, make three changes, reconnect. Expected: the last screen appears offline, the
  three changes are sent once. The build machine tests this in Chromium only."
- "If Safari's storage rules cleared a copy in that test, note it: the device page then tells the
  user that the browser may clear offline data (`navigator.storage.persisted()` false)."

## 9. Tests and measurements

| Suite or KPI | Track | Command | Target |
| --- | --- | --- | --- |
| The engine's unit tests and the reference-model test | T21A | `pnpm test packages/runtime/test/offline` | 0 divergences in 2,000 sequences |
| The views (rendered with `react-dom` in `happy-dom` as the other runtime tests: roles, names, keyboard) | T21A | `pnpm test packages/runtime/test/offline/views` | pass; the accessibility scan of the mounted pages is T21C's (`pnpm test:a11y`) |
| K1 | T21B, T21C | `pnpm kpi:k1 --gate` | 0 leaks; 3 more tenant tables (T21B), 9 + 1 more tenant procedures, all covered; the cases of 5.2 |
| K2 | T21B, T21C | `pnpm kpi:k2 --gate` | 100 % |
| K4 | T21B | `pnpm kpi:k4 --gate` | 0 failed of at least 5,000 |
| KV1 offline start | T21C | `pnpm kpi:offline --gate` | network off: last screen (a list of 50 rows) p95 at most 1,500 ms, 15 runs, production build |
| KV2 exactly once | T21C | `pnpm kpi:offline --gate` | 300 changes made offline (100 creates, 150 updates, 50 removes) while a colleague changes 30 of the same records (10 on the same field): 0 lost, 0 applied twice (one audit row per command id), exactly the 10 same-field clashes shown as conflicts, all sent within 60 s of the reconnect |
| KV3 nothing at rest, wipes, window | T21C | `pnpm test:pwa` (`e2e/pwa/offline-*.spec.ts`) | 0 marker strings; 100 % of the cases of 5.2 (T21C 5 to 13) |
| KV4 `offline.check` | T21C | `pnpm kpi:offline --gate` | p95 at most 300 ms for 500 items over 10 types (50 calls) |
| KV5 working sets | T21C | `pnpm kpi:offline --gate` | 2,000 rows of one type downloaded and sealed in at most 15 s; a colleague's change of a working-set row stored within 20 s with the feed on |
| K6 | T21C | `pnpm kpi:k6` | at target; shell growth at most 10 KB compressed |
| KA, KB | all | `pnpm test:e2e`, `pnpm test:a11y` | 100 % pass, none skipped; 0 serious or critical (the three new pages scanned) |
| K3, K5, K7 | all | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k7` | not worse than `autobuild/kpi.json` at the start |

`tools/kpi/offline.mjs` (`pnpm kpi:offline`, suite `kpi:offline` in `tools/accept/suites.json`)
runs `e2e/perf/offline.spec.ts` under `playwright.perf.config.ts` (production build) and
`packages/server/test/offline/check-timing.ts`, writes the four readings to `autobuild/kpi.json`
and `docs/KPI_LOG.md`, and with `--gate` exits 1 on a miss. The offline browser cases live under
`e2e/pwa/` because only the production build has the service worker; `pnpm test:pwa` is not run
by GitHub (job `e2e` runs `pnpm test:e2e`), so each track's acceptance runs it.

Acceptance commands: T21A `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`;
T21B the same plus `kpi:k1,kpi:k2,kpi:k4`; T21C the same plus `test:pwa,kpi:k1,kpi:k2,kpi:offline`.

## 10. Interfaces other parts rely on, and assumptions

### 10.1 For TF14 (languages, part 34)

- Catalog namespaces added, all English: `offlineQueue` (T21A: the two views, local errors),
  `offlineSettings` (T21B: the admin page, the consent text), `offline` (T21C: banner, status,
  device page, no-connection page, the `OFFLINE` error, the sign-out question). Plurals use the
  catalog's `_one` and `_other` keys. No email text, no text on the server.
- Times shown in these pages ("data as of", "made at") use `Intl.DateTimeFormat` with the
  language the app runs in, as every other date of the runtime; directions are logical.
- No configured label is added (working sets name record types by their existing labels).

### 10.2 For later parts

No later part builds on offline use. For any that wants to:
- Only `records.create`, `records.update` and `records.remove` are queued. A later write that
  should work offline adds a `QueueKind`, a sender in `binding.ts`, a branch in `classify.ts` and a
  command id on its procedure; anything else (actions, posting, approvals, numbering) stays online
  and fails offline with the `OFFLINE` error.
- A later part that adds a store to `erp-device` raises `DEVICE_DB_VERSION` again, keeps every
  store, and never changes `QUEUE_FORMAT`'s meaning: a new queue format comes with a reader for
  every earlier one.
- `offline.check` is the way to read given record ids with versions from the browser; it answers
  only for an enrolled device.

### 10.3 Assumed of parts not built

- T13A: database `erp-device` version 1 and its rows (part 13, section 3), `DEVICE_DB_VERSION`,
  `DEVICE_FORMAT`, `seal`, `unseal`, `importDeviceKey`, `openDeviceStore`, `DeviceStore.wipe`,
  `wipeAllDeviceCopies`, `persistQueries`, `bootDevice` and `DeviceBoot.hydrate`, `attach`, `wipe`,
  `startDevice()` in `apps/client/src/device.ts`, `device.open` and its checking code,
  `typeDigest`, `offDeviceFields`, `deviceMode(ctx)`, the feature `device.copy`, the device key as
  base64url text in `device.open`'s answer (part 13, 4.1, 10.1).
- T03: `commandId` on `records.create`, `records.update`, `records.remove`; the merge of an older
  `expectedVersion` when no field clashes; `CONFLICT` data with `current` and `fields`, and
  `reason: 'referenced'`; a repeated command answered from `command_log`; command ids kept 14 days;
  `useRecordChanges` with its command id per user action (part 3, D5, D6, 4.4, 4.9).
- T06A: `changes.since`, `onFeed(listener)` in `packages/runtime/src/data/feed.ts`, the event
  member `feed: { subject, userId? }`, `useFeedSubject`, the Web Lock and channel pattern (part 6,
  2.7, 4.1, 10.2).
- T01A: `effect` in `ProcedureMeta`, `TENANT_READ_ONLY`. T04: the grant names and the matrix of
  procedure grants; `ResolvedRecordType` keeps `labelFieldId`. T06C: `RATE_LIMITED`,
  `QUOTA_EXCEEDED` (the engine classifies them as `wait` whether or not they exist yet).
If an assumption does not hold when a step starts, the step stops and reports; it does not rebuild
the other track's interface. Where a name on `main` differs, the code on `main` is right and the
planner maps the name.

### 10.4 Shared files

| File | Tracks of this part (others) | What |
| --- | --- | --- |
| `packages/config/src/features.ts` | T21B (most tracks) | one key |
| `packages/api-contract/src/contract/index.ts`, `packages/server/src/procedures/index.ts` | T21B (many) | one group |
| `packages/api-contract/src/contract/offline.ts`, `packages/server/src/procedures/offline.ts`, `packages/server/src/offline/eligibility.ts` | T21B creates, T21C adds | sequential |
| `packages/db/src/schema/tenant.ts`, `packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json` | T21B (many) | tables |
| `packages/runtime/src/index.ts` | T21A, T21C (T13A, T06A) | exports |
| `packages/runtime/src/data/RuntimeDataProvider.tsx`, `queries.ts`, `cache.ts` | T21C (T13A, T06A, T03, T13D, T13B) | the offline option, overlay, queue path |
| `packages/runtime/src/device/*` | T21C (T13A) | version 2, offline boot, wipes |
| `apps/client/src/api.ts`, `main.tsx`, `device.ts`, `router.tsx`, `views/shell.tsx` | T21B (router, settings menu), T21C (T13A, T04, T05, T06A, T07A) | routes, sign-out, status |
| `apps/client/src/pwa/sw.ts` | T21C (T07A: push) | navigation fall-back |
| `packages/i18n/locales/en.json` | T21A, T21B, T21C (all) | three new namespaces at the end of the file: keep both sides on a merge |
| `docs/contracts/permissions.md` | T21C (T03, T13A, T13D, T06A) | a new subsection |
| `tools/accept/suites.json`, `package.json` scripts | T21C (all) | own entries |
| `docs/ARCHITECTURE.md`, `HOWTO.md`, `RUNBOOK.md`, `HUMAN_TODO.md`, `THREAT_MODEL.md`, `DECISIONS.md`, `BUILD_REPORT.md`, `KPI_LOG.md` | all | added lines only |

T21A and T21B share only `en.json`, `packages/runtime/src/index.ts` (T21A only) and the shared
documents; they run side by side and beside T13A, T03 and T06A.

## 11. Corrections

To `autobuild/tracks.json`:
- **T21** is replaced by three tracks:
  - **T21A** "Offline queue engine": part 21, groups "V1: queue, replay, conflicts, local
    answers", needs `[]`, 11 steps, state `prepared`, branch `claude/final-build-t21a`.
  - **T21B** "Offline settings and device grants": part 21, groups "V1: consent, working sets,
    devices", needs `[]`, 8 steps, state `prepared`, branch `claude/final-build-t21b`.
  - **T21C** "Offline use in the app": part 21, groups "V1: offline key, offline start, sync,
    replay", needs `["T13A", "T03", "T06A", "T21A", "T21B"]`, 17 steps, state `prepared`,
    branch `claude/final-build-t21c`.
- Total for part 21: 36 steps (estimate 15). The roadmap's 6.5 / 5.0 thousand lines is about
  right for code; tests are about 6 thousand (the reference model and the offline browser cases).
- **TF14**: nothing of part 21 is needed. If the chain wants the first Arabic catalogue to cover
  the offline texts, it adds `"T21C"` (which brings T21A and T21B) to TF14's needs.

To `docs/plan/BUILD_ORDER.md`:
- Part 21's row in "What interrupts people": "A refresh prompt; the installed app starts handling
  data requests" is wrong. Nothing happens at the release; the service worker still never answers
  `/api` (2.9); the new worker takes over at the next load like every release. Suggested row:
  "Nothing at the release; once a tenant allows offline use, users who enrol a device can work
  without a connection; signing out with unsent changes asks first."
- Part 21 needs F1, F17, S3 (right), and the work splits so that about half of it does not wait.

To `docs/plan/ROADMAP.md`, V1: the sync engine is "fed by the change feed" for freshness and
re-checked through `getMany` (`offline.check`) for correctness; the working set is a per-type rule
of the tenant (every readable record, or the user's own; a row limit), not a per-user choice; the
unlock key without a connection is made on the device and needs the tenant's consent and the
user's enrolment.

To `autobuild/audit/code-facts-and-contracts.md`, row V1: "records §6.9, §6.11; blocks hooks" are
not changed by V1 (part 3 changes §6.9 and §6.11; the hooks stay); "permissions §5.2" is not
changed either: a new subsection is added (section 6). "The worker must start handling `/api`" is
not needed (2.9).

To decision record 013 (for whoever next edits it): the offline key is generated on the device,
non-extractable, never sent; consent is `offline_settings.allowed` by an admin with `customize`;
the window is at most 13 days; the queue is sent by the page (one tab per profile), not the
service worker; every save of an enrolled device is written to the queue first; a revocation by
an admin discards the queue.

To parts 3 and 13 (for the chain session): both designs add a "new §5.3" to
`docs/contracts/permissions.md` (part 3: file bytes; part 13: device copies). Whichever merges
second takes the next number; this part's clause takes the next free number at its step.

Not settled, and what was chosen:
- The window's default (3 days) and maximum (13): the default is the designer's; the maximum
  follows the feed cursor and the command-id memory.
- Working-set scopes beyond "all" and "mine": left to a later editor; the procedure already takes
  any expression.
- A passkey unlock of the offline key: out of scope now (2.3), listed for later.
