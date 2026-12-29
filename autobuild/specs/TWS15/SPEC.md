# Spec of track TWS15: the owner's own site: plans and offers

Part 45 (`docs/design/part-45.md`, section 9). The owner's company is a tenant with the same engine and one more part, which shows the plans and offers of part 42 as they are, tests included, and leads to signup.

Step ids are `TWS15S01` and so on; requirement ids `Q45.<n>`. No migration. Feature key `sites.plans`. Branch `claude/final-build-tws15`.
Needs: TWS6 and TAB5 in `main` (TAB5 brings TOF1 and TOF2 with it). This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- Part 43, 10.4: "The owner's own site shows plans and prices: it calls `armFor` (platform) with `unit: 'visitor:<id>'` and puts `visitorToken(id)` (TAB5) into the link to signup, so that the price seen is the price charged. The first person who signs up with a token takes that visitor's version over; another person with the same link is drawn anew."
- `armFor({ kind, subject, unit, act, facts?, fresh? })`; `visitorToken(id)`/`readVisitorToken(token)` (signed, 90 days); `signup.quote` and `signup.start` take `visitor?: string`. Prices for sale: `priceForSale` (TAB5).
- The owner's company is tenant number one, an ordinary tenant with the entitlement `staff`. Section 1 of the requirements: staff-only modules never ship in the client app; this part shows public prices only.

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

- **Q45.1501 The part `plans`** (feature `sites.plans`), with `entitlement: 'staff'`, which `checkSite` and the loader `plans.current` both ask for. Name, price, period, what is in it, trial and offer come from part 42's data at every showing; the document holds only headings and order.
- **Q45.1502 The version.** With consent `armFor` for each plan, price and offer shown, `unit: 'visitor:<id>'`; without consent the version in use. The page is `no-store`.
- **Q45.1503 The link to signup** carries `visitorToken(id)`, only with consent; an offer's code for a campaign wins over a test (part 43, D15). **The key.** TAB5 signs the token with a key derived from the sign-in's secret, which the project `site` must never hold. So the token gets a key of its own, `VISITOR_TOKEN_KEY`, in the projects `client` and `site`; it signs nothing else, and who had it could
  choose between prices that are on show and no more. TAB5 is asked to read it (design section 20); if TAB5 is merged without, this track changes that one line. Missing: no token, and the version in use is shown and charged.
- **Q45.1504 The same price.** What the page shows and what `signup.quote` answers with that link are equal, tax wording included; if the platform's figures cannot be read, the page shows no price and links to signup.
- **Q45.1505 The seller's site** of the owner's company as a first document in `templates/sites/owner.json`, in English and Swedish, to be approved like any other. Its address is the main domain and `www.`, given by staff (TWS12, Q45.1209; open point C45-7); until then it has a subdomain like any site.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWS26 the price seen | 1,000 generated visits with tests, offers, changes in between, with and without consent: 0 where the price shown and the price `signup.quote` answers with that link differ; 0 prices shown that could not be read | `node tools/kpi/sites.mjs --only KWS26 --gate` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

The owner's site can show plans and lead to signup.

## Independent review

**Fable, high** (prices): a token of another visitor, a price after its offer ended, the part on another tenant's site.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and
have it reviewed.

## Owns

`packages/site/src/parts/plans/**`, `packages/server/src/sites/plans.ts`, `templates/sites/owner.json`, `tools/kpi/sites/kws26.mjs`.

## Out of scope

Plans, offers, signup and their tests (parts 42 and 43). The texts of the owner's site beyond a first draft.

## Decisions taken by default

- No price in the document: a changed plan must not wait for a new version of the site.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWS15S01 | The part and its rule | build | `plans`, entitlement | sonnet, medium | opus, high | Q45.1501 |
| TWS15S02 | Versions and the link | build | `armFor`, `visitorToken` | opus, high | fable, high | Q45.1502, Q45.1503 |
| TWS15S03 | The same price | test | KWS26 | opus, high | opus, high | Q45.1504 |
| TWS15S04 | The owner's first site | build | the document, in two languages | opus, high | opus, high | Q45.1505 |
| TWS15S05 | Independent review and acceptance | accept | findings repaired, documents | opus, high | fable, high | all |
