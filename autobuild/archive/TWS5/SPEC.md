# Spec of track TWS5: one way to read the knowledge base

Part 45 (`docs/design/part-45.md`, section 6). Every automation that needs to know the business reads it through one function, which knows whom the reader speaks to and what may go to a model (REQUIREMENTS section 19: "reads it from there and nowhere else").

Step ids are `TWS5S01` and so on; requirement ids `Q45.<n>`. Migrations 4540 to 4544. No new feature key (`knowledge.core`). Branch `claude/final-build-tws5`.
Needs: nothing. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- `packages/server/src/knowledge/retrieve.ts`: `coreFacts(tenantId): Promise<KnowledgeFact[]>` (pinned and core categories, at most 60) and `retrieveKnowledge(tenantId, query, { limit })` (full text, default 8,
  at most 20). Neither checks a permission. `items.ts`: `listItems`, `createItem`, `updateItem`, `archiveItem`; `sources.ts`: `listSources`.
- `tenant.knowledge_items` (3701): `origin` (`manual`, `website`, `import`), `category` (14 values), `title`, `content`, `quote`, `page_url`, `pinned`, `archived_at`, `edited_by`. No audience, no time of reading.
- Track TKNW2 (chain A) adds `knowledge/look-up.ts`: `factsBlock`, `lookUpFactsTool(tenantId, seen, options)`. If it is not in `main` when a step needs it, that step waits until the end of the track; the file is not copied.
- Readers planned: TADA (`readBusiness(db, { categories })` → `{ facts: { id, category, title, content, byPerson }[], website: { url, host } | null, pages: { url }[] }`, "its body is swapped when TWS5 exists"), the finder of
  part 39 (TLFP), replies (TKNW2), the assistant through `knowledge.search`.
- Track TSI1 (chain E) rewrites `extract.ts` and `model.ts`. Do not change them, except the one call of Q45.505 if TSI1 is already merged; else hand that line over in the report.
- Module settings: `packages/settings-registry` and `MODULE_SETTINGS`; `intake`/`ai.sends` (part 40) is the pattern.

The contract other tracks build on:

```ts
export interface KnowledgeReader { key: string; speaksTo: 'public' | 'members'; toModel: boolean }
export function defineKnowledgeReader(r: KnowledgeReader): KnowledgeReader;
export interface KnowledgeAsk { core?: boolean; categories?: readonly string[]; query?: string; limit?: number; profile?: boolean; images?: boolean; website?: boolean }
export interface KnowledgeAnswer {
  facts: readonly { id: string; category: string; title: string; content: string; origin: string; byPerson: boolean; pinned: boolean; sourceUrl: string | null; takenAt: string | null }[];
  profile: BusinessProfile | null; images: readonly KnowledgeImage[];
  website: { url: string; host: string } | null; pages: readonly { url: string }[];
  withheld: number;      // how many facts were left out, never which
  revision: string;
}
export function readKnowledge(db: TenantDb, reader: KnowledgeReader, ask: KnowledgeAsk): Promise<KnowledgeAnswer>;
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

- **Q45.501 Columns.** 4540: `knowledge_items.audience text not null default 'public'` (`public`, `internal`), `taken_at timestamptz`; the list of `origin` grows by `file`, `public`, `answer`. Procedures `knowledge.items.create|update` take `audience`.
- **Q45.502 Profile and pictures.** 4541 `tenant.knowledge_profile` (one row per tenant): each field `{ value, from: 'website' | 'public' | 'answer' | 'person', url, at }` for `names`, `legalName`, `registerNumber`, `vatNumber`, `address`, `phone`, `email`,
  `hours`, `languages`, `colors`, `logoId`, `social`; 4542 `tenant.knowledge_images` (`id`, `source`, `page_url`, `object_key`, `sha256`, `width`, `height`, `role`, `alt`, `hidden`). `saveProfile(db, actor, fields)`: a field from a person is never
  overwritten by another origin. Procedures `knowledge.profile.get|update` (feature `knowledge.core`, grant `customize`; giving public pages and answers is TWS11's, under `knowledge.profile`).
- **Q45.503 The one function** `readKnowledge` (contract below) in `packages/server/src/knowledge/read.ts`. A reader that speaks to the public gets only `public` facts; archived facts and hidden pictures never; feature `knowledge.core` off: an
  empty answer. One read transaction; at most 60 core facts, 20 found, 200 pages, 100 pictures. `revision` changes when anything the reader could see changes.
- **Q45.504 Readers are a list** in `knowledge/readers.ts` (`defineKnowledgeReader`); an unregistered key throws. This track registers `website`, `reply`, `advertising`, `finder`, `assistant`, `search`, `extract`.
- **Q45.505 The setting.** Module `knowledge`, key `ai.sends`: `off`, `public` (default), `all`; the tenant's admin sets it. A reader with `toModel` gets nothing at `off`, public facts at `public`, internal ones too at `all` if it speaks to members.
  `mayLeave(db, reader): Promise<'nothing' | 'public' | 'all'>` is the one place that decides. Turning pages into facts asks it as well: at `off` a website is read but no model is called, and the source says `ai_off`.
- **Q45.506 Old names go on working.** `coreFacts`, `retrieveKnowledge`, `lookUpFactsTool` and `knowledge.search` call `readKnowledge` with their reader and answer in the same form. Readers already merged (TADA, TLFP, TKNW2) get their bodies swapped here; the others find the recipe in `docs/HOWTO.md`, "Read the knowledge base".
- **Q45.507 The check** `tools/checks/knowledge-door.mjs` (in `pnpm check`, with a self-test): outside `packages/server/src/knowledge/` nobody imports its table definitions or `listItems`, `coreFacts`, `retrieveKnowledge`; exceptions stand in a list with a reason.
- **Q45.508 5,000 tenants.** An answer takes at most 20 ms p95 with 500 facts a tenant and 5,000 tenants; three queries at most.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWS14 who gets what | every registered reader, facts of both audiences, two tenants, every setting: 0 facts it may not have | `node tools/kpi/knowledge.mjs --only KWS14 --gate` |
| KWS15 what leaves | the requests to the model caught by the stand-in: 0 characters of the knowledge base at `off`, 0 internal facts at `public` | `… --only KWS15 --gate` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

An admin can mark a fact as internal and decide what goes to the AI. Existing facts are used as before.

## Independent review

**Fable, high** (permissions: who may read what): can an internal fact reach a text for the public by any reader, setting, search, tool or old name? Can a reader be registered from data? Does the check miss a way in?

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and
have it reviewed.

## Owns

`packages/server/src/knowledge/{read,readers,profile,may-leave}.ts`, `retrieve.ts`, migrations 4540 to 4544, the module's settings, `tools/checks/knowledge-door.mjs`, `tools/kpi/knowledge.mjs` (one file per KPI under `tools/kpi/knowledge/`), the procedures `knowledge.profile.*`. The bodies named in Q45.506.

## Out of scope

Filling the profile and pictures (TWS11), files (TWS16), embeddings, playbooks (TKNW2).

## Decisions taken by default

- Existing and new facts are `public`: they are used in replies to leads today. An admin who writes a fact not meant for outsiders marks it `internal`; the procedure's answer repeats which audience it has.
- Members see internal facts, as they see all facts in `knowledge.search` today.
- Contact details in facts are the business's own and are not masked.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWS5S01 | Columns, profile and pictures | build | 4540 to 4542, `saveProfile` | opus, high | opus, high | Q45.501, Q45.502 |
| TWS5S02 | The function and the readers | build | `read.ts`, `readers.ts`, every pair of audience and reader | opus, high | opus, high | Q45.503, Q45.504 |
| TWS5S03 | The setting | build | `may-leave.ts`, `ai.sends` | opus, high | opus, high | Q45.505 |
| TWS5S04 | Old names | build | thin callers, the same answers as before by recorded cases | opus, high | opus, high | Q45.506 |
| TWS5S05 | Procedures | build | audience, profile | sonnet, medium | opus, high | Q45.501, Q45.502 |
| TWS5S06 | The check | build | `knowledge-door`, self-test, how-to | sonnet, medium | opus, high | Q45.507 |
| TWS5S07 | Measuring | test | KWS14, KWS15, speed | sonnet, medium | opus, high | Q45.508 |
| TWS5S08 | Independent review | review | the questions above | opus, high | fable, high | all |
| TWS5S09 | Acceptance | accept | readers of other parts swapped, documents | opus, high | opus, high | Q45.506 |
