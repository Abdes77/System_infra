# Spec of track TWS3: consent, visits and where a lead came from

Part 45 (`docs/design/part-45.md`, sections 7, 11, 13). Asks a visitor once, clearly; keeps an identifier and visits only after a yes; and tells for each lead which visit and which advertisement brought it.

Step ids are `TWS3S01` and so on; requirement ids `Q45.<n>`. Migrations 4520 to 4529. Feature key `sites.tracking`. Branch `claude/final-build-tws3`.
Needs: TWS1, TWS18 and TADI in `main`. Steps S01 to S06 need TWS1 and TWS18 only and may start before TADI is merged (`claim --early`); S07 needs it. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- The law: ePrivacy Directive art. 5(3), in Sweden lag (2022:482) 9 kap. 28 §: storing on or reading from a device needs information and consent, except what is strictly necessary for what the visitor asked for. The EDPB's guidelines 2/2023 count identifiers in links and scripts that send data back.
  No Swedish statement was found that frees statistics or tests, so both need consent here.
- TADI delivers `packages/server/src/origins/record.ts`: `recordOrigin(tx, { typeId, recordId, source, sourceKey, at, landedAt, landingUrl, referrer, country, consent: 'granted' | 'denied' | 'unknown' }): Promise<{ id; first; repeated }>`, `setOriginConsent(tx, { typeId, recordId, consent })`,
  `eraseOrigins`. It needs no feature key. A new source is one entry `{ "key", "labelKey" }` in `origins/sources.json`. With `denied` it keeps no click id, landing or referrer; campaign and platform stay.
- Part 43 expects from this track: a visitor id only with consent, at most 120 characters; visits written in batches with one `commitChange`, into which `noteTenantUnits(tx, testId, rows)` fits (TWS6 adds it); `stage` kept beside the visitor.
- Tables without audit exist for counters (`countRequest`; kinds `counter` and `transient` in `TENANT_TABLES`).

`packages/server/src/sites/outcomes.ts` (TWS1), the one way to say what a visit led to:

```ts
export interface SiteOutcome {
  siteId: string; versionId: string; pageKey: string; sectionId: string;
  via: 'form' | 'booking' | 'shop' | 'chat'; sourceId: string;   // the id of the entry, booking, order or chat
  kind: 'lead' | 'booking' | 'sale'; at: string; typeId: string | null; recordId: string;
  visitorId: string | null; amount: { minor: number; currency: string } | null;
  landingUrl: string | null; consent: 'granted' | 'denied' | 'unknown';
}   // typeId is null for a sale: recordId is then the id of the order (tenant.site_orders)
export function recordSiteOutcome(tx: TenantWriteTx, o: SiteOutcome): Promise<{ id: string; repeated: boolean }>;
// one row per (via, sourceId), so a second form by the same lead is a second outcome with its own campaign and consent; event site.outcome.recorded { id }
// The LEAD an outcome belongs to (lead_type_id, lead_record_id): for the kind lead it is the record itself, set at once; for a booking
// or a sale the job of the entry sets it by changeSiteOutcome. Whenever it is set for the first time: event site.outcome.lead { id }.
export function changeSiteOutcome(tx: TenantWriteTx, id: string, change: { lead?: { typeId: string; recordId: string }; takenBack?: boolean; amountMinor?: number; visitorId?: null; landingUrl?: null; consent?: 'denied';
  customer?: { at: string; minor: number | null; currency: string | null } | null }): Promise<void>;  // event site.outcome.changed { id }
```

`packages/server/src/sites/visitor.ts` (TWS1; everyone is `null` until TWS3 sets a reader):

```ts
export interface SiteVisitor { id: string; marketing: boolean; landingUrl: string | null }
export function visitorOf(request: Request, site: SiteRef): Promise<SiteVisitor | null>;
export function setVisitorReader(read: typeof visitorOf): void;
// Every change that WRITES a visitor's id, landing address or consent (an entry, an outcome, a chat) passes the three through this first, inside its own
// transaction. It locks the visitor's row (for share) and gives back what still holds. No visitorId: as given (path and utm values only), never 'granted'.
// A visitorId whose row is gone: { null, null, 'denied' }. A row without advertising: the visitorId, landing cut to path and utm values, 'denied'.
export interface VisitorTrace { visitorId: string | null; landingUrl: string | null; consent: 'granted' | 'denied' | 'unknown' }
export function visitorNow(tx: TenantWriteTx, siteId: string, trace: VisitorTrace): Promise<VisitorTrace>;
export function setVisitorNow(check: typeof visitorNow): void;          // TWS3; until then nobody has a visitorId; should one come all the same, the answer is 'denied'
// A list: each track whose table keeps such a trace adds one line. Called in the change that takes consent back, after the visitor's row is locked for update.
// all: everything was taken back; false: only advertising.
export function onConsentBack(key: string, clear: (tx: TenantWriteTx, who: { siteId: string; visitorId: string; all: boolean }) => Promise<void>): void;
export function consentTakenBack(tx: TenantWriteTx, who: { siteId: string; visitorId: string; all: boolean }): Promise<void>;   // runs the whole list; TWS3 calls it
// Each line sets consent to 'denied' and cuts the landing address to path and utm values; with all it empties landing and visitorId.
// recordSiteOutcome calls visitorNow itself. For tests (TWS1): fakeVisitors(), a stand-in of the visitor's row with lock, consent and withdrawal, so that
// TWS8, TWS2, TWS10 and TWS17 can prove their consent cases before TWS3 is there.
```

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

- **Q45.301 Tables.** 4520 `tenant.site_visitors`: `id`, `site_id`, `token_hash`, `marketing`, `landing`, `referrer_host`, `landed_at`, `country`, `stage`, `skipped jsonb`, `last_seen_day`. 4521 `tenant.site_consents` (insert only): `id`, `site_id`, `visitor_id`, `at`, `statistics`, `marketing`, `wording`, `language`. 4522 `tenant.site_beacons` (`transient`):
  `id`, `site_id`, `visitor_id`, `version_id`, `page_key`, `at`. 4523 `tenant.site_visits`: `id`, `site_id`, `visitor_id`, `started_at`, `ended_at`, `pages int`, `first_page`, `landing_page`, `utm jsonb`, `platform`, `outcome`. 4524 `tenant.site_days`: per site, day, page and version: visits, views, outcomes, sums.
- **Q45.302 The question** in the page's language, from the catalog: two purposes (*statistics and improvement*, *advertising*), "Accept", "Refuse" and "Choose" alike and on one layer, nothing ticked, no blocking of the page, reachable by keyboard, a footer link to change it. The question is asked by the script. Without script there is no beacon and nothing to ask for: the footer link leads to `GET /_s/c`, a `no-store` page that shows the present answer and can change it. `Sec-GPC: 1` counts as a refusal. Again after 12 months, after a
  refusal after 6, or when `wording` changes.
- **Q45.303 Cookies.** `__Host-vs_c` (the answer and the text's version, only after an answer; **readable by our script**, because kept pages are the same for all and the script must know whether to ask and whether it may send; it identifies nobody); `__Host-vs_v` (32 random bytes, only with *statistics*, 180 days, not prolonged; the database holds the hash). `HttpOnly`. Both `Secure`, `SameSite=Lax`. The server trusts only `__Host-vs_v` and its row. Without consent nothing else is stored or read, and no beacon is sent.
- **Q45.304 Answers.** `POST /_s/c` through `openDoor`: one `commitChange` (visitor, consent, landing). The landing address comes from the page only with *advertising*; with *statistics* alone only `utm` values and the path. The same change calls the list `onConsent(tx, { visitor, versionId, pageKey, fresh })`, into which TWS6 puts its draw.
- **Q45.305 Beacons.** `POST /_s/v` `{ page, version }`: at most 60 a minute a visitor, counted by `routeLimiter` in the process and again when folding, which drops what is above; no counter in the database, since every page view would write one; writes one row to `site_beacons` by one named helper in `packages/db` (`insertBeacon`, a plain insert as the tenant), without audit row. The exception to "writes only through `commitChange`" is one line in `docs/DECISIONS.md` with its reason (one audit row per page view) and is in the review.
- **Q45.306 Folding.** Job `sites.visits`, every minute for tenants that have beacons: at most 5,000 rows, read with `for update skip locked`, folded and deleted **in one `commitChange`** with one audit row. It first locks the rows of their visitors `for share`, in the order of the id, and drops beacons whose visitor is gone, so that neither a fold under way nor a beacon written from the reader's copy makes a visit after a withdrawal. A visit ends after 30 minutes of silence. A list `onVisitsFolded(tx, rows)` lets TWS6 add its units.
- **Q45.307 The reader** `setVisitorReader`: cookie → hash → visitor of this site, kept 60 s.
- **Q45.308 Origin of an outcome.** The visit gets its `outcome` on `site.outcome.recorded`. The origin is written by a job on `site.outcome.lead`: `recordOrigin(tx, { typeId: lead_type_id, recordId: lead_record_id, … })` **on the lead, for all three kinds** (by `via`: `website_form`, `website_booking`, `website_sale`, and `website_chat` for a lead from the chat, new entries in `sources.json`), never on the booking and never on an order,
  which is no record. Source key = the outcome's id, `at` = the outcome's time, and the consent as it is **at that moment**: the job passes the outcome through `visitorNow` (the row of the visitor, locked) and writes `granted` only if the outcome says `granted` **and** the visitor's row still exists with *advertising*, else `denied`, and corrects the outcome likewise; then `landing` of the outcome is emptied, at the latest 30 days after it, lead or not. A lead with two outcomes (two forms, or a form and a sale) has two origins, as TADI allows.
- **Q45.309 Taking it back.** By `/_s/c` with a refusal. One `commitChange`: (1) lock the visitor's row `for update`; (2) read the leads of its outcomes (`lead_type_id`, `lead_record_id`); (3) `consentTakenBack` (block above), which runs the list; (4) `setOriginConsent(…, 'denied')` for these leads; (5) delete the visitor, its visits **and its beacons**, or, if only *advertising* was taken back, set `marketing` to false and cut `landing` of the visitor to path and `utm` values. Then `__Host-vs_v` is
  ended, and `__Host-vs_c` holds the refusal, so that the question does not come back at once. The consent rows stay as proof. The list, one line each in the track that owns the table: outcomes (TWS1), entries (TWS8), chats (TWS17); each does what the block says on every row of the visitor, also one that still waits for its payment, its binding or an admin. This track names no table of others; its S08 runs the cases of KWS8, KWS10, KWS21 and KWS28 that are in `main` once more against the real visitor, and a track merged after it does so itself.
  **Nothing can slip past.** Whoever writes a trace asks `visitorNow` under the same lock: before the withdrawal, its row is there to be cleared; after it, the row of the visitor is gone and the trace is written empty. So neither the reader's 60 seconds (Q45.307) nor a job that copies an entry's old consent into an outcome can bring it back. If the database ends one of two for a deadlock, that change is run again.
- **Q45.312 On the tenant's request.** `sites.visitors.forget({ typeId, recordId })` (feature `sites.tracking`, grant `customize`; the record is read with the caller's own store first) does the same for the visitors of that lead's outcomes, when a person asks the company instead of the site.
- **Q45.310 Kept**: beacons a day, visits 90 days (13 months with an outcome), consents 25 months, sums as long as the site. The cleaning is spread by tenant over the day.
- **Q45.311 Never**: the visitor's address in a row or log, a fingerprint, a script or picture of another company.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWS11 consent | 5,000 generated visits without, with and with withdrawn consent, with and without script: 0 cookies beyond those named, 0 rows or beacons without consent, 0 rows of the visitor left after withdrawal, `site_consents` apart; consent taken back before, during and after the writing of an outcome and of its origin, and while beacons are written and folded (outcomes made by the test itself; entries, orders and chats are cases of KWS8, KWS21 and KWS28): 0 origins `granted`; 0 answers, addresses, landing addresses or visitor ids in the audit log and the events, read as `erp_admin`; the question not asked again too early | `node tools/kpi/sites.mjs --only KWS11 --gate` |
| KWS12 visits at scale | 10 million beacons of 5,000 tenants with killed jobs: every beacon in exactly one visit; p95 at most 5 s a tenant and tick | `… --only KWS12 --gate` (10,000 in `pnpm verify`) |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Visitors of a site with `sites.tracking` on see the question. With it off there is no question, because nothing is stored.

## Independent review

**Fable, high** (isolation, and a write without audit): does anything reach the device or the database before the yes? Can a beacon or token of one site count for another? What stays after withdrawal? Is the working table reachable by any other path?

## Frozen clauses changed

Clause 5.1 of `docs/contracts/tenancy.md` ("`commitChange` is the only code that opens a writable tenant transaction, besides …") **gets one more named exception**: `insertBeacon(db, rows)` of `@erp/db`, which opens a transaction of the tenant, inserts into `tenant.site_beacons` and nothing else, and writes
no audit row and no event. Reason: a page view is no change of the tenant's data but a working row that lives at most a day; one audit row a view would be 10 million rows a day that are kept seven years. The change that makes visits of them goes through `commitChange`. The precedent of the request counters does not cover it: those are platform rows.
The helper stands beside `runOutboxTransaction`; the test that keeps the list of exports (`packages/db/test/write-path/exports.test.ts`) and the frozen test of the clause name it. The clause, the reason and the line in `docs/DECISIONS.md` are written in S01, and the change is reviewed independently before the merge (S10), as `CLAUDE.md` asks.

## Owns

`packages/server/src/sites/consent/**`, `packages/api-contract/src/contract/site-visitors.ts`, `sites/visits/**`, `packages/site/src/client/consent.ts` and `visit.ts`, `apps/site/server/routes/{consent,visit}.ts`, migrations 4520 to 4529, `tools/kpi/sites/kws11.mjs`, `kws12.mjs`; entries in `origins/sources.json`.

## Out of scope

Sending results to platforms (TADC), figures and customers (TWS13), tests (TWS6), the texts' legal check (`docs/HUMAN_TODO.md` 12.TWS3-1).

## Decisions taken by default

- The same question everywhere, not only in the EU (open point C45-3).
- Own consent dialog: the libraries looked at set their cookies in the browser, where scripts can read them.
- A lead without consent still arrives, with less about its origin.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWS3S01 | Tables | build | 4520 to 4524, the working table and its helper | opus, high | opus, high | Q45.301, Q45.305 |
| TWS3S02 | The question | build | dialog with and without script | opus, high | opus, high | Q45.302 |
| TWS3S03 | Answers and cookies | build | `/_s/c`, the reader | opus, high | opus, high | Q45.303, Q45.304, Q45.307 |
| TWS3S04 | Beacons | build | script and route | sonnet, medium | opus, high | Q45.305, Q45.311 |
| TWS3S05 | Folding | build | the job, killed and doubled runs | opus, high | opus, high | Q45.306 |
| TWS3S06 | Taking back and cleaning | build | `visitorNow`, the list, deletion, jobs, the procedure; (4) of Q45.309 comes with S07 | opus, high | opus, high | Q45.309, Q45.310, Q45.312 |
| TWS3S07 | Origin of an outcome | build | the job on TADI's functions, `setOriginConsent` | opus, high | opus, high | Q45.308, Q45.309 |
| TWS3S08 | Measuring | test | KWS11, KWS12 | opus, high | opus, high | KPIs |
| TWS3S09 | Browser test | test | answer, visit, form, origin; withdrawal | sonnet, medium | opus, high | Q45.302 to Q45.309 |
| TWS3S10 | Independent review | review | the questions above | opus, high | fable, high | all |
| TWS3S11 | Acceptance | accept | documents, privacy text's list of cookies | sonnet, medium | opus, high | all |
