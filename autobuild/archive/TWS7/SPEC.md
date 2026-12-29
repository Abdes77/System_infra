# Spec of track TWS7: the site format, its checks and the renderer

Part 45 (`docs/design/part-45.md`, sections 3, 5 (headers), 12 (KWS1 to KWS3), 13). A pure package, `packages/site` (`@erp/site`): what a site is as data, whether it is valid, and how it becomes a page. No database, no network, no clock.

Step ids are `TWS7S01` and so on; requirement ids `Q45.<n>`. No migration, no procedure, no feature key. Branch `claude/final-build-tws7`.
Needs: nothing. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- React and `react-dom` 19.3.1 and Zod 4 are in the repository; `react-dom/server` is used here for the first time for pages.
- Colours and fonts as data: the closed value grammar of `DesignPack` in `packages/config/src/design`. Reuse its value checks.
- The Markdown subset of the text block (`packages/blocks/src/blocks/text/markdown.ts`) has a pure parser and `isSafeHref`. Import it
  through a sub-path export; if the dependency rules refuse that, move the pure part into a file both import. Do not write a second parser.
- `e2e/a11y/scan.ts` runs axe. `tools/checks/design-colors.mjs` forbids fixed colours in code: site colours are data.
- Fonts: the system stack and the two families the app already serves. No other font (most are under the OFL, not on the list of `CLAUDE.md`).

The document (design section 3), word for word:

```ts
export type Text = Readonly<Record<string, string>>;            // language -> text
export interface SiteDoc {
  format: 1; name: string; languages: readonly string[];         // the first is the default
  design: SiteDesign; legal: SiteLegal;
  nav: readonly string[]; footer: readonly string[]; pages: readonly SitePage[];
}
export interface SitePage { key: string; path: string; title: Text; description: Text; noindex: boolean; sections: readonly SiteSection[] }
export interface SiteSection { id: string; part: string; variant: string; content: unknown; facts: readonly string[] }
export interface SiteLegal { companyName: string; address: string; email: string; phone: string | null; registerName: string | null; registerNumber: string | null; vatNumber: string | null; supervisor: string | null }
export interface SiteDesign { colors: SiteColors; radius: 'none' | 'small' | 'large'; font: 'system' | 'manrope' | 'alexandria'; density: 'airy' | 'normal'; header: 'bar' | 'center' }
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

- **Q45.701 The document.** `src/doc.ts`: `SiteDoc`, `SitePage`, `SiteSection`, `SiteLegal`, `SiteDesign`, `Text` exactly as below, with Zod
  schemas and limits: 40 pages, 30 sections a page, 5 languages, 12 entries in `nav` and `footer`, 400 kB as JSON. Unknown members are refused.
- **Q45.702 Parts.** `definePart` and `PARTS` (contract below). A part is code of ours; a document can only name it.
- **Q45.703 The check.** `checkSite(doc: unknown, options: { features: readonly string[]; entitlements: readonly string[]; imageIds: ReadonlySet<string> }): { ok: true; doc: SiteDoc;
  notes: SiteProblem[] } | { ok: false; problems: SiteProblem[] }`, `SiteProblem = { path: string; code: string }`. Refused: a broken schema; an unknown part or
  variant, or one whose feature or entitlement is missing; a path twice, not matching `^/[a-z0-9/-]{0,120}$` or starting with `/_s`; an address other than
  `https:`, `mailto:`, `tel:` or a page key; a picture without a text alternative or not in `imageIds`; a colour pair in use with a contrast under
  4.5 to 1 (3 to 1 for large text and controls); missing company name, address or e-mail; no page with the part `legal` and none with the
  privacy text; a text over its slot's length; a missing default language. It never throws.
- **Q45.704 Colours.** `designFrom(seed: { main: string | null; accent: string | null; dark: boolean }): SiteColors`: a full, readable set from one or two
  colours by arithmetic; `contrast(a, b)` by the WCAG formula. Any seed gives a set `checkSite` accepts.
- **Q45.705 Rendering.** `renderPage({ doc, pageKey, language, data, base }): string`: a whole HTML document by `renderToStaticMarkup`: `lang` and `dir`, title,
  description, canonical and `hreflang` addresses, one `h1`, landmarks, skip link, navigation that works without script, pictures with `srcset`,
  `width`, `height` and lazy loading except the first. `base` holds the addresses (`style`, `script`, `image(id, width)`, `page(key, language)`), `preview: boolean`,
  and `footerSlot` for the consent link and "report this site". `siteCss(design): string`. The same input gives the same bytes.
- **Q45.706 Structured data.** `schema.org` JSON-LD (types from `schema-dts`): the business, opening hours, breadcrumbs, questions and answers. Written with
  `<` as an escape, so that no text can end the script element. Ratings are never written.
- **Q45.707 The twelve parts of presentation**: `hero`, `text`, `services`, `gallery`, `team`, `quotes`, `faq`, `area`, `hours`, `contact`, `cta`, `legal`, two or three variants each.
  `hours` and `contact` show what stands in the document; their data name `profile.current` lets the server put in newer values of the tenant's own (TWS4). A map is a link, never an embedded one. `legal` holds the legal details and the base privacy text of the catalog, filled from `SiteLegal`.
- **Q45.708 The browser script.** `src/client/`: a loader that starts only the modules the page names; built by `pnpm build:site-script` into one file, at most
  15 kB gzip with the modules of all parts (a check fails above). The chat is a second file, loaded only when the visitor opens it, at most 25 kB, with its own check. This track ships the loader and the navigation menu.
- **Q45.709 Help for the others.** `canonicalSite(doc): string` (stable order, for the hash made on the server); `diffSites(a, b): SiteChange[]` by section id;
  `applySiteChanges(doc, changes): SiteDoc` with `replaceText`, `replaceContent`, `setVariant`, `addSection`, `removeSection`, `moveSection`, `addPage`, `removePage`, `setDesign`:
  what is not named stays the same, byte for byte.
- **Q45.710 Three example sites** (a craftsman, a restaurant, a consultancy; one of them right-to-left) as fixtures all tracks use, with every part and variant.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWS1 speed and weight | Lighthouse performance (simulated phone) at least 95; largest content at most 1.8 s; HTML, CSS and script at most 60 kB gzip | `node tools/kpi/sites.mjs --only KWS1 --gate`: the example sites from a local file server, Chromium at `/opt/pw-browsers/chromium` |
| KWS2 accessibility | 0 axe violations over parts, variants, three designs, both directions | `… --only KWS2 --gate` |
| KWS3 hostile data | 10,000 generated documents: 0 exceptions, 0 elements, attributes, scripts or addresses that came from the data; 0 `style` attributes in any page, ours included | `… --only KWS3 --gate`, reading the result with `htmlparser2` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing yet.

## Independent review

Opus, high, as an attacker who writes the document: can any text, colour, path, picture id or language code become markup, a script, a style or an address that is not allowed?

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and
have it reviewed.

## Owns

`packages/site/**`, `tools/kpi/sites.mjs` (loads one file per KPI from `tools/kpi/sites/`, so that tracks do not write in one file), `tools/kpi/sites/kws1.mjs` to `kws3.mjs`, the build script of the browser script, the line of the new package in the dependency rules.

## Out of scope

The database, the server, forms, bookings, shop, chat, consent. An editor. Free HTML or CSS.

## Decisions taken by default

- Static rendering with React and no React in the browser: the page is a document, not an application.
- No embedded maps or videos of others: they would load foreign scripts and need consent.
- Reviews appear as quotes from facts, without stars.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWS7S01 | The package, the document, limits, fixtures' skeleton | build | Q45.701, the package and its rules | opus, high | opus, high | Q45.701, Q45.702 |
| TWS7S02 | Colours by arithmetic | build | `designFrom`, `contrast`, 10,000 seeds | sonnet, medium | opus, high | Q45.704 |
| TWS7S03 | The check | build | `checkSite`, one case per code | opus, high | opus, high | Q45.703 |
| TWS7S04 | Rendering | build | `renderPage`, `siteCss`, the frame of a page | opus, high | opus, high | Q45.705 |
| TWS7S05 | Parts, first half, as the pattern | build | `hero`, `text`, `services`, `contact`, `hours`, `legal`; how a part is made, in `docs/HOWTO.md` | opus, high | opus, high | Q45.707 |
| TWS7S06 | Parts, second half | build | the other six | sonnet, medium | opus, high | Q45.707, Q45.710 |
| TWS7S07 | Structured data | build | JSON-LD with its escape | sonnet, medium | opus, high | Q45.706 |
| TWS7S08 | Changes to a document | build | `canonicalSite`, `diffSites`, `applySiteChanges`, 5,000 generated pairs | sonnet, medium | opus, high | Q45.709 |
| TWS7S09 | The browser script | build | loader, menu, size check | sonnet, medium | opus, high | Q45.708 |
| TWS7S10 | Measuring | test | `tools/kpi/sites.mjs`, KWS1 to KWS3 | opus, high | opus, high | KPIs |
| TWS7S11 | Independent review, hardening, acceptance | accept | findings repaired with a case each; documents, `THIRD_PARTY.md` | opus, high | opus, high | all |
