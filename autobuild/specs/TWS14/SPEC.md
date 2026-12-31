# Spec of track TWS14: the building automation as versions, and proposals for site tests

Part 45 (`docs/design/part-45.md`, section 10). Puts the automation of TWS4 under part 44, so that it improves by itself, and gives the test engine a proposer of site texts.

Step ids are `TWS14S01` and so on; requirement ids `Q45.<n>`. No migration, no feature key. Branch `claude/final-build-tws14`.
Needs: TWS4, TWS6, TAB4 and TSI2 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- Part 44: "They own the registration of their automation", with the recipe "Make an automation improvable" in `docs/HOWTO.md` (TSI1). `registerAutomation(def, server)`; `AutomationDef { key, format, unit: 'case' | 'tenant', parts, base, acts, limits, figures, needsRelease?, toolNames? }`; `AutomationServer { results, runCase?, pastCase?, pastAnswer? }` (`runCase` writes and sends nothing);
  `withVersion({ tenantId, key, unit, signal }, run)` with `v.content`, `v.label`, `v.mayAct(act)`, `v.noteRun(tx, outcome)`. A version is data, never code. At most 24 parts and 4 figures, one of which names the winner and one is early.
- A check in `pnpm check` fails when a file that calls the model is neither registered nor excepted. If TSI1 merged before TWS4, TWS4 stands on the list of exceptions with this track as the reason: remove it here.
- Part 43: a kind may have `propose?: Proposer` (TAB4); the AI starts a test only if it can be decided.

`readKnowledge(db, reader, ask)` (`packages/server/src/knowledge/read.ts`, TWS5) → `{ facts: { id, category, title, content, origin, byPerson, pinned, sourceUrl, takenAt }[], profile, images, website, pages, withheld, revision }`; the reader
`website` speaks to the public and to a model. The tenant's setting `knowledge`/`ai.sends` (`off`, `public`, `all`) is applied inside it.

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

- **Q45.1401 Registration.** Key `site.build`, unit `case` (a run). Open parts: the instructions of plan, texts and feedback, the standard plans, the order of trades. Closed: tools, the claims check, limits, the yes.
- **Q45.1402 Nothing changes at first**: with version 1 every request to the model is the same as before, byte for byte.
- **Q45.1403 Figures.** Early: a yes at the first showing without feedback. Winner: outcomes per 100 visits with consent in the first 28 days, only as sums of each tenant. Guards: claims left out, errors, turns per run.
- **Q45.1404 Cases.** `runCase` on the 20 businesses of KWS17 and invented ones; `pastCase` from the tenant's own run and only inside that tenant.
- **Q45.1405 Hard limits** as acts: a claim without a fact, more than the turns allowed, a language not asked for. `mayAct` before a version is saved.
- **Q45.1406 The proposer** for `site.page`: one section, one idea, written by the task `site.write`, checked for claims, saved as a version of origin `test`. It asks the tenant for the yes; without one no test starts. At most one open proposal a site.
- **Q45.1407 The label** of the version (`site.build@3`) is stored with the run.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWS27 the same at first | requests to the model before and after registration: the same, byte for byte, in all cases of TWS4 | `pnpm test packages/server/test/sites/builder-version.test.ts` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing at first. Later an admin may be asked to approve another text for a page.

## Independent review

**Fable, high** (guards of part 44): can a version loosen the claims check, reach another tenant's run or skip the yes?

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and
have it reviewed.

## Owns

`packages/server/src/sites/builder/automation.ts`, `sites/tests/propose.ts`, `packages/server/test/sites/builder-version.test.ts`; in `builder/` the reading of instructions from the version.

## Out of scope

The improver, roll-out and return (part 44), the statistics (part 43).

## Decisions taken by default

- One automation for plan, texts and feedback: their figures cannot be told apart.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWS14S01 | Registration | build | definition, version 1 | opus, high | opus, high | Q45.1401, Q45.1402, Q45.1407 |
| TWS14S02 | Limits | build | acts | opus, high | opus, high | Q45.1405 |
| TWS14S03 | Cases | build | invented and past | opus, high | opus, high | Q45.1404 |
| TWS14S04 | Figures | build | results as sums | sonnet, medium | opus, high | Q45.1403 |
| TWS14S05 | The proposer | build | one idea, the yes | opus, high | opus, high | Q45.1406 |
| TWS14S06 | Independent review | review | the questions above | opus, high | fable, high | all |
| TWS14S07 | Acceptance | accept | the exception removed, documents | sonnet, medium | opus, high | all |
