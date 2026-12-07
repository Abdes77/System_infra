# 013. How the app keeps data on the device and in step with the server

**Status (7 December 2026): Holds, with changes.** The principle is built: blocks never fetch data themselves; they declare needs and get data through the hooks of `@erp/blocks`, which `@erp/runtime` implements, and the server applies permissions before anything leaves it (R41; `docs/ARCHITECTURE.md` section 9). Only the first step of the mechanism is built: an in-memory TanStack Query cache, with nothing saved on the device; visible lists and records polled every 30 seconds and on window focus (R24); creates and updates shown at once and rolled back if the server refuses; the cache cleared on sign-out, tenant switch and a changed `permissionsVersion`, which the client reads from `me.get` every 30 seconds. A save based on a stale version is refused with a conflict (R23), not merged field by field; the field-by-field merge is roadmap group F1. The package is `packages/runtime`, with the client in `apps/client/src/api.ts`, not `packages/data-client`. Roadmap groups: the change feed and one poller shared by all tabs, after which a colleague's change appears within about 15 seconds instead of 30 (S3; `docs/REQUIREMENTS.md` section 14, D3), repeat-safe saves (F1), the encrypted device copy and configuration cached by release (F17), offline use (V1).

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** hard for the principle (blocks never fetch data themselves; all writes are named, repeat-safe commands); medium for the mechanism behind it, which is hidden inside one package and can be replaced.
- **Covers:** `docs/REQUIREMENTS.md` section 8 (feels instant, live data, offline use in v2); local data cache, prefetching, optimistic updates, how and how often data refreshes; the path to offline use in v2.

## In plain language

To feel instant, the app keeps a copy of what the user has already seen on the device and shows it immediately, then quietly checks with the server for anything newer. Every few seconds it asks the server one cheap question: "what changed since I last asked?" and refreshes only those items. When the user saves something, the screen updates at once and the server confirms in the background; if the server refuses, the change is undone and the user is told why.

Five rules keep this safe:

1. The device only ever holds what the server already sent **to that user**. The server applies permissions before anything leaves it.
2. What is saved on the device is locked with a key that only the server hands out, per sign-in. Without a valid session the saved copy cannot be read, and the most sensitive fields are never saved at all.
3. If the user's permissions change, the local copy is thrown away and rebuilt.
4. Two people editing the same record never overwrite each other silently. In the MVP the second save is refused with a conflict; this record planned to merge changes to different fields and show only a real clash.
5. Large lists are never copied whole to the device. The device holds the pages the user looked at; filtering, sorting and totals for big data happen on the server.

## Options considered (facts checked 5 December 2026)

| Option | Finding | Verdict |
| --- | --- | --- |
| **A. No local copy; fetch on every screen** | Simplest and always correct, but every navigation waits on the network. Fails the "feels instant" requirement. | Rejected |
| **B. A cache of server answers (TanStack Query), saved on the device, refreshed by a change feed, with instant ("optimistic") writes sent as commands** | Mainstream, no extra server component, permission logic stays in one place on the server. Needs care in a few hundred lines of our own code, concentrated in one package. | **Chosen** |
| **C. A sync engine: Zero** | Generally available since March 2026 (v1.12). Needs PostgreSQL logical replication, a direct database connection and a separately hosted cache service with a persistent disk; managed hosting from $300/month with no EU region stated. https://zero.rocicorp.dev/docs/status | Rejected for v1 |
| **C. A sync engine: Electric** | Syncs reads only; writes are still the developer's job. Row and column access is decided by a proxy the developer writes. A separate service per database; the managed cloud allows at most 200 databases below an Enterprise contract. https://electric.ax/pricing | Rejected for v1 |
| **C. A sync engine: PowerSync** | Reads the database with a role that bypasses row-level security; access rules must be re-written in its own configuration. The replication connection stops a Neon database from scaling to zero. Priced by simultaneously connected devices. https://www.powersync.com/pricing | Rejected for v1 |
| **D. TanStack DB** (a client-side store with live queries that works over a normal API) | Promising and compatible with option B, but only at release-candidate stage (1.0.0-rc, 2 December 2026) with large breaking changes between versions. https://tanstack.com/db/latest/docs/overview | Not yet; candidate to adopt inside option B later |

Why the sync engines lose, in one sentence each:

- **Permissions would exist twice.** This platform's row and field rules are tenant-defined, written in the formula language and applied to fields inside JSONB documents (decisions 007 and 012). Every sync engine needs those rules re-expressed in its own rule format over tables and columns. A second copy of the permission logic is the most likely place for a data leak, and field-level hiding inside a document cannot be expressed as "these columns".
- **They need a replication slot and an always-running service per database**, which conflicts with cheap, idle dedicated databases (decision 005) and adds an operated component to every cell.
- **They sync data sets, and ERP data sets are too large to sync.** The hard part here is deciding what *not* to hold on the device.

## Decision

### One package owns the problem

`packages/data-client` is the only code in the browser that talks to the API (built as the data hooks of `packages/runtime` and the client in `apps/client/src/api.ts`; Status above). Blocks declare what data they need (decision 010); the runtime hands those declarations to `data-client`. Because no block fetches or caches anything itself, the mechanism described below can be replaced later (by TanStack DB, or by a sync engine for selected record types) without touching a single block.

### Start of a session

One `bootstrap` call returns: who the user is, their capabilities, the compiled configuration release for their app profile (navigation, pages, record-type metadata, translations; trimmed to what their roles may see, decision 012), the key that unlocks the saved copy on this device, and two counters explained below. Configuration releases never change once published, so they are stored on the device by release number and reused in later sessions. Budget for a cold start on a normal connection: under 2.5 seconds. For a returning user the app's frame appears from the device at once, and the last-seen screen follows as soon as `bootstrap` has answered (one short round trip, budget 300 ms), because the saved data cannot be unlocked before the server has confirmed the session.

### The local copy

- **In memory:** records by type and identifier (with their version number and exactly the fields the server returned for this user), and list results as ordered lists of identifiers with the query that produced them.
- **On the device** (IndexedDB, the browser's built-in database): the same, so that the next session starts warm. One store per user and tenant; each hostname has its own storage by browser design. A size cap with least-recently-used eviction.
- **Encrypted on the device.** The saved copy is encrypted with a key issued by the server for this session and held only in the running app's memory. When the session ends or is revoked the server stops handing out the key, and what remains on the disk is unreadable. A new sign-in gets a new key and starts a fresh store.
- **Never saved to the device:** fields carrying a classification tag (`personal`, `financial`, `secret` or tenant-defined; decision 012). They are held in memory while a screen shows them and fetched again next time.
- **Wiped** on sign-out, on a change of user, when the user's permissions change, and when a published configuration change touches anything permission-related (roles, field rules, classifications). A tenant can switch off on-device storage entirely for shared or high-security environments; the app then keeps the copy in memory only.

### Navigation that does not wait

- Show what is held locally at once; re-check in the background ("stale-while-revalidate"). Two exceptions: an item that the change feed has reported as changed is **not** shown from the local copy; it is fetched first. And when the server answers "not found" for an item (deleted, or no longer within the user's reach), it is removed from the device immediately.
- **Prefetch:** after bootstrap, during idle time, load the data for the user's home page and main menu targets; on pointer hover or touch start, load the target page's data. All of a page's block needs travel as one batched request.
- Small reference sets that every screen uses (currencies, stages, users, pick-lists of up to about 2,000 rows) are held whole and filtered locally. A record type is marked `cache: full` or `cache: windowed` in its metadata.

### Large data

Lists are *windowed*: the screen draws only the rows in view and requests pages of 50 to 100 rows using keyset pagination (decision 008). Filtering, sorting, searching and totals run on the server. The device keeps the pages the user visited, up to the size cap. No screen ever needs "all rows" on the device.

### Staying fresh: the change feed

- Every write to a record also writes one small row to a `change_log` table in the same database transaction: tenant, record type, record identifier, kind of change, new version, transaction number. **No field values.**
- The client asks `GET /changes?since=<cursor>` on a timer: every 15 seconds while the tab is visible and the user is active, every 60 seconds when visible but idle, never while hidden, and immediately on returning to the tab or regaining a connection. Errors back off.
- The answer lists what changed, filtered to record types the user may read. The client re-reads anything currently on screen through the normal, permission-checked API and marks the rest stale. Typical delay before a colleague's change appears: under 15 seconds.
- **The answer is kept small, however much changed.** Changes are grouped by record type. Up to 200 changed identifiers per type are listed; beyond that the answer says only "many changes in this type", and the client marks that type's lists stale instead of re-reading record by record. So an import of 100,000 rows costs each open app a handful of list refreshes, not 100,000 reads.
- **Refreshes are rate-limited on the client.** A visible list re-reads at most once every 15 seconds; totals, charts and KPI figures at most once every 60 seconds. Identical totals asked by many users are answered from a short server-side memory (at most 60 seconds) keyed by tenant, query and permission scope, so a busy tenant's dashboard is computed once a minute, not once per viewer.
- Three technical details that matter for correctness and cost. (1) Transactions can finish in a different order than they started, so the cursor is based on PostgreSQL's transaction snapshot (`xid8` with `pg_snapshot_xmin`), which guarantees no change is ever skipped (https://event-driven.io/en/ordering_in_postgres_outbox/). (2) Each API process asks the database once a second for the latest change position of every tenant with recent activity and keeps the answer in memory, so the usual reply, "nothing changed", costs no database query of its own. (3) The cursor also names the database it came from and a restart counter; after a tenant move or a restore the old cursor is refused and the app re-validates what it holds.
- **A slow write must not hold everyone up.** The no-skip guarantee in (1) has a price: one long-running write transaction delays the feed for every tenant in the same database until it finishes. So transactions are capped: 5 seconds for interactive requests, 30 seconds for background work, 10 seconds idle; imports and bulk updates run in batches of at most 1,000 rows per transaction; and no transaction may wait on an outside service (decision 006). A monitor alerts on any transaction older than 30 seconds.
- The feed is kept for 14 days. A device that has been away longer simply re-validates what it holds.
- Several tabs share one poller and one cache through the browser's built-in cross-tab messaging.
- **Upgrade path:** replace the timer with one held-open connection (server-sent events) per device. The feed, cursor and client logic stay the same. Triggers: edge request charges become material (`docs/plan/COSTS.md`), or users need changes to appear within a second or two.

### Saving: instant on screen, confirmed by the server

- Every write is a **named command** (create record, update fields, delete, run action) carrying a client-generated identifier (a time-ordered UUID) and an idempotency key, so sending it twice has the same effect as sending it once.
- The screen applies the command to the local copy immediately. When the server answers, the local record is replaced by the server's version, which includes computed fields and the number assigned. If the server refuses (validation, permission, clash), the local change is rolled back and the user sees the reason next to the field.
- **Not optimistic, by design:** posting a financial document, approving, anything that takes a legal number or touches a locked period. These show "working…" and wait for the server, because only the server can know the outcome.

### Two people, one record

Every record has a `version` number. An update says which version it was based on. In the MVP, if someone else saved in between, the second save is refused with a conflict reply that carries the current record (R23). This record planned more: an update also says which fields it changes; if someone else changed *different* fields, the server merges the two, and only a change to the *same* field is refused, with both values shown for the user to choose. That merge is not built; it is roadmap group F1. Nothing is silently overwritten, and every version is to be kept in history (decision 007; F1).

### Permissions or configuration change in the middle of a session

- Each user in each tenant has a **permissions counter** (`authz_epoch`) that increases whenever their roles, a role's definition, or their org-unit membership changes. Each tenant has a **configuration counter** (`config_epoch`) that increases at every publish or rollback.
- Every API response and every change-feed answer carries both. If the permissions counter moved, the client discards the whole local copy (memory and device) and bootstraps again. If the configuration counter moved, the client loads the new release at the next navigation; a user in the middle of editing a form is asked first. A publish that changes roles, field rules or classifications also raises every affected user's permissions counter, so their saved data is discarded, not only their screens.
- The server enforces permissions on every request regardless. The counters exist so that data sent *before* a permission was removed does not stay visible on the device. Worst-case delay: one polling interval for an idle tab; immediate for a user who is clicking.

### Why this does not block offline use in v2

Offline use is a **substantial project of its own**, not a switch. What v1 guarantees is that nothing built now has to be undone for it:

1. writes are commands that can be queued and safely re-sent (client-made identifiers exist in the MVP; idempotency keys and `command_log`, where the server remembers each command's result, come with F1);
2. there is already a rule for clashes when a queued write arrives late (the version check; the field-level merge is planned, not built, roadmap group F1);
3. all data access already goes through one package, so a bounded, permission-filtered working set for record types marked "available offline" can be added there.

What v2 still has to solve, and v1 does not pretend to: choosing and bounding the working set per user, running validation rules and formulas on the device, keeping the unlock key available without a connection (which weakens rule 2 at the top and needs the tenant's explicit consent), showing the user which queued changes were refused days later, and testing all of it.

Posting financial documents and gap-free numbering will stay online-only in v2; this is a property of the law, not of the design.

## Consequences

- No extra server component and no second place where permissions are evaluated.
- The "what changed" question is asked very often. It is designed to be nearly free on the server, but each one is a billable request at the edge; `docs/plan/COSTS.md` budgets about 1,000 requests per user per working day in total.
- The design is load-tested in S3 with a synthetic tenant (thousands of open apps, a large import running, one deliberately slow transaction) before anything else is built on it. If the feed cannot meet its budget, the fallback is a coarser feed ("this record type changed") with the same client.
- A returning user waits for one short server call before saved data appears. This is the price of the on-device encryption.
- `data-client` is core code that must be tested hard: generated sequences of commands, refusals, clashes and counter changes, checked against a simple reference model; end-to-end tests that revoke a permission mid-session and assert the data disappears from the device, and that a revoked session cannot read the saved copy.
- Changes by colleagues appear after seconds, not instantly. Acceptable per `docs/REQUIREMENTS.md` section 8 ("Periodic checking is acceptable") and the owner's decision: about 30 seconds at launch, about 15 seconds once the change feed is built (section 14, D3).

## When to revisit

- TanStack DB has been stable (1.x) for about six months: consider it as the in-memory store inside `data-client`.
- v2 offline use needs large working sets on the device for field staff: evaluate a sync engine for those record types only, with its rules *generated* from the platform's permission model and tested by the same permission matrix.
- Real-time collaboration becomes a requirement (several people typing in the same document): add a dedicated collaboration service for that field type only.
