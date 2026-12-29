# Spec of track TPO14: tests and trials

Part 58, posting on a company's channels (`docs/REQUIREMENTS.md` section 25). Design: `docs/design/part-58.md`; **read sections 2 (D18, D20), 7.7, 7.9; `docs/design/part-44.md` 5.3 to 5.5, 7, 9.1; `docs/design/part-43.md` 5.4, 7.1, 7.3 of it.** From here on better versions can win, and come back when they fail.

Step ids are `TPO14S01` and so on; requirement ids `Q58.1401` to `Q58.1406`. Migrations: 5870 to 5874. Feature keys: `automations.trials` and `experiments.core` of parts 43 and 44. Branch `claude/final-build-tpo14`.
Needs: TPO5, TPO7, TSI3.

## Where the track starts

- The recipe "Make an automation improvable" of TSI1 (`docs/HOWTO.md`); `AutomationServer.results|runCase|pastCase|pastAnswer`; `FigureDef` (exactly one `winner`, at least one `early`).
- `defineTestKind`, `registerTenantApply`, `noteTenantUnits`; `ads.text` of TADX is the pattern for a kind that follows an automation.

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

- **Q58.1401 Figures of the writer.** `posts.write`, unit a post: early `grade`; winner `kept`, the share of posts a person did not rewrite (at most 10 % of the characters changed) and nobody removed within 7 days; guard `leads`, leads per post against the company's own mean, 14 days. All from our own data (D18).
- **Q58.1402 Figures of the automatic mode.** `posts.auto`, unit a slot: early `grade`; winner `kept`; guard `skipped`, fewer is better. Quiet end: the company stopped the mode.
- **Q58.1403 Cases.** 40 invented companies and briefs; past cases inside the tenant, writing nothing and sending nothing.
- **Q58.1404 Return.** A returned version: its planned posts not yet sent are written anew by the version put back; published ones stay.
- **Q58.1405 Texts in one company.** Kind `posts.text`: `family: 'automation'`, `follows: 'automation:posts.write'`, `scope: 'tenant'`, `delivery: 'drawn'`, unit the post, subject the kind of post; versions are two values of the open parts; goal the share of posts that were kept and brought a visit or lead. The forecast of part 43 decides whether it starts.
- **Q58.1406 No figure of a network.** No reach, click or reaction enters a figure, a case or the improver. A check reads the sources of the two registrations.

## KPIs of this track

| KPI | Measures | Target | Command |
| --- | --- | --- | --- |
| KPO13 | the automation before and after it became version 1 | the same requests, byte for byte | `pnpm test packages/server/test/posts/versions.test.ts` |
| KPO14 | 1,000 histories: planned posts of a returned version sent | 0 | `node tools/kpi/posts.mjs --only KPO14 --gate` |

## What changes for people using the app

Nothing at release: the feature keys are off.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` and have it reviewed.

## Owns

`packages/server/src/posts/{versions,tests}/**`. In lists several tracks share it adds one line, in order of the key.

## Out of scope

The engine, the improver, comparing companies by reach.

## Decisions taken by default

- Most small companies post too little for a test to decide; the answer says so and nothing starts.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. A review is done by an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPO14S01 | Registrations | build | figures, cases | Opus, high | Opus, high | Q58.1401, Q58.1402 |
| TPO14S02 | Past cases | build | inside the tenant, nothing written | Opus, high | Opus, high | Q58.1403 |
| TPO14S03 | Return | build | written anew | Opus, high | Opus, high | Q58.1404 |
| TPO14S04 | Texts in one company | build | `posts.text`, apply, undo | Opus, high | Opus, high | Q58.1405 |
| TPO14S05 | The check of sources | build | with a planted figure | Sonnet, medium | Opus, high | Q58.1406 |
| TPO14S06 | Independent review | review | guards: can a version act after its return | Opus, high | Fable, high | all |
| TPO14S07 | Acceptance | accept | measurements, documents | Sonnet, medium | Opus, high | all |
