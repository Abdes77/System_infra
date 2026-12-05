# 013. How the app keeps data on the device and in step with the server

- **Status:** accepted, 5 December 2026
- **Reversibility:** hard for the principle (blocks never fetch data themselves; all writes are named, repeat-safe commands); medium for the mechanism behind it, which is hidden inside one package and can be replaced.
- **Covers:** Part 4 point 7 of the brief; local data cache, prefetching, optimistic updates, how and how often data refreshes; the path to offline use in v2.

## In plain language

To feel instant, the app keeps a copy of what the user has already seen on the device and shows it immediately, then quietly checks with the server for anything newer. Every few seconds it asks the server one cheap question: "what changed since I last asked?" and refreshes only those items. When the user saves something, the screen updates at once and the server confirms in the background; if the server refuses, the change is undone and the user is told why.

Four rules keep this safe:

1. The device only ever holds what the server already sent **to that user**. The server applies permissions before anything leaves it.
2. If the user's permissions change, the local copy is thrown away and rebuilt.
3. Two people editing the same record are merged field by field; a real clash is shown to the second person instead of silently overwriting.
4. Large lists are never copied whole to the device. The device holds the pages the user looked at; filtering, sorting and totals for big data happen on the server.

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

`packages/data-client` is the only code in the browser that talks to the API. Blocks declare what data they need (decision 010); the runtime hands those declarations to `data-client`. Because no block fetches or caches anything itself, the mechanism described below can be replaced later (by TanStack DB, or by a sync engine for selected record types) without touching a single block.

### Start of a session

One `bootstrap` call returns: who the user is, which tenants they belong to, their capabilities, the compiled configuration release for their app profile (navigation, pages, record-type metadata, translations) and two counters explained below. Configuration releases never change once published, so they are stored on the device by release number and reused in later sessions. Budget for a cold start on a normal connection: under 2.5 seconds; for a returning user, the shell and last-seen screen appear from the device in well under a second.

### The local copy

- **In memory:** records by type and identifier (with their version number and exactly the fields the server returned for this user), and list results as ordered lists of identifiers with the query that produced them.
- **On the device** (IndexedDB, the browser's built-in database): the same, so that the next session starts warm. One store per user and tenant; each hostname has its own storage by browser design. A size cap with least-recently-used eviction.
- **Wiped** on sign-out, on a change of user, and when permissions change. A tenant can switch off on-device storage entirely for shared or high-security environments; the app then keeps the copy in memory only.

### Navigation that does not wait

- Show what is held locally at once; re-check in the background ("stale-while-revalidate").
- **Prefetch:** after bootstrap, during idle time, load the data for the user's home page and main menu targets; on pointer hover or touch start, load the target page's data. All of a page's block needs travel as one batched request.
- Small reference sets that every screen uses (currencies, stages, users, pick-lists of up to about 2,000 rows) are held whole and filtered locally. A record type is marked `cache: full` or `cache: windowed` in its metadata.

### Large data

Lists are *windowed*: the screen draws only the rows in view and requests pages of 50 to 100 rows using keyset pagination (decision 008). Filtering, sorting, searching and totals run on the server. The device keeps the pages the user visited, up to the size cap. No screen ever needs "all rows" on the device.

### Staying fresh: the change feed

- Every write to a record also writes one small row to a `change_log` table in the same database transaction: tenant, record type, record identifier, kind of change, new version. **No field values.**
- The client asks `GET /changes?since=<cursor>` on a timer: every 15 seconds while the tab is visible and the user is active, every 60 seconds when visible but idle, never while hidden, and immediately on returning to the tab or regaining a connection. Errors back off.
- The answer lists what changed, filtered to record types the user may read. The client re-reads anything currently on screen through the normal, permission-checked API and marks the rest stale. Typical delay before a colleague's change appears: under 15 seconds.
- Two technical details that matter for correctness and cost. (1) Transactions can finish in a different order than they started, so the cursor is based on PostgreSQL's transaction snapshot (`xid8` with `pg_snapshot_xmin`), which guarantees no change is ever skipped (https://event-driven.io/en/ordering_in_postgres_outbox/). (2) Each API process keeps the latest change position per tenant in memory, so the usual answer, "nothing changed", costs no database query.
- The feed is kept for 14 days. A device that has been away longer simply re-validates what it holds.
- Several tabs share one poller and one cache through the browser's built-in cross-tab messaging.
- **Upgrade path:** replace the timer with one held-open connection (server-sent events) per device. The feed, cursor and client logic stay the same. Triggers: edge request charges become material (`COSTS.md`), or users need changes to appear within a second or two.

### Saving: instant on screen, confirmed by the server

- Every write is a **named command** (create record, update fields, delete, run action) carrying a client-generated identifier (a time-ordered UUID) and an idempotency key, so sending it twice has the same effect as sending it once.
- The screen applies the command to the local copy immediately. When the server answers, the local record is replaced by the server's version, which includes computed fields and the number assigned. If the server refuses (validation, permission, clash), the local change is rolled back and the user sees the reason next to the field.
- **Not optimistic, by design:** posting a financial document, approving, anything that takes a legal number or touches a locked period. These show "working…" and wait for the server, because only the server can know the outcome.

### Two people, one record

Every record has a `version` number. An update says which version it was based on and which fields it changes. If someone else saved in between and changed *different* fields, the server merges the two. If they changed the *same* field, the second save is refused and the user is shown both values and chooses. Nothing is silently overwritten, and every version is kept in history (decision 007).

### Permissions or configuration change in the middle of a session

- Each user in each tenant has a **permissions counter** (`authz_epoch`) that increases whenever their roles, a role's definition, or their org-unit membership changes. Each tenant has a **configuration counter** (the live release number).
- Every API response and every change-feed answer carries both. If the permissions counter moved, the client discards the whole local copy (memory and device) and bootstraps again. If the configuration counter moved, the client loads the new release at the next navigation; a user in the middle of editing a form is asked first.
- The server enforces permissions on every request regardless. The counters exist so that data sent *before* a permission was removed does not stay visible on the device. Worst-case delay: one polling interval for an idle tab; immediate for a user who is clicking.

### Why this does not block offline use in v2

Offline use needs three things, and v1 already has the hard two:

1. writes that can be queued and safely re-sent (commands with client-made identifiers and idempotency keys);
2. a rule for clashes when a queued write arrives late (version check with field-level merge);
3. data on the device to work with while disconnected. In v2, record types marked "available offline" get a bounded, permission-filtered subset copied to the device through the same change feed, and the command queue is saved on the device until the connection returns.

Posting financial documents and gap-free numbering will stay online-only in v2; this is a property of the law, not of the design.

## Consequences

- No extra server component and no second place where permissions are evaluated.
- The "what changed" question is asked very often. It is designed to be nearly free on the server, but each one is a billable request at the edge; `COSTS.md` budgets about 1,000 requests per user per working day in total.
- `data-client` is core code that must be tested hard: generated sequences of commands, refusals, clashes and counter changes, checked against a simple reference model; end-to-end tests that revoke a permission mid-session and assert the data disappears from the device.
- Changes by colleagues appear after seconds, not instantly. Acceptable per the brief ("periodic checking is acceptable").

## When to revisit

- TanStack DB has been stable (1.x) for about six months: consider it as the in-memory store inside `data-client`.
- v2 offline use needs large working sets on the device for field staff: evaluate a sync engine for those record types only, with its rules *generated* from the platform's permission model and tested by the same permission matrix.
- Real-time collaboration becomes a requirement (several people typing in the same document): add a dedicated collaboration service for that field type only.
