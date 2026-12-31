# Spec of track TWS18: the public door and safe pictures

Part 45 (`docs/design/part-45.md`, sections 8, 13). Two guards that take in what strangers and foreign websites send: the door every public endpoint of the sites uses, and the one function that turns a foreign picture into a safe one. Neither knows what a site is beyond `SiteRef = { tenantId; siteId; host }`.

Step ids are `TWS18S01` and so on; requirement ids `Q45.<n>`. Migrations 4578 and 4579 (platform). No feature key. Branch `claude/final-build-tws18`.
Needs: TWS7 in `main` (its `tools/kpi/sites.mjs` runs KWS9, and `ticket.ts` lies in its package). Steps S01 and S03 touch neither and may start before (`claim --early`); merge TWS7 before S02. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- No protection against robots exists. `countRequest` (`packages/server/src/auth/rate-limit.ts`) counts in `auth.verification`, the table of the sign-in library, whose expired rows only the sign-in routes delete (`auth/adapter-functions.ts`, `sweepExpiredVerifications`); `routeLimiter` counts in one process.
- `altcha-lib` 2.10 (MIT, no dependency): a small sum the browser solves; `@jsquash/jpeg`, `png`, `webp`, `resize` (Apache-2.0, WebAssembly). `sharp` is not taken: its binaries are LGPL.
- `file-type` and `image-dimensions` are in the repository. A process may not be started and the network is reached only through `egress`.

The door of every public endpoint (`packages/server/src/sites/door/`, TWS18):

```ts
export interface DoorRule { name: string; perAddress: WindowRule; perSite: WindowRule; proofAfter: number; usedBy: 'door' | 'caller' }
export interface Ticket { id: string; command: string; door: string; versionId: string; pageKey: string; sectionId: string }   // id: new for every ticket; command: the command id of what is sent, the ticket's own id, or that of the used ticket it replaces; door: the one DoorRule.name it opens
export function openDoor(request: Request, site: SiteRef, rule: DoorRule): Promise<
  | { ok: true; body: FormValues; ticket: Ticket; suspect: boolean }
  | { ok: false; status: 400 | 403 | 413 | 429; code: string; challenge?: ProofChallenge }
  | { ok: false; status: 200; code: 'confirm'; ticket: string }>;       // no script: show what was typed with a fresh ticket
```

Pages are kept and shared, so a ticket is **never** in a page: the script fetches one from `GET /_s/ticket?for=<rule name>` (`no-store`) when a field is first touched.
Every ticket works once. `usedBy: 'door'` (the default for every endpoint): the door notes its id last of all and answers a second sending with `confirm` and a fresh ticket. `usedBy: 'caller'` only where the
caller writes a row whose command id is `ticket.command` in its own change (form, booking, order): the second sending then gets the first answer.
Counting strangers: `countDoor(key, rule)` of the same folder, never `countRequest`, whose rows lie in the table of the sign-in.

## Rules that hold for every step

- The tenant comes from the host, the handle or the job, never from an input. Tenant rows only through
  `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`;
  ids from `newId()`; records only through the record store; times in UTC; money in minor units with a currency.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, an entry in
  `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), a Drizzle definition, a row factory, its line in
  `client-role.extras.json`, and the restore kind of design section 4. The app's role gets every right on a new table by default: what it
  must not do is refused by a trigger (pattern: `tenant_fn.records_legacy_guard`, `0250`), because `docs/contracts/tenancy.md` 1.5 forbids the
  app's role any call into `tenant_fn` and any grant on single columns. `apps/site` runs with the role `client`, like `apps/portal`. Migrations are additive and use this track's numbers only.
- **What a stranger causes leaves only ids and codes in the audit row and in the event**: never an answer, a name, an e-mail address, a phone number, a landing or
  referring address, a visitor's id or a token. Audit rows cannot be deleted (`docs/contracts/tenancy.md` 5.3) and are kept seven years, so what stands there cannot be erased.
- Jobs: `defineJob`, `enqueueJob(tx, job, payload)` inside the change that causes them, `ctx.idempotencyKey`. A job may be
  killed at any point and may run twice.
- Built-in text comes from the catalog; a missing environment variable switches the feature off and says so, it never stops an app.
- A list several tracks add to (parts, routes, features, jobs, tables, AI tasks) gets one line, in the order of the key.
- `packages/config/src/features.ts`: new keys start off. An API procedure names its feature key.
- The gates are those of `autobuild/COORDINATION.md` section 7; each builder report carries `Verify: exit 0`.
- Closing: `pnpm verify`, `pnpm test:e2e`, the KPIs below, K1 and K2, on the branch with the current `main` merged in.

## Requirements

- **Q45.1801 The door** (contract below). In this order: method and content type; `Origin` or `Referer` of the same host; 64 kB; the empty trap field; the ticket's signature, site, endpoint and age; counters per address, address and site, and site (`countDoor`, Q45.1806; the address only as a hash with a key that changes daily); above `proofAfter` a solved sum; **last of all, just before `ok`, the ticket is used up** (`door_use`), so that a challenge can be answered with the same ticket. Refusals say nothing about records.
- **Q45.1802 Tickets.** `makeTicket(site, place, door)` for `GET /_s/ticket?for=<door>` (`no-store`): signed with `SITES_SIGNING_KEY`, own random id, the site and the **one endpoint** it opens, valid 24 hours, not accepted before 2 seconds. Never part of a page, since pages are kept and shared. Making one writes nothing.
  **Used once, at every endpoint.** The door notes the id (`platform_api.door_use`) and does not let a second sending through; it answers `confirm` with a fresh ticket, which the script sends once more by itself and a person without script confirms. So a crash between the ticket and the effect locks nobody out: every endpoint named here does the same thing twice without harm (an answer, a cancelling, a withdrawal), or notes once (`/_s/report`, `/_s/chat`): **the fresh ticket carries the first one's id on as `command`**, and what is noted is unique by it, so a double press makes one report. Such a fresh ticket does not wait the 2 seconds, since the first one has; its own id is used up like any other. They are: `/_s/c`, `/_s/book/times`, `/_s/book/cancel`, `/_s/report`, the withdrawal function, `/_s/chat`, and every endpoint that says nothing else. Only a rule with `usedBy: 'caller'` (form, booking, order) leaves it to the caller, whose row has `ticket.command` as its command id, so that a repeated sending
  gets the first answer instead of a refusal. A rule may say `caller` only if its name stands in a list in code with the table that keeps the id; a test sends every registered endpoint the same ticket twice and to another endpoint.
- **Q45.1806 The door's own table.** Platform 4578 `platform.door_marks`: `key text primary key` (a counter's hashed key, or a used ticket's id), `count int`, `expires_at timestamptz`, an index on `expires_at`; reached only through `platform_api.door_count(p_key, p_seconds) → count, expires_at`, `door_use(p_ticket, p_until) → boolean` (true the first time) and
  `door_clean(p_limit) → int` (granted to `erp_client`; tables and rights as `docs/contracts/tenancy.md` section 3 asks). `countDoor(key, rule)` is the one way to it. `countRequest` is **not** used for strangers by any track of this part: its rows lie in `auth.verification`, the table every sign-in needs, and one row per stranger would grow and churn it.
  Before the database is asked at all, `routeLimiter` (in the process) and the ticket's signature refuse most of a flood. A platform job on the cron list (as `feed-expire`) calls `door_clean` every minute, 10,000 rows a statement, until nothing is expired; no request ever cleans.
- **Q45.1803 Without script.** The first sending has no ticket and is answered with `confirm`: the caller shows what was typed on a `no-store` page with a fresh ticket and a button. Above the threshold such a sending is let through with `suspect: true` instead of a sum; nobody is refused for having no script. What `suspect` means is the caller's: an entry of a form waits for a person (TWS8, Q45.804); a booking made or an order paid clears the mark.
- **Q45.1804 Safe pictures.** `packages/server/src/images/safe.ts`: `safePicture(bytes, { widths }): Promise<{ sha256; width; height; files: { width; bytes }[] } | { error: code }>`: JPEG, PNG and WebP by content, at most 10 MB and 40 million pixels, decoded and encoded again to WebP in at most four widths, no metadata kept, 10 s a picture. SVG is refused.
  **How the WebAssembly gets there.** `tools/build/functions.mjs` bundles every module and has no loader for `.wasm`, while `@jsquash/*` look for their file beside themselves. So the build gets a short list `FUNCTION_FILES`: the `.wasm` files of the four packages are copied into the function's folder (`wasm/<name>.wasm`), for the apps whose jobs call `safePicture`. `images/wasm.ts` reads and compiles a file **at the first call**, from beside the bundle or, unbundled, from the package, and hands
  the compiled module to the package's `init`; nothing is read at start, and an app without the files starts and answers `picture_unavailable`. One test builds the function with `functions.mjs` and calls `safePicture` from its output for each kind.
- **Q45.1805** Missing key: the door refuses everything with `door_closed` and says so in the health answer.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWS9 robots | among 200 people, a tenth without script: (a) 10,000 sendings straight to the address without a page: 0 accepted; (b) 10,000 by programs without a browser that read the page, from 50 addresses: at most 1 % accepted as not suspect; (c) 1,000 by real browsers that solve the sum: reported, held only by the limits; people refused: 0, marked suspect: at most 1 %; (d) every endpoint, the same ticket twice, and a double press that ends in a fresh ticket: 0 done or noted twice; (e) with 200 sendings a second **with valid, unused tickets and solved sums**, from 100,000 addresses to 100 sites for ten minutes, each reaching the door's table: p95 of sign-in (code asked for, code entered) at most 1.05 times that without load, 0 rows of the door in `auth.verification`, with the clock then moved 25 hours on, under 1,000 expired rows left after two minutes | `node tools/kpi/sites.mjs --only KWS9 --gate` |
| Hostile pictures | 500 damaged, huge and disguised files: 0 exceptions, none over 10 s or 512 MB | `pnpm test packages/server/test/images` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing yet.

## Independent review

**Fable, high** (the boundary to strangers): a ticket of another site, tenant or endpoint, used twice, or shared through a kept page; what a flood does to the platform database and to sign-in; what differs between refusals; counters that lock out others; a picture that costs memory or time.

## Frozen clauses changed

No clause changes. Section 3 of `docs/contracts/tenancy.md` gets three new lines: `door_count`, `door_use`, `door_clean`. If the work needs more, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it reviewed.

## Owns

`packages/server/src/sites/door/**`, platform migrations 4578 and 4579, the line `door-clean` in the cron list, `FUNCTION_FILES` in `tools/build/functions.mjs`, `packages/server/src/images/**`, `packages/site/src/client/ticket.ts` (a new file in the package of TWS7); `tools/kpi/sites/kws9.mjs`.

## Out of scope

Routes (each caller has its own; `GET /_s/ticket` is added by TWS1), forms, storing pictures.

## Decisions taken by default

- Own sum instead of a captcha service: no data to third parties, no consent needed.
- One small platform table of the door's own for counters and used tickets, not the table of the sign-in: a flood on a public site must not touch what every sign-in needs.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWS18S01 | The door and tickets | build | 4578 and its functions, the job, order of checks, tickets, counters | opus, high | opus, high | Q45.1801, Q45.1802, Q45.1805, Q45.1806 |
| TWS18S02 | The sum, and without script | build | `altcha-lib`, `confirm`, `suspect`, the script's part | opus, high | opus, high | Q45.1801, Q45.1803 |
| TWS18S03 | Safe pictures | build | `safePicture`, its WebAssembly in the hosted function, hostile files | opus, high | opus, high | Q45.1804 |
| TWS18S04 | Measuring | test | KWS9 | opus, high | opus, high | KPIs |
| TWS18S05 | Independent review | review | the list above | opus, high | fable, high | all |
| TWS18S06 | Acceptance | accept | `docs/HOWTO.md` "Add a public endpoint to sites", `THIRD_PARTY.md` | sonnet, medium | opus, high | all |
