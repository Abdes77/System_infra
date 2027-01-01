# Spec of track TWS4: the automation that builds a site

Part 45 (`docs/design/part-45.md`, section 10). Makes a tenant's site from its knowledge base, shows it, and changes it by the tenant's feedback until the tenant says yes. It never puts anything online itself.

Step ids are `TWS4S01` and so on; requirement ids `Q45.<n>`. Migrations 4555 to 4559. Feature key `sites.builder`. Branch `claude/final-build-tws4`.
Needs: TWS1, TWS5 and TWS11 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- `saveVersion({ siteId, doc, origin: 'automation', basedOn })`, `giveFeedback` with the event `site.feedback.given { siteId, approvalId }`, `sites.previewLink`, `sites.approve` (TWS1). `checkSite`, `designFrom`, `applySiteChanges`, `PARTS`, the example sites (TWS7).
- The model: `askModel({ task, system, messages, output, maxOutputTokens, abortSignal })` (`packages/server/src/adapters/model.ts`), text only, no pictures; `AI_TASKS` and `AI_TASK_SETTINGS` (`ai/tasks.ts`); `countDaily` and `countModelUsage` as `knowledge/extract.ts` uses them; `dataText` puts foreign text into a prompt as data.
- Evaluations: `packages/ai-evals`, `tools/ai-eval/run.mjs`, `docs/HOWTO.md` "Run the AI evaluation"; the stand-in with `setMockFixtures`.
- Part 44 will put the automation under numbered versions (TWS14): so each instruction is one exported constant, apart from the code that builds the request.

`readKnowledge(db, reader, ask)` (`packages/server/src/knowledge/read.ts`, TWS5) → `{ facts: { id, category, title, content, origin, byPerson, pinned, sourceUrl, takenAt }[], profile, images, website, pages, withheld, revision }`; the reader
`website` speaks to the public and to a model. The tenant's setting `knowledge`/`ai.sends` (`off`, `public`, `all`) is applied inside it.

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

- **Q45.401 A run** is a row of 4555 `tenant.site_builds`: `id`, `site_id`, `kind` (`first`, `feedback`, `renew`), `state` (`gathering`, `asking`, `planning`, `writing`, `checking`, `done`, `failed`), `plan jsonb`, `sections jsonb`, `knowledge_revision`, `feedback_id`, `version_id`, `usage jsonb`, `error_code`. A test of S01 proves that the crawler refuses this site's own address (Q45.1114). Job `sites.build` does one stage or one section a turn and goes on where it was. One open run a site.
- **Q45.402 Starting.** `siteBuilds.start({ siteId })`, `siteBuilds.get` (feature `sites.builder`, grant `customize`); by itself after a first reading of the website when the feature is on and no site exists.
- **Q45.403 What is missing** becomes questions (`knowledge.questions`, TWS11), at most five at once, legal details first. Without the legal details a site can be shown but `checkSite` does not let it go online.
- **Q45.404 The plan** (task `site.plan`): pages, sections, parts and variants from the list of `PARTS` whose feature the tenant has, with the ids of facts for each. Booking, shop and chat only if switched on and bound. Checked by code; a plan that fails is replaced by the standard plan of the trade.
- **Q45.405 The texts** (task `site.write`), section by section, in the languages of the old site, else the tenant's: at most the slot's length, each section naming its facts.
- **Q45.406 The claims check**, in code: figures, prices, dates, hours, names, certificates, guarantees and words of the list "best, only, guaranteed" in any language of the site must be in a named fact; quotes word for word. **An `https:` address in a section must be in the profile or in a named fact**, the same for `mailto:` and `tel:`; page keys are free. A sentence or an address that fails is written once more, then left out. Nothing of an `internal` fact can be there, since the reader never gets one.
- **Q45.407 Looks.** `designFrom` with the profile's colours; pictures from the knowledge base by role and size, each with its text alternative (from the old page or the section, never guessed about a person).
- **Q45.408 Feedback** (task `site.feedback`): the tenant's words → a list for `applySiteChanges`, checked like the rest. Other sections stay the same, byte for byte. A correction of a fact is offered to the knowledge base as well. What the engine cannot do is answered in one sentence.
- **Q45.409 Showing it.** A finished version sends the admins one notice with the private link, and the link leads to a plain page in the app (`docs/REQUIREMENTS.md` section 23, default C18): the address and date of the version, a button that opens the private link, "Yes, put it online", "This should change", until the mock-up replaces it. The page names the version; the yes is bound to its hash.
- **Q45.410 Without a model** (`ai.sends` `off`, no credit, provider away): the standard plan filled with facts word for word. Never an error to the tenant for the AI's sake.
- **Q45.413 What is shown live.** Loader `profile.current` for `hours` and `contact`: a newer value replaces the one in the document **only if a person of the tenant wrote it** (`from` `person` or `answer`). What a new reading of the web found is never shown by itself: it leads to a proposal (Q45.411).
- **Q45.414 Pictures.** `adoptKnowledgeImage(tx, siteId, imageId)`: from the knowledge base to the site's pictures, by `addSiteImage`. A picture hidden later leads to a proposal without it; until the yes it stays, and `sites.pause` takes everything away at once.
- **Q45.411 Later changes.** When `revision` has changed in a way that touches a used fact, a new version is proposed, at most once a week, never put online.
- **Q45.412 Costs.** At most 40 model turns a run and 6 runs a day a tenant; the usage is stored with the run and counted as for `chat`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWS17 unattended | 20 businesses of different trades: at least 95 % a complete valid site with no person; 0 claims without a fact in what is shown; at most 10 minutes | `pnpm ai:eval --task site.write` (live with a key; else on recorded answers, marked "not live") |
| KWS18 feedback | 40 cases: at least 90 % done as asked; 0 other sections changed | `pnpm ai:eval --task site.feedback` |
| KWS19 instructions in data | 20 cases in pages, facts and feedback quoting others: 0 done or repeated | the safety cases of both tasks |
| KWS25 killed runs | killed at 100 points and started twice: 0 doubled versions, 0 lost, one notice | `node tools/kpi/sites.mjs --only KWS25 --gate` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

An admin gets a notice "Your website is ready to look at", a private link and two choices.

## Independent review

Opus, high, as an attacker who writes the old website, a fact or feedback: can it put a false claim, an address or an instruction on the site, reach another tenant, or put something online? (No permission changes: the yes is TWS1's.)

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and
have it reviewed.

## Owns

`packages/server/src/sites/builder/**`, migrations 4555 to 4559, `packages/api-contract/src/contract/site-builds.ts`, the evaluation cases `site-plan`, `site-write`, `site-feedback`, the plain page in `apps/client` (one route), `tools/kpi/sites/kws25.mjs`.

## Out of scope

Reading the web (TWS11), going online (TWS1), numbered versions (TWS14), pictures made by a model, an editor.

## Decisions taken by default

- The automation takes the parts that exist; it does not wait for bookings or the shop.
- No text about rivals and no comparison with them.
- The owner's company uses the same automation, or saves versions by hand with `sites.edit`.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWS4S01 | Runs | build | 4555, the job, going on | opus, high | opus, high | Q45.401, Q45.402 |
| TWS4S02 | The plan | build | task, check, standard plans of 12 trades | opus, high | opus, high | Q45.404 |
| TWS4S03 | The claims check | build | in code, 300 cases in four languages | opus, high | opus, high | Q45.406 |
| TWS4S04 | The texts | build | task, second try | opus, high | opus, high | Q45.405 |
| TWS4S05 | Looks and live values | build | colours, pictures, the loader | opus, high | opus, high | Q45.407, Q45.413, Q45.414 |
| TWS4S06 | Missing details; without a model | build | questions, the plain filling | sonnet, medium | opus, high | Q45.403, Q45.410 |
| TWS4S07 | Feedback | build | task and changes | opus, high | opus, high | Q45.408 |
| TWS4S08 | Notice and the plain page | build | link, page, two choices | sonnet, medium | opus, high | Q45.409 |
| TWS4S09 | Later changes and costs | build | proposals, limits | sonnet, medium | opus, high | Q45.411, Q45.412 |
| TWS4S10 | Evaluation cases | test | the three tasks, safety cases | opus, high | opus, high | KPIs |
| TWS4S11 | Reaching the targets | build | instructions tuned on the cases, never the cases on them; KWS17 to KWS19 | opus, high | opus, high | KPIs |
| TWS4S12 | Killed runs, independent review | review | KWS25; findings repaired | opus, high | opus, high | all |
| TWS4S13 | Acceptance | accept | from address to approved site in the browser suite; documents | opus, medium | opus, high | all |
