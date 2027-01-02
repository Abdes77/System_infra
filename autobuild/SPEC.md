# Spec of track TWS3: consent, visits and where a lead came from

Part 45 (`docs/design/part-45.md`, sections 7, 11, 13). Asks a visitor once, clearly; keeps an identifier and visits only after a yes; and tells for each lead which visit and which advertisement brought it.

Step ids are `TWS3S01` and so on; requirement ids `Q45.<n>`. Migrations 4520 to 4529. Feature key `sites.tracking`. Branch `claude/final-build-tws3`.
Needs: TWS1 and TWS18 (both in this branch, from TWS1's reviewed head `213ab6694f`); TADI in `main` only for the last milestone, S20 and S21 ("waits for TADI"), which can be cut off as a follow-up: the track closes and lands without it, feature off. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Changed after the spec, by the owner's orders

The owner's words win over the design; `docs/design/part-45.md` is not edited, the steps write the lines into `docs/DECISIONS.md`.

- **Orders 1271 and 1272 (31 December 2026): tracking covers all it can.** The beacon `{ page, version }` is replaced by six kinds of event with ids only (Q45.305, Q45.306). What happens after the site gets a seam (Q45.315). Figures and a screen of the visitors come with this track (Q45.316).
- **Order 983 point 4 and 1272 point 4: consent is asked only where the law asks.** Design D11 "the same question everywhere" and open point C45-3 fall (Q45.302, Q45.313, Q45.314).
- **Order 983 point 1: no lawyer review anywhere.** The owner, who is a lawyer, decides; the reading below is a suggestion for him (`docs/HUMAN_TODO.md` 12.TWS3-1, amended). No step waits for it.
- **Order 935 and rules 16 and 17:** the screens of this track are built with it, blocks first (Q45.316). The texts of every `site_*` reason come with them (Q45.317).
- **Orders 1031, 1214, 1263:** the gates (section "Gates").
- **Corrected in passing**, because two sentences of the spec did not fit each other: the visitor's cookie and the yes it rests on live equally long, 365 days (180 days and 12 months before: for six months a yes would have stood without an identifier); `site_visits` and `site_days` are `keep` after a restore, not `restore`, because a restored visit would bring back what a person had taken back (`docs/HOWTO.md`, "Add a tenant table", point 1); `eraseSitePerson` forgets the visitors before it runs its list, because every line of the list may empty a visitor's id the way to them needs. The newest landing address with *advertising* stands at the visit, not at the visitor: the fold then never changes a visitor's row, only holds it, and no writer waits crosswise.

## Shared runs (order 1214, from 1 January 2027; wins over what the section on gates says of single steps)

S01 and S02 had a run each. From S03 on, steps that stand on each other share one whole `pnpm verify` on the last commit that holds them: S03 to S05, S06 to S08, S09 to S11, S14, S15 and S12, S13 and S16 (S12, S13 and S16 go last, by order 1343: the first version of the owner's websites does not need them). Each keeps its own independent review and its own checks, typecheck, lint and check green on its own commit. `bash autobuild/handoff/TWS3/after-review.sh <the ids>` runs it with every KPI command of their briefs and writes the line `Verify: exit 0, code <hash>` into each of their review reports; the gate of the last step asks for that line for the present code in all of them. Until then `state.json` may call the earlier ones done, but none is reported done. A red belongs to the whole stack until its step is found.

**From 2 January 2027 (order 1574; a whole verify takes about 100 minutes on this machine, a run of GitHub about 40):** for the stacks S14 S15 S12 and S13 S16 a whole green run of GitHub on the pushed commit that closes the stack stands in place of the local `pnpm verify`. The gate of the NEXT step asks GitHub for it by autobuild/handoff/TWS3/github-green.sh; that step may be built meanwhile, not closed. The KPI commands of the briefs, each step's own checks, typecheck, lint and check stay local. No line written by hand counts. Runs of the lane go first: when one waits for a machine, ours is cancelled and started later. A red is looked at, never waved through.

**From S16 on (2 January 2027):** the order is S16, S17, S13, S18, S19. GitHub's run proves the state each of them was built on, merges included (`github-green.sh <closed step> <next step>`), S18's own gate asks for the run on the last code; the KPI commands run here. S13 is built only if S17 is closed by about 10:00 UTC that day, else it goes to the follow-up TWS3B, and the closing says what is missing then.

## Where the track starts

- The law: ePrivacy Directive art. 5(3), in Sweden lag (2022:482) 9 kap. 28 §: storing on or reading from a device needs information and consent, except what is strictly necessary for what the visitor asked for. The EDPB's guidelines 2/2023 count identifiers in links and scripts that send data back.
  No Swedish statement was found that frees statistics or tests, so both need consent there.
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

## Contracts of this track

One place for every name two steps share. Where the code that exists forces another shape, the step that builds it says so under "Deviations" and corrects this section's reader in "Plan changes needed".

**Words both sides know**, `packages/site/src/client/words.ts` (pure: no DOM, no clock, no import; a browser place of the script, re-exported by `@erp/site`):

```ts
export const ANSWER_COOKIE = '__Host-vs_c';
export const VISITOR_COOKIE = '__Host-vs_v';
export const WORDING = 1;                       // raised when the text of the question changes its meaning
export interface Answer { wording: number; day: string /* YYYYMMDD, UTC */; what: 'none' | 'stats' | 'all'; basis: 'yes' | 'over' | 'no' | 'unasked' }
export function writeAnswer(a: Answer): string;                  // '1.20261231.all.yes'
export function readAnswer(cookies: string | null): Answer | null;   // of document.cookie or the header Cookie; anything malformed is null. It looks at the form alone and needs no clock: a day in the future is judged by `standing`
export type Standing = 'track' | 'quiet' | 'stale' | 'none';
export function standing(a: Answer | null, today: string, signal: boolean): Standing;
// 'over': a yes given on this site by hand while the browser signalled a refusal. With `signal` only such a yes that still holds is track;
// everything else is quiet. Without `signal`, 'over' counts as 'yes'.
// none: no answer, or a yes (or "unasked") of an older wording or 365 days old. track: 'stats' or 'all' that holds.
// quiet: a refusal of this wording, younger than 183 days: no question, no request. stale: any other refusal, also one with a day in the
// future: it still forbids everything; it only allows to ASK again, where the law asks. A yes or "unasked" more than one day ahead of today is none.
export type EventKind = 'view' | 'seen' | 'depth' | 'click' | 'form' | 'sent';
export type Channel = 'ads' | 'campaign' | 'search' | 'link' | 'direct';
export const BEACON = {
  events: 40, perMinute: 60,                             // in one message; messages a minute of a visitor
  networkPerMinute: { line: 750, block: 1000 }, sitePerMinute: 3000,   // of a /56, a /48 and a whole site, in one process; an address has 600 by the route's limit
  link: 50, clicksPerVisit: 20, viewsPerVisit: 200, countedPerVisit: 200,   // the highest place of a link; what one visit can add to the sums
  refsPerPageDay: 200,                                   // different refs a page, version and day; beyond it the ref is 'other'
};
```

**One event** is a text `<kind>` or `<kind>:<ref>`: `view`; `seen:<section>`; `depth:25|50|75|100`; `click:<section or ->.<n>.<to>` (`n` 1 to 50); `form:<section>` (first field touched); `sent:<section>` (the browser's `submit`). `<section>` is the id of a section of the document, `-` the frame of the page; `n` is the place of the link among the links of that section, `to` one of `page`, `mail`, `phone`, `web`. A version never changes, so section and place name the link the document has. Given up = begun and not sent; nobody sends it, the figures say it. No text of an element, no value and no name of a field ever.

**What the script asks before it tells** (P1, P9 of the plan's review): directly before every message it reads the signal and the cookie again; unless `standing` says `track`, it throws away what waits. A signal beside an answer `stats` or `all` whose basis is not `over` takes that answer back, once. With the basis `unasked` it asks `GET /_s/where` once a page before its first event, and tells only on `track`.

**The message** to `POST /_s/v` is an ordinary form (`sendBeacon` or `fetch` with `keepalive`): `v` version, `p` page key, `e` once per event, and with `view` on an arrival only (`document.referrer` is not of this host) `from` (path and query of the page) and `ref` (the referring address). Without *advertising* the script sends only the path and `utm_*` values in `from`, and the server cuts both again.

**The answer** to `POST /_s/c`, an ordinary form through the door: `what` (`all`, `none`, `chosen`, `unasked`), with `chosen` the boxes `stats=1` and `ads=1` (`ads` without `stats` counts as neither), `language` (one of the document's), `fresh` (`1` or absent), `signal` (`1` or absent; only from the script, when it sees the browser's refusal signal; it makes a yes by hand `yes_over_signal`, cookie `over`, and changes nothing else), `from` (path and query) and `ref` (referring address), both only from the script. Its place is the page, section `consent`. Three rules of the door, chosen before the body is read: `unasked` when the address is `/_s/c?for=unasked`; else `consent-back` with a well-formed `__Host-vs_v`, `consent` without one. `what=unasked` belongs to the first and to nothing else, and the first takes nothing else (400). The script takes the ticket for `consent-back` when its cookie says yes, over or unasked. `unasked` alone takes a ticket younger than two seconds (`young`).

**Addresses**: `GET /_s/where` → `{ "do": "ask" | "track" | "nothing" }`; `GET /_s/c`; `POST /_s/c` and `POST /_s/c?for=unasked` → for the script `{ "do": "track" | "quiet" | "ask" }`; `POST /_s/v` → 204, or 200 `{ "do": "ask" }`.

**Server**, `packages/server/src/sites/consent/`:

```ts
// laws.ts, data: who asks
export interface LawLine { law: string; source: string; read: string | null /* day the source was read */; note?: string }
export const ASKS: Readonly<Record<string, LawLine>>;        // for people: the countries with a named law. Not asked by any code path but the test and the document
export const NOT_ASKED: Readonly<Record<string, LawLine>>;   // the only list that frees: ISO 3166-1 alpha-2
export function asksIn(country: string | null): boolean;     // true for everything that is not an own key of NOT_ASKED, null included
// country.ts
export const PROXY_HEADERS: readonly string[];               // a request that carries one came through a customer's own proxy: the country is the proxy's
export function countryOf(request: Request, host: { ownDomain: boolean; direct: boolean }, env?: NodeJS.ProcessEnv): string | null;
// two capital letters, or null: also null for an own domain that staff did not mark as direct, and with any of PROXY_HEADERS
// here.ts
export function asksHere(request: Request, site: SiteRef): Promise<boolean>;   // laws + country + the staff's setting; the one question every other file asks
export function refusesBySignal(request: Request): boolean;  // Sec-GPC: 1
// visitors.ts
export type VisitorStanding =
  | { state: 'known'; visitor: SiteVisitor; basis: 'yes' | 'yes_over_signal' | 'not_asked' }
  | { state: 'none' }          // no cookie, one that is none of ours, or a refusal signal and a basis other than yes_over_signal
  | { state: 'ask' }           // basis not_asked, and the law of where this request comes from asks
  | { state: 'gone' };         // a well-formed cookie without a row, read from the database, never from the 60 s memory
export function standingOf(request: Request, site: SiteRef): Promise<VisitorStanding>;           // a database that is away rejects; that is never 'gone'
export function readVisitor(request: Request, site: SiteRef): Promise<SiteVisitor | null>;      // for setVisitorReader: the visitor of 'known', else null
export function visitorToken(site: SiteRef, command: string): string;    // 32 bytes base64url: HMAC under a label of its own over tenant, site and ticket.command
export function visitorUnderLock(tx: TenantWriteTx, siteId: string, trace: VisitorTrace): Promise<VisitorTrace>;   // for setVisitorNow
// answers.ts
export interface GivenAnswer {
  site: SiteRef; ticket: Ticket; visitor: { id: string } | null;          // who the cookie says it is, of standingOf
  what: 'none' | 'stats' | 'all'; basis: 'yes' | 'yes_over_signal' | 'no' | 'not_asked' | 'signal';
  scripted: boolean; mayAdd: boolean;                                     // answered by our script; false for `suspect` or above a cap: no new visitor
  language: string; fresh: boolean; from: string | null; ref: string | null; country: string | null; now: Date;
}
export function giveAnswer(db: TenantDb, input: GivenAnswer): Promise<{ state: 'given'; answer: Answer; token: string | null } | { state: 'full' } | { state: 'reused' }>;
// full: a yes that may not add a visitor: nothing stored, no cookie. reused: other words with a used ticket: nothing stored, the route answers askAgain(site, sent)
// token: for the cookie of a NEW visitor, the same again for the same ticket; null: leave the cookie as it is, or end it when the answer is a refusal. With `what` 'none' always null
export type OnConsent = (tx: TenantWriteTx, given: { visitor: SiteVisitor; siteId: string; versionId: string; pageKey: string; fresh: boolean }) => Promise<void>;
export function onConsent(key: string, run: OnConsent): void;                                    // TWS6 adds its draw; empty is allowed
// back.ts
export function takeBack(tx: TenantWriteTx, who: { siteId: string; visitorId: string; all: boolean }): Promise<boolean>;
export function onTakenBack(key: string, run: (tx: TenantWriteTx, leads: readonly { typeId: string; recordId: string }[]) => Promise<void>): void;  // S20 adds TADI's setOriginConsent; empty until then
```

`packages/server/src/sites/visits/`:

```ts
export function foldBeacons(ctx: JobContext, options?: { now?: Date; most?: number }): Promise<JobResult>;     // fold.ts
export function tenantsWithRows(what: 'beacons' | 'any'): (databaseId: string, tenantIds: readonly string[]) => Promise<readonly string[]>;   // among.ts, for a schedule's `among`
export interface FoldedView { siteId: string; visitorId: string; visitId: string; versionId: string; pageKey: string; at: string }
export function markVisitOutcome(tx: TenantWriteTx, of: { siteId: string; visitorId: string; at: string; kind: string }): Promise<void>;   // S10; the fold calls it too
export function onVisitsFolded(key: string, run: (tx: TenantWriteTx, views: readonly FoldedView[]) => Promise<void>): void;    // TWS6 adds its units; empty is allowed
export function recordSiteStep(tx: TenantWriteTx, step: SiteStep): Promise<{ state: 'recorded' | 'repeated'; id: string } | { state: 'signup_missing'; id: null }>;   // steps.ts, Q45.315
```

`packages/db`:

```ts
export function insertBeacon(db: TenantDb, rows: readonly BeaconRow[]): Promise<number>;   // Q45.305; how many were written: a row whose visitor is gone is not
// source: whole only where the visitor's advertising holds under the lock and a whole one was given, else the cut one
```

`packages/jobs`: `defineSchedule({ …, among?(databaseId: string, tenantIds: readonly string[]): Promise<readonly string[]> })`: of the active tenants of a database for which the job would run, those this pass is for (Q45.306).

`packages/server/src/sites/door`: `DoorRule.young?: true`: this rule takes a first ticket younger than two seconds; absent, nothing changes. Only `unasked` has it.

**Locks**, one order in every writer, no exception: the visitor's row, then the beacons, outcome or step, then the visits, then the day sums in the order of their key. Whoever finds the visitor through another row reads that row first **without** a lock, locks the visitor (several in the order of their ids), then locks and reads the other row again. A retry after a deadlock is a net and nothing a test may lean on: tests run with the retry off and a deadlock is a failure.

**Lists** (`onTakenBack`, `onConsent`, `onVisitsFolded`) are `keyedList`s; `siteSeamKeys()` names their keys as `back:<key>`, `answer:<key>`, `folded:<key>`. A list that is empty is read by its keys first (a `keyedList` throws when it is empty); that it is empty is seen in `register.test.ts`, never silently.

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
- The gates are those of the last section of this page.
- Closing: `pnpm verify`, `pnpm test:e2e`, the KPIs below, K1 and K2, on the branch with the current `main` merged in.

## Requirements

- **Q45.301 Tables** (tenant). Each with `tenant_id` first in the key, `site_id` with a foreign key to `tenant.sites`, `tenant_fn.protect`.

  | Number | Table | Columns beside `tenant_id` | Restore |
  | --- | --- | --- | --- |
  | 4520 | `site_visitors` | `id`, `site_id`, `token_hash` (64 hex, unique with tenant and site), `basis` (`yes`, `yes_over_signal`, `not_asked`), `scripted` (answered by our script), `marketing`, `landing` (2,000), `referrer_host`, `landed_at` (of the answer), `country`, `stage jsonb` (`{}`: the stage by the id of a test, TWS6), `skipped jsonb` (`[]`, TWS6), `created_at` | `keep` |
  | 4521 | `site_consents` | `id`, `site_id`, `visitor_id` (null for a refusal without a visitor), `at`, `basis` (`yes`, `yes_over_signal`, `no`, `not_asked`, `signal`, `on_request`), `statistics`, `marketing`, `wording`, `language`, `country`. Rows are only added; a trigger refuses every change, and a deletion of a row younger than 25 months | `keep` |
  | 4522 | `site_beacons` | `id`, `site_id`, `visitor_id`, `version_id`, `page_key`, `at`, `events jsonb` (an array, at most 4,000 bytes), `source jsonb` (null, or `{ from, ref }` as cut by the server). No foreign keys but the site; a trigger refuses a change | `transient` |
  | 4523 | `site_visits` | `id`, `site_id`, `visitor_id`, `started_at`, `ended_at`, `pages int`, `first_page`, `version_id` (of the first page), `landing_page` (path), `landing` (whole, only with *advertising*), `counted jsonb` (what this visit has added to the sums already; emptied when it is a day old), `utm jsonb`, `platform`, `channel`, `referrer_host`, `outcome` (what it led to first: `lead`, `booking`, `sale` or a step of Q45.315) | `keep` |
  | 4524 | `site_days` | `site_id`, `day`, `version_id`, `page_key`, `kind`, `ref` (`''` for none), `n bigint`; all but `n` are the key. Kinds: `visit`, `arrival` (ref: the channel), `view`, `seen`, `depth`, `click`, `form`, `sent`, `outcome` (ref: `via`). No person in it | `keep` |
  | 4525 | `site_steps` | `id`, `kind`, `source_id` (unique with `kind`), `subject_id`, `site_id` (null: signed up without a website of ours), `visitor_id`, `visit_id`, `version_id`, `at`, `amount_minor`, `currency` | `keep` |

  4526 to 4529 stay free. No function of the database looks across tenants: which of them have rows is asked one by one (Q45.306). The feature key `sites.tracking` starts off and says that it needs `sites.core`.
- **Q45.302 The question** in the page's language, from the catalog of `@erp/site`: two purposes (*statistics and improvement*, *advertising*, the second only together with the first, and the text says so), "Accept", "Refuse" and "Choose" alike and on one layer, nothing ticked, no blocking of the page, reachable by keyboard, never taking the focus by itself, a footer link to change it. It stands hidden in the page, the same for everybody, and the script shows it. Without script there is no beacon and nothing to ask for: the footer link leads to `GET /_s/c`, a `no-store` page
  that shows the present answer and can change it with the same form. Asked again after 365 days, after a refusal after 183, or when `WORDING` changes; and only where the law asks (Q45.314). A refusal that ran out still forbids everything until a yes is given.
- **Q45.303 Cookies.** `__Host-vs_c` (the answer: wording, day, purposes, basis; only after an answer or where nothing is asked; **readable by our script**, because kept pages are the same for all; it identifies nobody; 365 days, a refusal 400, the longest a browser keeps one); `__Host-vs_v` (32 random bytes, only with *statistics*, 365 days, not prolonged; the database holds the SHA-256). `HttpOnly`. Both `Secure`, `SameSite=Lax`, `Path=/`, always set by the server.
  The server trusts only `__Host-vs_v` and its row. Without a yes, where the law asks, nothing else is stored or read, and no beacon is sent. A cookie of a visitor whose row is gone means that everything was taken back: the next answer ends it and sets the refusal.
- **Q45.304 Answers.** `POST /_s/c` through `openDoor` with one of three rules ("Contracts"), so that automatic answers never use up what a person needs: all `perAddress: { window: 3600, max: 300 }`, `perSite: { window: 3600, max: 24000 }`, `usedBy: 'door'`; `consent` and `unasked` with `proofAfter: 5000`, `consent-back` with `proofAfter: 24000`; `unasked` alone `young: true`, because nobody types there and the first two seconds of a visit, with the advertisement it came from, would be lost. One `commitChange` (visitor, consent, landing).
  **Once by the words**: `claimCommand` with the ticket's command and the object ``{ kind: 'site.sending', id: `${siteId}:${ticket.digest}` }``, as the head of door/index.ts says. The same words again: the first answer. Other words with a used ticket (refuse, Back, accept; or accept, no reply, Back, refuse): nothing is stored and the person is asked again (`askAgain`), never told the first answer; and no answer `none` ever carries a token.
  **The token** is made from `ticket.command` by a keyed HMAC, so the same ticket always gives the same visitor and the same token; it is never changed by a later answer. A ticket whose visitor is gone meanwhile (a slow yes after a no) sets no yes: the answer is the refusal. The script sends answers of all tabs one after the other (Web Locks). Two tabs that answer at the very same moment all the same make two visitors, and the browser keeps one: the other never sends anything, and the hourly pass deletes it (Q45.310).
  **`suspect` means "no new visitor"**: nothing is stored, no yes cookie is set, the script is quiet and tries again on the next page, and a person reads that it could not be saved. A script above `proofAfter` solves a sum and is trusted, so a campaign is counted up to 20,000 new visitors an hour a site and 60,000 a tenant (`countDoor`, for `unasked` and for a yes apart, so that the automatic ones never throw away a real yes). Half of `perSite.max` (12,000) lies below that cap, and from there on the door gives an IPv6 /56 1,500 more and a /48 7,500: one network alone ends at 19,500 and cannot use the cap up. 2,000 consent rows an hour a site for refusals without a visitor, above it the cookie is set and nothing written. A withdrawal of an existing visitor has no cap of ours and does not ask whether the page's version still stands.
  The landing address comes from the page only with *advertising*; with *statistics* alone only `utm` values and the path. The same change calls the list `onConsent`, into which TWS6 puts its draw; `fresh` says that nothing was typed and the visitor had not scrolled past the first screen.
- **Q45.305 Beacons.** `POST /_s/v` takes the message of "Contracts": the origin checked with `isFromHost`, the body read with the door's `readForm`, no ticket. At most 60 messages a minute a visitor, counted in the process (`createMemoryRateLimiter`) and again when folding, which drops what is above; no counter in the database, since every page view would write one. A site takes at most 3,000 a minute in a process, of which one address has at most 600, an IPv6 /56 750 and a /48 1,000, counted before the site (`senderOf` of the door): what a network is refused is not counted against the site, so a stranger from elsewhere is still heard. One row to `site_beacons` by the named helper `insertBeacon` in `packages/db`, one fixed statement that reads the visitor's row `for share`: no row for a visitor who is gone, and the cut source when advertising is off or no whole one was given, so that a consent taken back a second ago holds although the reader's copy is older. Without audit row, the exception to "writes only through `commitChange`" (below, "Frozen clauses changed").
  Only the form of an event is checked here; whether the version, the page and the section exist is checked when folding, and what does not is dropped. What a stranger sends therefore stands at most 25 hours, and only in the working table.
- **Q45.306 Folding.** Job `sites.visits`, once a minute **only for tenants that have beacons**: the pass that claims the schedules holds the active companies of its database already; for those with the feature it asks each, in its own tenant context and one small indexed read, whether it has a row (`among`), at most 4 at once. By hand on 31 December 2026: 5,000 such transactions one after another took 0.9 s on this machine, on an empty table. A company whose question fails, or that is not reached within 20 s, gets its job as if there were no question. No function of the database sees more than one company. Queue `bulk`, so that it never stands before a company's workflows; feature `sites.tracking`, account `records` (a company that does not pay has its site online), `mayWait`. At most 1,000 rows a change, several changes a run, each one `commitChange` with one audit row of numbers, short enough that a withdrawal waits for it within the website's limit of 2 s. One fold a tenant at a time (`pg_try_advisory_xact_lock`).
  The order: the ids of the oldest beacons without a lock; their visitors `for share`, in the order of the id; the beacons again, `for update skip locked`; dropped: those of a visitor who is gone, of a version, page or section this document does not have (the section must stand **on that page**), above 60 a minute of a visitor, older than 22 hours. The site's ceiling is the route's alone: here it could not tell a flood's messages from a stranger's. The fold never changes a visitor's row. A visit ends after 30 minutes of silence and belongs to the day (UTC) it began.
  **What one visit can add**: `seen`, `depth`, `form`, `sent` and a visited page count once a visit, page, version and ref, whatever is sent and how often; views at most 200, clicks at most 20 a visit; at most 200 different refs a page, version and day, then `other`. The fold does this, never the script, so a hostile visitor adds no more than a busy one and the table of sums has a ceiling. The source of an arrival gives the visit `utm` (the five known names, 200 characters each), `platform`, `channel`, host and path; its `landing` keeps the whole address, click id included, only with *advertising*.
- **Q45.307 The reader** `standingOf`, and on it `setVisitorReader`: cookie → hash → visitor of this tenant and site, a found one kept 60 s in the process; its landing address is that of the newest visit that has one, else that of the answer. `Sec-GPC: 1`: nobody, but for the basis `yes_over_signal`. A visitor with the basis `not_asked` who comes from a country that asks: nobody, until he or she answered.
- **Q45.308 Origin of an outcome.** *Before TADI:* the visit gets its `outcome` on `site.outcome.recorded` (job `sites.visit-outcome`, queue `bulk`, feature `sites.tracking`, account `records`), from the job and from the fold, whichever comes second; `site_days` counts every outcome once, with or without consent; `landing` of an outcome is emptied 30 days after it, lead or not. *With TADI:* the origin is written by a job on `site.outcome.lead`: `recordOrigin(tx, { typeId: lead_type_id, recordId: lead_record_id, … })` **on the lead, for all three kinds** (by `via`: `website_form`, `website_booking`, `website_sale`, and `website_chat` for a lead from the chat, new entries in `sources.json`), never on the booking and never on an order, which is no record.
  Source key = the outcome's id, `at` = the outcome's time, and the consent as it is **at that moment**: the job reads the outcome without a lock, locks the visitor through `visitorNow`, then the outcome, reads it again, and writes `granted` only if the outcome says `granted` **and** the visitor's row still exists with *advertising* and a basis that is a yes (`yes`, `yes_over_signal`); `unknown` for the basis `not_asked` (nobody was asked: TADC then lets only the platform's own click id leave, never a hash of a person); else `denied`. It corrects the outcome likewise, then empties its `landing`. A lead with two outcomes has two origins, as TADI allows.
- **Q45.309 Taking it back.** By `/_s/c` with a refusal, also where nothing was asked, in every mode of the site and with `sites.tracking` off. One `commitChange`: (1) lock the visitor's row `for update`; (2) read the leads of its outcomes; (3) `consentTakenBack`, which runs the list; (4) `onTakenBack` with these leads (with TADI: `setOriginConsent(…, 'denied')`); (5) delete the visitor, its visits **and its beacons**, or, if only *advertising* was taken back, set `marketing` to false and cut `landing` of the visitor to path and `utm` values. Then `__Host-vs_v` is
  ended, and `__Host-vs_c` holds the refusal, so that the question does not come back at once. The consent rows stay as proof. The list, one line each in the track that owns the table: outcomes (TWS1), steps (this track), entries (TWS8), chats (TWS17). This track names no table of others; the consent cases of tracks that are in this branch run against the real visitor in S14, and a track merged after it does so itself.
  **Nothing can slip past.** Whoever writes a trace asks `visitorNow` under the same lock: before the withdrawal, its row is there to be cleared; after it, the row of the visitor is gone and the trace is written empty. If the database ends one of two for a deadlock, that change is run again.
- **Q45.310 Kept**: beacons at most 25 hours, also when the fold is stuck or the feature off: the hourly pass deletes them after 22, because on a database that sleeps a pass can come just under two hours after the last (`mayWaitDue`); visits 90 days (400 with an outcome or a step), landing and referrer 90 days after the arrival, visitors 400 days; one that was made by the script 1 to 24 hours ago and has no visit, beacon, outcome or step is taken for the lost twin of two answers at once and deleted. An older one is never judged so (its visits end after 90 days, its yes after 365), nor one made without script, which never sends a beacon; consents 25 months, sums and steps as long as the site. The cleaning is one **hourly** job of the queue `bulk`, in slices, under `core` and only for tenants that have a row (`among`): it goes on when `sites.tracking` or `sites.core` was switched off. These numbers stand once, in code; the clause, the privacy text and the documents say the same.
- **Q45.311 Never**: the visitor's address in a row or log, a fingerprint, a script or picture of another company, a text the visitor typed, the text of an element.
- **Q45.312 On the tenant's request.** `siteVisitors.forget({ typeId, recordId })` (feature `sites.tracking`, grant `customize`; the record is read with the caller's own store first) does the same as a withdrawal for the visitors of that lead's outcomes, basis `on_request`, when a person asks the company instead of the site. The visitor's own browser then learns it by Q45.303 and stays quiet. `eraseSitePerson` does it first, before every line of its list, whatever the key.
- **Q45.313 Where the law asks, as data.** `consent/laws.ts` holds the lists with law, source and the day each was read. **Only a country in `NOT_ASKED` is free; every other one asks**, also one nobody thought of, an unknown one and none. `NOT_ASKED` starts with one line, the United States: no federal law asks before a cookie of a website's own; the laws of the states give a right to refuse, which a browser's signal exercises (California Civil Code 1798.120 and 1798.135). `ASKS` names the 27 states of the EU and its outermost regions with their own codes (Directive 2002/58/EC art. 5(3)), Iceland, Liechtenstein and Norway (the same by the EEA Agreement), the United Kingdom
  (PECR 2003, regulation 6) and Switzerland (Telecommunications Act art. 45c with the data-protection commissioner's guide of 2025; stricter than the wording of the act, chosen so). A country is added to `NOT_ASKED` only with a named law whose text was read.
- **Q45.314 How the script learns it.** The page is kept and the same for everybody, so it says nothing about the country. The script, only when the standing of the answer is `none` or `stale` (with a refusal signal it never is), asks `GET /_s/where` without cookies (`credentials: 'omit'`); the answer is `no-store` and the server stores nothing. `track`, for somebody without an answer, means: fetch a ticket now and send `unasked` at once, without the two seconds. The ticket of a question is fetched at the first pointer or focus **inside** it, never when it is shown: before that only `where` leaves the browser. The country comes from one header the hosting network writes: `CLIENT_COUNTRY_HEADER`, by default `x-vercel-ip-country` when `VERCEL` is `1`, else none, and then the country is unknown.
  **Behind a customer's own proxy the country is the proxy's.** So on an own domain the answer is always `ask`, unless staff marked the company's own domains as reaching us directly (setting `sites`/`visits.own_domains_direct`, staff only, off); addresses below `SITES_DOMAIN` use the header. And a request with any header of `PROXY_HEADERS` asks everywhere: `cdn-loop`, `cf-ray` and the eight names Vercel's page on proxies gives for its supported providers (`cf-connecting-ip`, `fastly-client-ip`, `x-gcp-connecting-ip`, `cloudfront-viewer-address`, `incap-client-ip`, `true-client-ip`, `x-azure-clientip`, `x-f5-true-client-ip`; `https://vercel.com/docs/security/reverse-proxy`, read 31 December 2026).
  `forwarded`, `x-forwarded-for` and `via` are not used, because the hosting may write them itself. Until the live check 12.TWS3-2 is done this asks more often than the law does, the owner's own website on its own domain included.
  `ask`: the question is shown. `track`: the script sends `POST /_s/c?for=unasked` with `what=unasked`; the server works the country out again itself, and answers 409 `{ "do": "ask" }` if it asks. The consent row and the visitor then have the basis `not_asked`, both purposes on. `nothing`: a refusal signal, the mode `pages`, or the feature off. A forged header reaches only the forger: no answer is kept, and another site's page cannot add a header to a visitor's request without a preflight nobody answers.
  **A refusal signal is a refusal everywhere**: nothing is asked, stored or sent, and one that appears after a yes takes it back, once (basis `signal`). Only a yes the person gives on this site by hand afterwards, by the footer link or on `/_s/c`, where the page says that the browser asks not to be tracked, wins over it: cookie `over`, basis `yes_over_signal`. The signal then takes nothing back until that yes ends. Whether the signal should stop only advertising in countries that do not ask is a question to the owner in 12.TWS3-1; this is the default.
- **Q45.315 After the site.** A closed list of steps, `signup`, `first_use`, `payment`, `renewal`, `cancelled`, in `site_steps`, written by one function `recordSiteStep(tx, step)` in the tenant whose website it was (the owner's company, tenant one). `subjectId` is who signed up. **Every** signup is recorded, `siteId` null for somebody who never came by a website of ours; with consent it names the visitor and takes the newest visit and its version. A later step finds site, visitor and visit at the subject's signup and passes the visitor through `visitorNow` too.
  A step whose signup is not there yet answers `signup_missing` and writes nothing: **the caller must try again**, so its job fails or comes again until the signup is there; no payment is lost silently. The same (`kind`, `sourceId`) twice is one row. Consent taken back empties visitor and visit. **Nobody calls it yet** ("Out of scope" says who must).
- **Q45.316 For the company.** `siteVisitors.figures({ siteId, from, to })` (grant `customize`, at most 366 days), the minimum, which TWS13 extends: totals (visits, page views, arrivals by channel, outcomes, forms begun, sent and given up), the answers to the question (yes, no, not asked), and one table by page and version (visits, views, how far they read, clicks, parts seen as a number, forms). **Under 5 visits in the chosen time only the totals, and the answer says so.** One screen *Website visitors* shows it and has *Forget a visitor*. What the site *brought* (leads, customers, money, campaigns) is TWS13's.
- **Q45.317 Words for the refusals.** Every reason a procedure of the websites answers (`site_changed`, `site_other_content`, `site_stopped`, `site_waits_for_staff`, `site_check_missing`, `site_version_live`, `site_no_previous`, `site_no_version`, `site_limit`, `site_image_gone`) has a text in the catalog, namespace `sites`, found by one helper; a test fails for a code without one. `site_not_a_person` is answered as `FORBIDDEN` and `site_presentation_only` is told to visitors by the site's own catalog.
- **Q45.318 In each mode of the site** (`siteMode`).

  | Mode | Question, "not asked here", beacons | Taking back |
  | --- | --- | --- |
  | `open`, `presentation` | as above | yes |
  | `pages` (the company is shut out, staff keep the site online) | nothing new: the page does not start the module, `/_s/where` says `nothing`, a yes gets 403 `site_presentation_only`, beacons 403 | yes: the route of `POST /_s/c` has `goesOn: true` and takes a refusal only |
  | a private preview | nothing; a look before going online is no visit | not needed |

  `GET /_s/ticket` goes on handing out tickets in `pages`: the withdrawal needs one. The routes of `/_s/c` have no feature key, so a refusal also works after `sites.tracking` was switched off; the footer link stands while the feature is on.

## Honest weak points, for the owner and the reviewers

- On an own domain everybody is asked until staff marked it (Q45.314): more questions than the law wants, fewer visits counted.
- The country is that of the address: a VPN, a company network or a traveller can be told wrong, both ways. A visitor tracked as "not asked" who is seen from a country that asks is asked there (Q45.307), what was kept before stays until it is taken back or runs out.
- A company in the EU is bound by the GDPR for visitors from everywhere. "Not asked" rests on the information in the privacy text and the right to refuse, not on consent; no bar tells the visitor on arrival. That is the owner's order; the risk is written into 12.TWS3-1.
- In the United States some states ask a consent for data on health and for children (for example Washington's My Health My Data Act). A clinic's or a children's site needs the question everywhere: not built, named for the owner.
- A browser keeps a cookie at most 400 days. A refusal where nobody is asked therefore ends after that time, and the script cannot know it.
- Whether the hosting network throws away a country header a visitor sends is not said in its documentation (`https://vercel.com/docs/headers/request-headers`, read 31 December 2026). It would only change the forger's own question. The live check is 12.TWS3-2.
- The door takes a ticket for a person's answer after two seconds, and it is fetched only when somebody touches the question: an answer pressed at once is sent up to two seconds later, and who leaves before that is asked again. The page says "saving" until it is done.
- A yes by script whose first page view never arrives (the page closed, the network gone) looks like the lost twin and is deleted within a day; the browser's next page view then ends as a refusal. Rare, and to the side of not tracking.
- Several networks together, two /48 for example, can still use up a site's hour for new visitors: then nobody new is tracked, nobody is refused anything else, and a real yes is told that it was not saved.
- A browser without Web Locks (before 2022) can end with a yes when two tabs answer differently within the same second.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWS11 consent, part `consent` (before TADI) | 5,000 generated visits from countries that ask, that do not and unknown ones, without, with and with withdrawn consent, with and without the refusal signal, with and without script: 0 cookies beyond those named, 0 rows or beacons without a yes where the law asks, 0 rows `not_asked` from a country that asks, 0 rows of the visitor left after withdrawal, `site_consents` apart; consent taken back before, during and after the writing of an outcome and of a step, and while beacons are written and folded: 0 outcomes or steps that still say `granted` or hold the visitor or landing; 0 answers, addresses, landing addresses or visitor ids in the audit log and the events, read as `erp_admin`; 0 questions asked again too early; 0 answers of two tabs, late or repeated, that end other than the person's last one; 0 deadlocks. The visitor's id is searched in **every** tenant table with a uuid, text or jsonb column | `node tools/kpi/sites.mjs --only KWS11 --gate` |
| KWS11, part `origins` (waits for TADI, S21) | the same histories with the job of the origin: 0 origins `granted` without a yes that still stands, 0 origins `granted` on the basis `not_asked` | the same command, once the part is there |
| KWS12 visits at scale | 10 million beacons of 5,000 tenants through the real queue, with killed jobs and a hostile flood: every beacon in exactly one visit or dropped for a named reason, every event counted once, the sums below their ceiling (**hard**: a miss ends with exit 1); p95 at most 5 s a tenant and tick, and an automation job beside it waits no longer than without it (**recorded**; a miss is written as NOT MET and stops nothing) | `… --only KWS12`, without `--gate` (10,000 in `pnpm verify`) |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until staff switch `sites.tracking` on. Then visitors of a site see the question where the law asks for it, everywhere a footer link to say no, and the admins of the company a screen *Website visitors*. With the feature off there is no question, because nothing is stored.

## Independent review

**Changed on 1 January 2027 (order 1420): the review of S17 runs on Opus, high, and is owed on Fable (autobuild/FABLE_OWED.md).** **Fable, high**, once before TADI (the review of S17) and once, small, after it (the review of S21). Before TADI, and nothing else: can a cookie, token, ticket, beacon, version, section or id of one tenant, site or person count for another? Is `tenant.site_beacons` reachable by any other path than `insertBeacon`, the fold and the deletions, and is the clause as narrow as it says? Who reads or deletes what through `siteVisitors.*`? Can `recordSiteStep` write into the wrong company or tie a stranger's visitor to a signup? Does the field `young` of `DoorRule` change anything for a rule that does not name it, or let `unasked` be used for more than it says? The other questions of an attacker (before the yes, after the no, the country, load, the words) are answered by S17 on Opus, and that is final.

## Frozen clauses changed

Clause 5.1 of `docs/contracts/tenancy.md` ("`commitChange` is the only code that opens a writable tenant transaction, besides …") **gets one more named exception**: `insertBeacon(db, rows)` of `@erp/db`, which opens a transaction of the tenant, reads and locks (`for share`) the rows of `tenant.site_visitors` the beacons name, inserts into `tenant.site_beacons` and changes nothing else, and writes
no audit row and no event. Reason: a page view is no change of the tenant's data but a working row that lives at most 25 hours; one audit row a view would be 10 million rows a day that are kept seven years. The change that makes visits of them goes through `commitChange`. The precedent of the request counters does not cover it: those are platform rows.
The helper stands beside `runOutboxTransaction`; the test that keeps the list of exports (`packages/db/test/write-path/exports.test.ts`, not frozen) names it. The clause, the reason and the `CONTRACT` line in `docs/DECISIONS.md` are written in S02, whose review is named in that line; S17's review reads it once more.
No other clause changes: the track adds no function a client may call, so 1.4, 1.5, 2.1 and 2.2 stay as they are. The rights on the tables go into `packages/db/test/client-role.extras.json`, which is not frozen; `client-role.allow.json` stays as it is.

## Owns

`packages/server/src/sites/consent/**`, `packages/server/src/sites/visits/**`, `packages/server/src/procedures/site-visitors.ts`, `packages/api-contract/src/contract/site-visitors.ts`, `packages/server/src/assistant/rules/siteVisitors.ts`, `packages/site/src/client/{words,consent,visit}.ts`, `packages/site/src/render/consent.tsx`, `apps/site/server/routes/{consent,visit}.ts`, `apps/client/src/views/websites/**`, `apps/client/src/screens/websites.visitors.tsx`, migrations 4520 to 4529, `tools/kpi/sites/kws11*` and `kws12*`, `e2e/site-visits.spec.ts`; entries in `origins/sources.json` (S20).

**Changed in files of others**, each as small as it can be:

- TWS1: `sites/visitor.ts` (`sealed`: a visitor who was not asked keeps the whole landing address), `sites/register.ts` (one line each, and the three kinds of keys in `siteSeamKeys`), `sites/addresses.ts` and `sites/pages.ts` (the page names the module, and its key knows it), `sites/settings.ts` (one staff-only setting), `sites/erase.ts` (the visitors are forgotten before the list runs), `sites/index.ts`.
- TWS18: `sites/door/rules.ts` (three lines, and that `young` is that of the line), `sites/door/counters.ts` (one optional field of the type `DoorRule`), `sites/door/index.ts` (one condition: a young ticket passes for such a rule), `sites/door/keys.ts` (one derived key, as a function, so that no other request pays for it).
- TWS7: `part.ts`, `render/frame.tsx`, `render/page.tsx`, `css.ts`, `client/modules.ts` (one line), `parts/legal/topics.ts` (one entry), the three catalogs.
- Jobs: `packages/jobs/src/registry.ts` and `schedules.ts` (`among`: which of the tenants of a pass a schedule is for), `jobs/index.ts` (one line), `automations/exceptions.json` (two names).
- Pinned lists in tests, each with its reason: `packages/api-contract/test/contract.test.ts`, `packages/db/test/tenant-tables.test.ts`, `packages/server-admin/test/export-delete/export-delete.test.ts`, `packages/jobs/test/sleep.test.ts`, `packages/server/test/billing-stage/matrix.test.ts`, the four on module settings.

TWS8 (chain F, at the same time) adds lines to `routes/index.ts`, `register.ts`, `features.ts`, `feature-keys.ts`, `tenant-tables.ts` and `client/modules.ts`: one line each, in the order of the key.

## Out of scope, and who does it

- **Calling `recordSiteStep`** (words for the chain session, repeated in S10's report):
  - **TWS15 adds one step**: a job in tenant one for each signup of a company, whether it came by the website or not, with `siteId` and `visitorId` from the token TAB5 reads at `signup.start` when there is one, else null; and one job on the platform's own events that records `first_use`, `payment`, `renewal` and `cancelled` with the id of the event as `sourceId` and the new company as `subjectId`. On `signup_missing` the job comes again; it never ends as done. Never inside the signup or the payment itself.
  - **TWS13 adds one line** to its figures: steps by version, campaign and day, with amounts by currency, read from `tenant.site_steps` beside `site_visits`; it extends `siteVisitors.figures` instead of a second procedure.
- **TWS8 (and TWS2, TWS10, TWS17)**: a job that copies a trace locks the visitor first (`visitorNow`), then its own row, and reads that again; an entry locked first would wait crosswise with a withdrawal.
- Sending results to platforms (TADC), what the site brought: leads, customers, money, campaigns (TWS13), tests and proposals (TWS6, TWS14), forms (TWS8).
- The screens *your website* and *address* (TWS1's debt, placed by the chain session). The texts of Q45.317 are ready for them.
- `views.*` of part 60: when TBLK2, TBLK5 and TBLK6 are in `main`, TBLK12 converts *Website visitors*; `siteVisitors.figures` already answers in one call.
- A setting "ask everywhere" for a company that wants it, the time spent on a part, the field at which a form was given up: not asked for.

## Decisions taken by default

- Consent is asked only where the law asks; everything but a named free country asks; only the United States is named at the start.
- "Not asked" is told to the advertising side as `unknown`, never as `granted`.
- *Advertising* only together with *statistics*: without an identifier there is nothing to pass on.
- Own consent dialog: the libraries looked at set their cookies in the browser, where scripts can read them.
- The question stands hidden in the page and is no pop-up of the script: one markup for the page and for `/_s/c`, texts from the catalog on the server.
- Every answer is one audit row with ids and codes; a refusal without a visitor is one consent row that names nobody.
- One narrow table of day sums with kind and ref instead of a column a figure.
- Given up is worked out, not sent. A link is named by its section and place, not by its text or address.
- What is seen, read and begun counts once a visit and page, not once a page view: no number of a page view crosses the wire, and nobody can add to the sums by repeating.
- Which companies have page views is asked of each by itself: a function that sees all of them, or a mark on the platform, would cost a new way past the borders between companies and save about a second a minute.
- The browser's refusal signal is a refusal everywhere; a yes given by hand on this site afterwards wins over it.
- The token is made from the ticket and never changed: a lost or doubled answer cannot leave a visitor nobody can take back.
- A lead without consent still arrives, with less about its origin.

## Gates

**At the build** (`checks` in plan.json): the report's `STATUS: DONE`, the step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. **After the review, once, on the final code:** the commands under "After the review" in the step's brief, run by the orchestrator: every test of the packages the step touches and of those that use them (order 1263), or the whole `pnpm verify` (at S02, S05, S08, S11, S14, S17, S18 and S21: never more than three steps apart, at the acceptance and at the end).

The first check of every step reads one line of the review report, `Package tests: exit 0, code <hash>, …` or `Verify: exit 0, code <hash>, …`. It passes while there is no review report, so it binds at the review's gate alone, and only for the code as it is then. The hash is of every file outside autobuild/ and docs/, tracked or new, by this command, word for word:

```sh
git ls-files -coz --exclude-standard -- ':!autobuild' ':!docs' | xargs -0 sha256sum 2>/dev/null | LC_ALL=C sort | sha256sum | cut -c1-16
```

**The orchestrator's procedure.**

1. The build's gate as ever. Then the review runs. Neither the builder nor the reviewer runs the long suites or writes the line.
2. The reviewer has ended: `mkdir -p .tmp; nohup setsid bash autobuild/handoff/TWS3/after-review.sh <step id> > .tmp/after-<step id>.log 2>&1 &`, as one background command to wait for, nothing beside it, not across midnight UTC. The script builds `erp_test` anew, runs the commands of the brief one after another, and writes the line only when all ended with 0 and the code is the same as before. If a report of this track already has `Verify: exit 0` for the very same hash, it takes that run over (order 1214).
3. The line is there: the gate. **It is red: no gate yet.** The output goes to the reviewer that is still there (else to a fresh agent, `opus` at `high`), which repairs and adds to the review report; then point 2 again. So the gate never counts a failed review for a long suite.
4. **GitHub's run in place of a local `pnpm verify`** (order 1031), only when the review changed no code (`git status --short -- ':!autobuild' ':!docs'` is empty), for only then does the pushed head hold this code. GitHub runs `pnpm verify` and the browser suite and no KPI. So the orchestrator writes one line into the report, `GitHub verify: exit 0, code <hash>, run <id>`, and then starts the script of point 2 as ever: it takes that line in place of `pnpm verify` alone and runs every other command of the brief itself.
   **Only the script writes `Verify:` and `Package tests:`**; no agent and no orchestrator does. The line `Browser suite:` is the orchestrator's.
5. **Fable is never asked twice** (S17 and S21). `max_attempts` is 2, so no build goes up to it; a builder's BLOCKED is answered with `replan`, never with `retry`, which would take the strongest model. Before the gate of the review the orchestrator copies the review to `autobuild/reports/<step id>.fable.md`, because a further try deletes it. If the gate still fails, the second try, and a third, is started with the printed fields but `model: opus`: it repairs what failed and takes the findings of the copy over.
   Any other step that comes to a third try of its review is started on `opus` too. At a third failure the script keeps the build unreviewed: the orchestrator then stops the run (`ab.mjs pause`) and tells the chain session, and goes on with nothing that depends on it.

S15 and S16 touch `tools/` alone; when a repair in a package was needed there, its brief says what is run besides. A condition on changed files counts new files too, and without a commit to compare with the command runs.

**When S16 fails for good** its files (`tools/kpi/sites/kws12*`, `tools/kpi/test/sites-visits.test.ts`) are taken out of the branch by the `replan` that gives it up. S18 and the documents then go on, KWS12 is not asked for, and both say that it is missing.

## Closing without TADI

After S19 the track can close and land, with `sites.tracking` off. S20 and S21 are then taken out of the plan (`replan`) and become a follow-up of the chain session, with their two briefs. What is missing then, and is written in docs/BUILD_REPORT.md: the origin of a lead that a website brought (`recordOrigin`, Q45.308 *With TADI*), telling the origins of a withdrawal (`setOriginConsent`; the list `onTakenBack` is empty, which hurts nobody, because no origin comes from a website before), KWS11 part `origins`, and with them every result for an advertising platform from a website. Everything else, the question, withdrawal, visits, figures and steps, is whole.

## Steps

| Step | Title | Build | Review | After the review | Needs | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWS3S01 | What exists, the closed lists and the pure rules | opus, high | opus, high | packages | | Q45.303, Q45.305, Q45.313, Q45.314 |
| TWS3S02 | Six tables, the feature key, and the one write without an audit row | opus, high | opus, high | whole | S01 | Q45.301, Q45.305, Q45.306 |
| TWS3S03 | The question in the page | opus, high | opus, high | packages | S01, S02 | Q45.302, Q45.311, Q45.318 |
| TWS3S04 | Who the visitor is | opus, high | opus, high | packages | S02 | Q45.303, Q45.307, Q45.313, Q45.314 |
| TWS3S05 | Where, and the answer | opus, high | opus, high | whole, KWS9 | S03, S04 | Q45.302, Q45.304, Q45.314, Q45.318 |
| TWS3S06 | Taking it back | opus, high | opus, high | packages | S05 | Q45.309, Q45.318 |
| TWS3S07 | The beacon's address | sonnet, medium | opus, high | packages | S04 | Q45.305, Q45.311 |
| TWS3S08 | The script: it asks, and then it tells | opus, high | opus, high | whole | S03, S05, S07 | Q45.302 to Q45.305, Q45.311, Q45.314 |
| TWS3S09 | Folding | opus, high | opus, high | packages | S07 | Q45.306 |
| TWS3S10 | What a visit led to: the outcome, and the steps after the site | opus, high | opus, high | packages | S06, S09 | Q45.308, Q45.315 |
| TWS3S11 | Kept and forgotten | opus, high | opus, high | whole | S10 | Q45.308, Q45.310, Q45.312 |
| TWS3S12 | Procedures: the figures, and forgetting a person | opus, high | opus, high | packages | S11 | Q45.312, Q45.316 |
| TWS3S13 | The screen *Website visitors*, and words for the refusals | sonnet, medium | opus, high | packages | S12 | Q45.316, Q45.317 |
| TWS3S14 | End to end in a browser, and the seams put right | opus, high | opus, high | whole | S08, S11 | Q45.302 to Q45.318 |
| TWS3S15 | Measuring consent (KWS11, part `consent`) | opus, high | opus, high | tools, KWS11 | S08, S10, S11 | KPIs |
| TWS3S16 | Measuring visits at scale (KWS12) | opus, high | opus, high | tools, KWS12 | S09, S11 | KPIs |
| TWS3S17 | The attack, and the independent review | opus, high | opus, high (owed on Fable) | whole, KWS11, K1, K2 | S15 | all |
| TWS3S18 | The suites, once | sonnet, medium | none | whole, browser, K1, K2, K4, KWS11 | S17 | all |
| TWS3S19 | The documents | sonnet, medium | opus, high | none | S18 | all |
| TWS3S20 | Origin of an outcome (waits for TADI) | opus, high | opus, high | packages | S19 | Q45.308, Q45.309 |
| TWS3S21 | The origins measured and attacked, and the end (waits for TADI) | opus, high | **fable, high** | whole, browser, KWS11, K1, K2 | S20 | Q45.308, Q45.309 |

The browser test, the screen and the reading of KWS12 are needed by no later step: if one of them fails for good, the review, the acceptance and the documents go on and say what is missing.
