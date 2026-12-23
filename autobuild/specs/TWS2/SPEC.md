# Spec of track TWS2: bookings on a site

Part 45 (`docs/design/part-45.md`, section 8). A visitor sees free times on the site and books one, without an account.

Step ids are `TWS2S01` and so on; requirement ids `Q45.<n>`. No migration expected; 4515 to 4519 are reserved. Feature key `sites.booking`. Branch `claude/final-build-tws2`.
Needs: TWS8 and TSCH2 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TSCH2 delivers `packages/server/src/schedule/booking-callers.ts`, written for this track; the endpoint, its limits and its key are left to it:

```ts
type BookingCaller = { kind: 'website_visitor'; db: TenantDb; features: readonly string[]; visitorToken: string } | /* inbox_lead, user */;
offerTimes(caller, { count, preference?, from?, days? }, now)   // → { status: 'offered', timeZone, matchedPreference, slots: [{ id, label, startsAt, endsAt }] }
bookOffered(caller, { slotId, customer, title, location?, notes? }, now) // → { status: 'booked', repeated, booking }
cancelBookings(caller, { bookingId? }, now)                    // → { status: 'cancelled', bookings }
// or { status: 'refused', code, booking? }
newVisitorToken(): string
```

- Its rules for a visitor: only the token's hash is stored; an offer lives 24 hours; one future booking a token; a slot is checked again when booked; `commandId` is ignored. Codes: `schedule_unavailable`, `schedule_no_times`,
  `schedule_slot_not_offered`, `schedule_slot_taken`, `schedule_slot_unavailable`, `schedule_day_full`, `schedule_caller_booked`, `schedule_nothing_to_cancel`.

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

What a stranger sends is stored first (`packages/server/src/sites/entries/`, TWS8):

```ts
export function storeEntry(tx: TenantWriteTx, input: { site: SiteRef; ticket: Ticket; kind: 'form' | 'booking' | 'order'; reference: string | null; hold: boolean;
  person: { name: string; email: string | null; phone: string | null }; answers: EntryAnswer[]; suspect: boolean;
  visitorId: string | null; landingUrl: string | null; consent: 'granted' | 'denied' | 'unknown' }): Promise<{ entryId: string; repeated: boolean }>;
export function releaseEntry(tx: TenantWriteTx, entryId: string, outcomeId: string): Promise<void>;   // the job then makes or finds the lead and writes it into that outcome
export function closeEntry(tx: TenantWriteTx, entryId: string, code: string): Promise<void>;   // a held entry ends without a lead; repeated: nothing
```

Only the kind `form` records an outcome `lead`. A booking or an order records its own outcome first and hands its id to `releaseEntry`; no outcome `lead` is
recorded beside it, but the lead the entry makes or finds is written into that outcome, so that origin and customer can be followed for all three kinds.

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

A part of a site (`@erp/site`, TWS7), one folder `packages/site/src/parts/<key>/` and one line in `parts/index.ts`:

```ts
export interface PartDef<C> {
  key: string; feature: string | null; entitlement: string | null; variants: readonly string[];
  schema: z.ZodType<C>;
  data: readonly string[];            // loaders the server fills before rendering
  script: string | null;              // module of the browser script; all scripts together at most 15 kB gzip
  texts(content: C): readonly TextSlot[];   // { path, text: Text, max } of every text
  render(input: PartRenderInput<C>): ReactElement;  // { content, variant, language, data, base }
}
```

Data that is read at every showing comes from a loader (`packages/server/src/sites/loaders.ts`, TWS1):
`registerSiteLoader(key: string, loader: { live: boolean; load(site: LiveSite, section: SiteSection, language: string): Promise<unknown> })`. A page with a `live` loader is not kept.

A part works without script, passes axe, uses logical directions and the site's colour variables only, and writes **no `style` attribute**: `style-src 'self'` drops it silently, so a look goes into a class of `siteCss`. Every variant is added to
the example sites, which KWS1 and KWS2 measure.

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

- **Q45.201 The part `booking`** (feature `sites.booking`; needs `schedule.core`): what can be booked, "show times", times by day in the business's zone (named), the form (name, e-mail or phone, note), confirmation, cancel. Works without script as three plain pages.
- **Q45.202 Endpoints** `POST /_s/book/times`, `/_s/book`, `/_s/book/cancel`, each through `openDoor`. Times: 20 a minute an address; bookings: 5 an hour.
- **Q45.203 The token** is made only when the visitor asks for times: cookie `__Host-vs_b` (`Secure`, `HttpOnly`, `SameSite=Lax`), needed for the service asked for, so without a consent question. It lives until the booked time has passed, else 24 hours.
- **Q45.204 Stored first.** `storeEntry` with kind `booking`, `hold: true`, `reference` = the slot and the token's hash; then `bookOffered`; then in one change `recordSiteOutcome` (`booking`, the booking record), with place and visitor from the entry, and `releaseEntry(tx, entryId, outcomeId)`, whose job writes the lead into that outcome. A job looks at entries held for over 2 minutes: if that token holds that slot
  (`callerBookings` by the hash) the entry is finished, else it is closed as `failed`. A cancelled booking, by whomever, takes its outcome back (`changeSiteOutcome`, on the event `schedule.cancel` or the name the code uses).
- **Q45.205 Confirmation** by `sendTenantMail` to the address given, with a link to cancel; at most one a booking and three a day an address (`countDoor`). The link holds the visitor's token after `#`, so that it reaches no log, and a page that sends it only after a press. The page after the booking shows the same confirmation with the same link. While mail to outsiders is held or paused (a trial; `outsideMail`, TWS10, or the same check here if this track is first), a booking is still taken: the page says that no mail will come and to keep the link, and the company is told (open point C45-8).
- **Q45.208 The company can cancel.** `schedule.cancel` (`packages/api-contract/src/contract/schedule.ts`) gets `lockExempt: true`: it only ends something, and a visitor must hear of it. The one change to that file; a test asks it in `restricted` and `shut`. **It is a change to permissions**: `LOCK_EXEMPT_FEATURES` (`middleware/allowance.ts`) is made of the features of all exempt procedures, so `schedule.core` is then kept for every restricted tenant, also where a read-only policy left it out. Its other procedures stay under the stage (reads in `restricted`, nothing in `shut`); the tests of `packages/server/test/billing-stage` prove it. The same holds for `sites.core` and `sites.forms` by the marks of Q45.115.
- **Q45.207 In `restricted`** (`siteMode` of TWS1, Q45.115) `/_s/book/times` and `/_s/book` take nothing new and the part shows the contact details; `/_s/book/cancel` goes on. The mail names the company's phone and e-mail, so that a booking can also be cancelled when the site is not there.
- **Q45.206 Refusals** become plain sentences from the catalog; a slot taken meanwhile shows new times and keeps what was typed.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWS10 bookings | 1,000 histories, 10 visitors on one time, killed processes: 0 doubled times, 0 bookings of another caller read or changed, 0 bookings without a lead after the job; consent taken back between booking and lead: 0 outcomes `granted` | `node tools/kpi/sites.mjs --only KWS10 --gate` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

With `sites.booking` on, visitors book themselves; the booking stands in the calendar like any other.

## Independent review

**Fable, high** (strangers write into the calendar): another visitor's booking by id, token or link; mail to strangers; how many times one can block; the mark `lockExempt` on `schedule.cancel` and what it keeps open for a restricted or shut tenant.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and
have it reviewed.

## Owns

`packages/server/src/sites/booking/**`, `packages/site/src/parts/booking/**`, `apps/site/server/routes/book.ts`, the one mark of Q45.208 in `contract/schedule.ts`, `tools/kpi/sites/kws10.mjs`; loader `schedule.times`, not kept.

## Out of scope

Free times, calendars and rules (TSCH2), moving a meeting, payment for a booking, reminders.

## Decisions taken by default

- One future booking a visitor (the rule of TSCH2); the page says how to reach the company for more.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWS2S01 | Endpoints | build | the three routes, the token | opus, high | opus, high | Q45.202, Q45.203 |
| TWS2S02 | The part | build | with and without script | sonnet, medium | opus, high | Q45.201, Q45.206 to Q45.208 |
| TWS2S03 | Entry, lead and outcome | build | stored first, the job, taking back | opus, high | opus, high | Q45.204 |
| TWS2S04 | Confirmation and cancel link | build | mail, limits | sonnet, medium | opus, high | Q45.205 |
| TWS2S05 | Measuring and browser test | test | KWS10 | sonnet, medium | opus, high | KPIs |
| TWS2S06 | Independent review and acceptance | accept | findings repaired, documents | opus, high | fable, high | all |
