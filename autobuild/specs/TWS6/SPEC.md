# Spec of track TWS6: sites in tests

Part 45 (`docs/design/part-45.md`, section 9). Two or more versions of a site or a page are shown to different visitors and compared by what they lead to.

Step ids are `TWS6S01` and so on; requirement ids `Q45.<n>`. Migrations 4560 to 4564 (only if needed). No feature key of its own: `experiments.core` and `sites.tracking`. Branch `claude/final-build-tws6`.
Needs: TWS3, TAB2 and TAB3 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- `setVersionPicker` (TWS1), `site_visitors.stage` and `skipped`, `onVisitsFolded(tx, rows)` (TWS3), `onConsent(tx, { visitor, versionId, pageKey, fresh })` (TWS3), `recordSiteOutcome` rows and the go-live path of `store.ts` (TWS1).
- Sites start in the mode "show staff first" (`docs/REQUIREMENTS.md` section 17). Goals: at most four, two to four versions.

From part 43 (section 10.4; TAB1 to TAB3), quoted:

```ts
tenantArmsFor(db, { tenantId, kind, subject }): Promise<{ testId, allowed, stages, current, validUntil }>   // kept until validUntil, 10 s
drawArm(test, unit, stage?): Draw                                    // pure; the same everywhere
noteTenantUnits(tx, testId, rows: { unit, version, stage, seenAt }[]): Promise<{ added }>   // at most 500 rows; the stored row wins
defineTestKind(kind); registerTenantApply(kind, { apply(tx, { subject, version, testId }) → { before, after }; undo(tx, { subject, before, after }) → 'done' | 'changed_since' })
```

After `validUntil` version `a` is shown. A kept page never holds the open tests. Without consent: `unit: null`, the version in use, not counted. Content of a version at most 16 kB; `ref` is the id of the saved version.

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

- **Q45.601 Kinds.** `site.page` (two versions that differ in one page) and `site` (any two versions of one site): `family: 'site'`, `scope: 'tenant'`, `delivery: 'drawn'`, `watchedBy: 'engine'`; `ref` = the version's id; `content` = the list of changes against `a`, cut to 16 kB; `current` = the live version. Goals: lead, booking (`share`), sale (`amount`).
- **Q45.602 A yes for each version.** A challenger is refused as a fact (`approved: false`) unless it has an approval `yes` with its hash, purpose `test` or `go_live`, not withdrawn; its text says "may be shown to visitors and may become the site". The picker reads this itself: after `sites.withdraw`, a staff stop or a flag it shows `a` within 10 s.
- **Q45.603 The picker.** Visitor with consent: `tenantArmsFor`, then `drawArm` with `<site id>:<visitor id>`; otherwise the live version. Drawing begins 90 seconds after the test opened, when no kept copy of the page is left. A page of a site with an open test is `no-store`, so that no kept page hides a version or shows one that was taken back.
- **Q45.604 The first page view.** The consent message carries `fresh`: nothing typed and not scrolled past the first screen. Not fresh: the page goes into `skipped`, the visitor sees `a` there for the whole test and is not counted. Fresh: drawn and counted at once, and only then loaded again if the drawn version is another. `fresh` is fixed before the draw.
- **Q45.605 Units.** `noteTenantUnits` inside the change of TWS3's folding (`onVisitsFolded`), and at the draw of Q45.604 inside TWS3's `onConsent`. `stage` is kept beside the visitor and passed on.
- **Q45.606 Figures.** `measure` counts outcomes of the unit's visitor after `seenAt`; an outcome taken back counts no more; a refunded sale counts with what is left.
- **Q45.607 Apply and undo.** `apply` sets the live version with the challenger's own approval, through TWS1's store and its trigger; `undo` puts the earlier one back, or says `changed_since` if a person has approved something else meanwhile.
- **Q45.608 Between sites.** Two sites of one tenant on two addresses are compared by their daily sums, shown and never decided by the engine: nobody drew the visitors.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWS22 tests | 2,000 generated tests with reloads, withdrawals and stops: 0 visitors with two versions, 0 challengers without a yes, 0 shown later than 10 s after a stop, 0 people without consent drawn; with equal versions the split passes a chi-square at 0.001 | `node tools/kpi/sites.mjs --only KWS22 --gate` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

With tests on, some visitors see another version of a site the tenant has approved.

## Independent review

**Fable, high** (guards of part 43): a version without a yes, a kept page after a stop, `fresh` as a way to tilt the result, a test of one tenant showing a version of another.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and
have it reviewed.

## Owns

`packages/server/src/sites/tests/**`, `packages/site/src/client/fresh.ts`, migrations 4560 to 4564, `tools/kpi/sites/kws22.mjs`.

## Out of scope

The engine, its statistics, modes and limits (part 43); proposals of the AI (TWS14); plans and prices (TWS15).

## Decisions taken by default

- Every challenger needs its own yes (open point C45-2).
- Visitors without consent are not drawn, not even without storing anything: "a visitor keeps the version it first saw" could not be kept.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWS6S01 | Kinds and facts | build | `site.page`, `site`, the yes | opus, high | opus, high | Q45.601, Q45.602 |
| TWS6S02 | The picker | build | kept for 10 s, `no-store` | opus, high | opus, high | Q45.603 |
| TWS6S03 | The first page view | build | `fresh`, `skipped`, loading again | opus, high | opus, high | Q45.604 |
| TWS6S04 | Units | build | in folding and at the draw | opus, high | opus, high | Q45.605 |
| TWS6S05 | Figures | build | `measure`, taken back, refunds | sonnet, medium | opus, high | Q45.606, Q45.608 |
| TWS6S06 | Apply and undo | build | with approvals | opus, high | opus, high | Q45.607 |
| TWS6S07 | Measuring | test | KWS22, browser test | opus, high | opus, high | KPIs |
| TWS6S08 | Independent review | review | the list above | opus, high | fable, high | all |
| TWS6S09 | Acceptance | accept | documents | sonnet, medium | opus, high | all |
