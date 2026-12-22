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

The door of every public endpoint (`packages/server/src/sites/door/`, TWS8):

```ts
export interface DoorRule { name: string; perAddress: WindowRule; perSite: WindowRule; proofAfter: number }
export function openDoor(request: Request, site: SiteRef, rule: DoorRule): Promise<
  | { ok: true; body: FormValues; ticket: { versionId: string; pageKey: string; sectionId: string } }
  | { ok: false; status: 400 | 403 | 413 | 429; code: string; challenge?: ProofChallenge }>;
export function enterLead(tx: TenantWriteTx, input: { site: SiteRef; ticket; commandId: string; person: { name: string; email: string | null; phone: string | null }; answers: EntryAnswer[]; visitor: SiteVisitor | null; landingUrl: string | null }): Promise<{ entryId: string }>;
```

`packages/server/src/sites/outcomes.ts` (TWS1), the one way to say what a visit led to:

```ts
export interface SiteOutcome {
  siteId: string; versionId: string; pageKey: string; sectionId: string;
  kind: 'lead' | 'booking' | 'sale'; at: string; typeId: string; recordId: string;
  visitorId: string | null; amount: { minor: number; currency: string } | null;
  landingUrl: string | null; consent: 'granted' | 'denied' | 'unknown';
}
export function recordSiteOutcome(tx: TenantWriteTx, o: SiteOutcome): Promise<{ id: string; repeated: boolean }>;
// one row per (kind, recordId); event site.outcome.recorded { id }
```

A part of a site (`@erp/site`, TWS7), one folder `packages/site/src/parts/<key>/` and one line in `parts/index.ts`:

```ts
export interface PartDef<C> {
  key: string; feature: string | null; variants: readonly string[];
  schema: z.ZodType<C>;
  data: readonly string[];            // loaders the server fills before rendering
  script: string | null;              // module of the browser script; all scripts together at most 15 kB gzip
  texts(content: C): readonly TextSlot[];   // { path, text: Text, max } of every text
  render(input: PartRenderInput<C>): ReactElement;  // { content, variant, language, data, base }
}
```

A part works without script, passes axe, uses logical directions and the site's colour variables only. Every variant is added to
the example sites, which KWS1 and KWS2 measure.

## Rules that hold for every step

- The tenant comes from the host, the handle or the job, never from an input. Tenant rows only through
  `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`;
  ids from `newId()`; records only through the record store; times in UTC; money in minor units with a currency.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, an entry in
  `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), a Drizzle definition, a row factory, its line in
  `client-role.extras.json`. Migrations are additive and use this track's numbers only.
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
- **Q45.204 After a booking**: `enterLead` with the booking in the answers and `recordSiteOutcome` (`booking`, the booking record), with a command id fixed by the booking. A booking that exists without its lead is found again by a job.
- **Q45.205 Confirmation** by `sendTenantMail` to the address given, with a link to cancel; at most one a booking and three a day an address. The link holds the visitor's token after `#`, so that it reaches no log, and a page that sends it only after a press.
- **Q45.206 Refusals** become plain sentences from the catalog; a slot taken meanwhile shows new times and keeps what was typed.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWS10 bookings | 1,000 histories, 10 visitors on one time, killed processes: 0 doubled times, 0 bookings of another caller read or changed, 0 bookings without a lead after the job | `node tools/kpi/sites.mjs --only KWS10 --gate` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

With `sites.booking` on, visitors book themselves; the booking stands in the calendar like any other.

## Independent review

**Fable, high** (strangers write into the calendar): another visitor's booking by id, token or link; mail to strangers; how many times one can block.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and
have it reviewed.

## Owns

`packages/server/src/sites/booking/**`, `packages/site/src/parts/booking/**`, `apps/site/server/routes/book.ts`, `tools/kpi/sites/kws10.mjs`.

## Out of scope

Free times, calendars and rules (TSCH2), moving a meeting, payment for a booking, reminders.

## Decisions taken by default

- One future booking a visitor (the rule of TSCH2); the page says how to reach the company for more.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWS2S01 | Endpoints | build | the three routes, the token | opus, high | opus, high | Q45.202, Q45.203 |
| TWS2S02 | The part | build | with and without script | sonnet, medium | opus, high | Q45.201, Q45.206 |
| TWS2S03 | Lead and outcome | build | `enterLead`, the job that finds gaps | opus, high | opus, high | Q45.204 |
| TWS2S04 | Confirmation and cancel link | build | mail, limits | sonnet, medium | opus, high | Q45.205 |
| TWS2S05 | Measuring and browser test | test | KWS10 | sonnet, medium | opus, high | KPIs |
| TWS2S06 | Independent review and acceptance | accept | findings repaired, documents | opus, high | fable, high | all |
