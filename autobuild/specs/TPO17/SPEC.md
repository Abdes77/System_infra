# Spec of track TPO17: pictures by the AI: the provider

Part 58, posting on a company's channels (`docs/REQUIREMENTS.md` section 25). Design: `docs/design/part-58.md`; **read sections 3.3, 7.5, 11 (KPO7) of it.** Small and last: it waits for one decision of the owner and holds up nothing else.

Step ids are `TPO17S01` and so on; requirement ids `Q58.1701` to `Q58.1703`. Migrations: none. Feature keys: `posts.ai_pictures`. Branch `claude/final-build-tpo17`.
Needs: TPO13; waits for the answer of the owner: question C58-1 (docs/OPEN_QUESTIONS.md), 12.TPO-7.

## Where the track starts

- `adapters/picture-model.ts` and everything around it from TPO13. The provider, its key and its price come with the answer to C58-1; the key stands in `docs/ACCOUNTS.md`'s list of names, never its value.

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

- **Q58.1701 Adapter.** The chosen provider behind `pictureModel()`, through the egress gate, in the EU, with training switched off; its price for `post_cost_begin`.
- **Q58.1702 Measured.** KPO7 on 100 real pictures, the second look measured apart: how many forbidden ones it lets through, how many good ones it throws away.
- **Q58.1703 Settled.** Limits and texts corrected by what was measured; the reading in `docs/KPI_LOG.md`.

## KPIs of this track

| KPI | Measures | Target | Command |
| --- | --- | --- | --- |
| KPO7 | 100 real pictures: with a real person, a brand or writing in what is offered; without the mark | 0; 0 | `pnpm ai:eval --task posts.picture --live` |

## What changes for people using the app

Nothing at release: the feature keys are off.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` and have it reviewed.

## Owns

`packages/server/src/adapters/picture-model/**`, `packages/ai-evals` cases `posts.picture`. In lists several tracks share it adds one line, in order of the key.

## Out of scope

A second provider.

## Decisions taken by default

- The feature stays off when KPO7 is not met.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. A review is done by an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPO17S01 | Adapter | build | requests, errors, price | Opus, high | Opus, high | Q58.1701 |
| TPO17S02 | Measuring | test | KPO7 | Opus, high | Opus, high | Q58.1702 |
| TPO17S03 | Acceptance | accept | limits, documents | Sonnet, medium | Opus, high | Q58.1703 |
