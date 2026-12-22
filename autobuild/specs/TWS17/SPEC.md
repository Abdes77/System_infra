# Spec of track TWS17: chat on a site

Part 45 (`docs/design/part-45.md`, section 8). The website chat of the unified inbox as a part of a site.

Step ids are `TWS17S01` and so on; requirement ids `Q45.<n>`. No migration. Feature key `sites.chat`. Branch `claude/final-build-tws17`.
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

- **Q45.1701 The part `chat`** (feature `sites.chat`; needs `inbox.widget`): a button and a plain panel, from the site's colours, by keyboard and screen reader; messages as text, never as markup; without script the part shows the contact details.
- **Q45.1702 Before it is opened** nothing is stored, nothing is asked of the app and the client is not loaded. Opening it is the visitor's request, so no consent question.
- **Q45.1703 Joining.** Choosing a channel for a site adds the site's active addresses to its origins, and removes them when the address goes. Over 10 is refused with a sentence.
- **Q45.1704 Headers.** The page with the part gets the app's API as the one more `connect-src`, from the fixed list of TWS1.
- **Q45.1705 Outcome.** When the inbox makes a lead from the conversation, its event leads to `recordSiteOutcome` (`lead`), without a visitor id unless consent was given.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWS28 before opening | pages with the part, not opened: 0 bytes stored in the browser, 0 requests to the app | `node tools/kpi/sites.mjs --only KWS28 --gate` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

With `sites.chat` on, visitors can write; the conversation is in the inbox.

## Independent review

Opus, high: messages as markup, origins of another tenant, what the page learns of the API.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and
have it reviewed.

## Owns

`packages/site/src/parts/chat/**`, `packages/server/src/sites/chat.ts`, `tools/kpi/sites/kws28.mjs`.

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
| TWS17S03 | Outcome | build | the event | sonnet, medium | opus, high | Q45.1705 |
| TWS17S04 | Measuring, review, acceptance | accept | KWS28, browser test, documents | opus, high | opus, high | all |
