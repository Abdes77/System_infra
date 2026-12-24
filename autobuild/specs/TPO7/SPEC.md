# Spec of track TPO7: results

Part 58, posting on a company's channels (`docs/REQUIREMENTS.md` section 25). Design: `docs/design/part-58.md`; **read sections 2 (D18, D19), 3.1, 3.2, 7.9, 8, 9, 14 of it.** What a post did, without a figure anybody made up.

Step ids are `TPO7S01` and so on; requirement ids `Q58.701` to `Q58.706`. Migrations: 5860 to 5869. Feature keys: `posts.results`. Branch `claude/final-build-tpo7`.
Needs: TPO2, TADI.

## Where the track starts

- `tenant.record_origins` (4151): `utm`, `at`, `platform` (null for what no advertisement brought), index `(tenant_id, platform, at)`; with consent refused, `source`, `medium` and `campaign` stay (`origins/store.ts`). No event tells of a new row, so the job asks by time.
- Forms and visits of the company's own site come with TWS3 and TWS8, which write origins. Without them only other callers of `recordOrigin` bring leads; the module works and says "no website connected".

## Rules that hold for every step

- The tenant comes from the handle, the job or the host, never from an input. Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange`; records only through the record store; ids from `newId()`; times in UTC; money in minor units with a currency; conditions are JSON.
- A new tenant table: key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, an entry in `TENANT_TABLES` with the kind of design section 4, a Drizzle definition, a row factory, its line in `client-role.extras.json`. A platform table that names a tenant goes into `RESTORE_OUTSIDE` and the deletion of a tenant. Migrations are additive and use this track's numbers only.
- A job may be killed at any point and may run twice; it ends within 20 seconds and goes on in slices; it has its isolation case. No transaction is open while a network is called.
- What strangers and networks send never appears in an event, audit row, notice, error or log: only our own ids and codes.
- No industry word and no CRM word in code or keys (`no-crm-code`); built-in text from the catalog; new feature keys start off; every procedure names its key and gets its row in the permission matrix (K2) and in the assistant's list when part 46 is merged.
- **Screens** (`docs/REQUIREMENTS.md` section 23, order 79; rule 16 of `autobuild/RULES.md` no longer applies): a track builds the screens its requirements name, from design section 14 and the parts of `autobuild/designs/vanyre/`, with loading, empty, error, locked and not-connected states, at 360 px, by keyboard, with `start`/`end`, texts from the catalog, a browser test and a scan in both directions. Rights come from the server's `can`. The shell, the navigation and the tokens are never changed here: design 14.5. A track that names none has none.
- Data with a legal life span: the hour is in every query, not only in the clean-up (design D24). Limits are those of `posts/limits.ts` and hold without a value (design section 8), never `checkQuota`.
- Staff-only code only in `server-admin` and `api-contract-admin`.
- Nothing is sent to a real network. Every proof runs on the pretended networks of `@erp/posts`; the live tool is written, not run (`docs/HUMAN_TODO.md` 12.TPO-8).
- Before writing a piece that is not of this product, look for a maintained package under an allowed licence. Fix the code, never weaken a test.
- Gates: `autobuild/COORDINATION.md` section 7. Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` ends the track; `pg_ctlcluster 16 main start` before a database command.

## Requirements

- **Q58.701 Figures.** 5860; job `posts.figures`: hourly on the first day, daily to day 30, many posts in one request where the network allows; the last value counts; null is "not given".
- **Q58.702 Kept as allowed.** `keep_until` from the rules (LinkedIn 365 days, YouTube 30 unless renewed, Meta as long as the post, Google none) **is in every query**; each row is written after its `post_expiry_put`; the function `figures` of TPO1's sweep deletes, with the feature off or the tenant closed too, and switching off or removing a channel empties at once. No total over tenants, none to staff, none to a model.
- **Q58.703 Leads.** 5861; job `posts.leads`: new origins with a known code of this tenant; the first post of a lead counts; a deleted lead is taken out.
- **Q58.704 Reading.** `posts.results({ from, to, by })` per post, channel, kind: leads and their amounts only those the caller may read; each figure with its time and source; what cannot be known is named.
- **Q58.705 For the calendar and the plan.** `resultsOfKinds(db)` for a screen and for the choice of kinds by code (TPO5 may use it when merged): shares, not a model's opinion.
- **Q58.706 Screen.** Screen 7, block `postResults`: posts, visits, leads; per post and channel; "not given"; time of the reading; no sum of unlike figures; leads only those the person may read. Its three figures go into `postPlans/figures`, the card of screen 5, filled by whichever of TPO5 and TPO7 merges second. The tab *Results* in `templates/crm/objects/pages.json`. Browser file `e2e/posts-results.spec.ts`, scans.

## KPIs of this track

| KPI | Measures | Target | Command |
| --- | --- | --- | --- |
| KPO10 | 1,000 journeys post, visit, lead, with and without consent: right post and channel | 100 % | `node tools/kpi/posts.mjs --only KPO10 --gate` |
| K1, K2 | cases 1, 9, 19, 20 | pass | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing at release: the feature keys are off. With the keys on: the screens named above.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` and have it reviewed.

## Owns

`packages/blocks/src/blocks/postResults/**`, `packages/server/src/posts/results/**`, 5860, 5861, `posts.results`, `tools/kpi/posts/kpo10.mjs`. In lists several tracks share it adds one line, in order of the key.

## Out of scope

Tests of texts (TPO14), advertising's figures, followers and page statistics.

## Decisions taken by default

- A lead counts for the post whose link brought it first, for 90 days.
- Reactions and comments are shown but not added into one number.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. A review is done by an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPO7S01 | Tables and keeping | build | 5860, 5861, deleting | Opus, high | Opus, high | Q58.701, Q58.702 |
| TPO7S02 | Reading figures | build | job, batches, pacing | Opus, high | Opus, high | Q58.701 |
| TPO7S03 | Leads | build | job, first post, deleted lead | Opus, high | Opus, high | Q58.703 |
| TPO7S04 | Procedure | build | rights, totals | Opus, high | Opus, high | Q58.704 |
| TPO7S05 | By kind | build | `resultsOfKinds` | Sonnet, medium | Opus, high | Q58.705 |
| TPO7S06 | Screen: results | build | `postResults`, empty and partly empty | Sonnet, medium | Opus, high | Q58.706 |
| TPO7S07 | Journeys | test | KPO10 | Opus, high | Opus, high | Q58.703 |
| TPO7S08 | Attack cases | test | 9, 19, 20 | Opus, high | Opus, high | Q58.704 |
| TPO7S09 | Load | test | 5,000 tenants, 100,000 posts | Sonnet, medium | Opus, high | Q58.701 |
| TPO7S10 | Acceptance | accept | documents | Sonnet, medium | Opus, high | all |
