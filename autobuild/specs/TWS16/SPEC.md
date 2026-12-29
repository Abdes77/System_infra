# Spec of track TWS16: files into the knowledge base

Part 45 (`docs/design/part-45.md`, section 6). A tenant gives a brochure, a price list or a text; the platform turns it into facts with their source.

Step ids are `TWS16S01` and so on; requirement ids `Q45.<n>`. Migrations 4550 to 4554. Feature key `knowledge.files`. Branch `claude/final-build-tws16`.
Needs: TWS11 and TIMPU1 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- `packages/intake-docs` (TIMPU1) reads documents in a process of its own; `readDocument` and `DOC_LIMITS` are its exports. A harmful document that takes that process over can still, at least, read, and by the same route probably write or delete (not tried), any file the server's user may, and read the server's keys, if a suitable native add-on lies on the same disk (not checked on the hosted build); write picture files over other files, use the network in several ways and run text as code inside itself. The narrowed process of step TIMPU1S15 is not in `main` and not closed. The server's files and keys are closed to it in JavaScript only. Whoever gets around that has the rights of the server. So reading PDF and Word files (Q45.1602) waits for D12 (asked anew on 24 December) and, after a yes, for the trial of a reader outside the server (`docs/design/part-40.md`, section 15). Until then only plain text and Markdown are read here.
- `objectStore()` with signed addresses; the scan of files before use as imports do (part 40, documents design).
- Facts from text: the job `knowledge.extract` and `verifyFacts` (quote must be in the text, figures must be in the text, at most 12 a page). `mayLeave(db, reader)` (TWS5).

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

- **Q45.1601** 4550 `tenant.knowledge_files`: `id`, `name`, `kind`, `sha256`, `bytes`, `object_key`, `state` (`waiting`, `scanned`, `read`, `done`, `failed`), `pages`, `audience`, `error_code`, who, when. Procedures `knowledge.files.start|finish|list|remove` (feature `knowledge.files`, grant `customize`); at most 25 MB a file, 50 files a tenant.
- **Q45.1602** Nothing of a file is read before the scan has passed. Text, Markdown, PDF, Word and Excel by `intake-docs`; pictures only as pictures for the site.
- **Q45.1603** The person chooses who may know it: `public` or `internal` (default `internal`, since a file is not known to be public). Every fact of the file gets that audience (Q45.1112 of TWS11: `{ origin: 'file', audience, fileId, page }`), origin `file`, the file and page.
- **Q45.1604** The text goes to a model only as `ai.sends` allows: at `public`, files marked internal are kept and searchable by name, not turned into facts, and the answer says why.
- **Q45.1605** Removing a file deletes it and its facts that no person changed. The same file twice is one file.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWS24 files | 200 hostile and damaged files: 0 exceptions, 0 facts without file and page, 0 public facts from an internal file, 0 characters to a model against the setting | `node tools/kpi/knowledge.mjs --only KWS24 --gate` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

An admin can add files to the knowledge base (the screen waits).

## Independent review

Opus, high: a file before its scan, another tenant's file, text that acts as an instruction, what leaves at each setting.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and
have it reviewed.

## Owns

`packages/server/src/knowledge/files/**`, migrations 4550 to 4554, `packages/api-contract/src/contract/knowledge-files.ts`, `tools/kpi/knowledge/kws24.mjs`.

## Out of scope

Reading documents itself (TIMPU1), photos of paper (TIMPU2), the assistant's files (part 46), which may offer a file to this module.

## Decisions taken by default

- `internal` by default for files, `public` for what stands on a website.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWS16S01 | Table and upload | build | 4550, procedures, scan | opus, high | opus, high | Q45.1601, Q45.1602 |
| TWS16S02 | From text to facts | build | through the existing job with the input of Q45.1112, audience, setting | opus, high | opus, high | Q45.1603, Q45.1604 |
| TWS16S03 | Removing and repeating | build | both rules | sonnet, medium | opus, high | Q45.1605 |
| TWS16S04 | Measuring | test | KWS24 | sonnet, medium | opus, high | KPIs |
| TWS16S05 | Independent review and acceptance | accept | findings repaired, documents | opus, high | opus, high | all |
