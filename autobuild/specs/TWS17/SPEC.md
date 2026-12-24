# Spec of track TWS17: chat on a site

Part 45 (`docs/design/part-45.md`, section 8). The website chat of the unified inbox as a part of a site.

Step ids are `TWS17S01` and so on; requirement ids `Q45.<n>`. Migration 4575. Feature key `sites.chat`. The panel is the second script file, at most 25 kB gzip with the client of TWEM. Branch `claude/final-build-tws17`.
Needs: TWS1, TINB2 and TWEM in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TINB2: `POST /api/inbox/widget/session` `{ key, token?, … }` with the `Origin`, `POST` and `GET /api/inbox/widget/messages`; exact origins, at most 10 a channel, an empty list allows nothing; 10 sessions an hour an address and key.
- TWEM: `@erp/inbox-widget-client`, `createWidgetClient({ baseUrl, key, storage, fetch, clock })` with `start`, `send`, `onMessages`, `stop`, `retry`; it keeps only its token under `vanyre-widget:<API origin>:<key>`; it has no look. It must run on another origin than the API, which a site does.
- The app's own assistant for users is part 46 and is not this.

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

- **Q45.1701 The part `chat`** (feature `sites.chat`; needs `inbox.widget`): a button and a plain panel, from the site's colours, by keyboard and screen reader; messages as text, never as markup; without script the part shows the contact details.
- **Q45.1702 Before it is opened** nothing is stored, nothing is asked of the app and the client is not loaded. Opening it is the visitor's request, so no consent question.
- **Q45.1703 Joining.** Choosing a channel for a site adds the site's active addresses to its origins, and removes them when the address goes. Over 10 is refused with a sentence.
- **Q45.1704 Headers.** The page with the part gets the app's API as the one more `connect-src`, from the fixed list of TWS1.
- **Q45.1705 Outcome.** The app's API never sees the site's cookie. So when the panel has its session, the script sends the widget's token to `POST /_s/chat`; the server checks it (`verifyWidgetToken`, TINB2) and that its channel is this site's, and stores 4575 `tenant.site_chats`: widget session, site, version, page, section, visitor, landing and consent if any, through `visitorNow`; `onConsentBack('chats', …)` clears them, a case in KWS28. A job looks at chats of the last 7 days
  whose conversation has got a lead and calls `recordSiteOutcome` (`lead`, that record, `via` `chat`, the chat's id) once.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWS28 before opening | pages with the part, not opened: 0 bytes stored in the browser, 0 requests to the app; consent taken back between opening a chat and its lead: 0 outcomes `granted` | `node tools/kpi/sites.mjs --only KWS28 --gate` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

With `sites.chat` on, visitors can write; the conversation is in the inbox.

## Independent review

Opus, high: messages as markup, origins of another tenant, what the page learns of the API.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and
have it reviewed.

## Owns

`packages/site/src/parts/chat/**`, `packages/server/src/sites/chat.ts`, migrations 4575 to 4577, `apps/site/server/routes/chat.ts`, `tools/kpi/sites/kws28.mjs`.

## Out of scope

The answers, the inbox, the look by the mock-ups (a plain one until then), voice.

## Decisions taken by default

- One plain look from the site's colours; the mock-up replaces it.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWS17S01 | The part | build | button, panel, loading on opening | opus, high | opus, high | Q45.1701, Q45.1702 |
| TWS17S02 | Joining and headers | build | origins, `connect-src` | opus, high | opus, high | Q45.1703, Q45.1704 |
| TWS17S03 | Outcome | build | `/_s/chat`, the job | opus, high | opus, high | Q45.1705 |
| TWS17S04 | Measuring, review, acceptance | accept | KWS28, browser test, documents | opus, high | opus, high | all |
