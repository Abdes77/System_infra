# TKNWS09 · Procedures

## Outcome

Administrators manage the knowledge base and its website source through the API, and any member
of a tenant with `knowledge.core` can try what the AI would find, with the platform's rights,
stages and isolation applied like every other procedure (spec Q37.8; design part 37 section 4).
No screen (builder rule 16).

Contract `packages/api-contract/src/contract/knowledge.ts`, listed in
`packages/api-contract/src/contract/index.ts` beside `inbox`; handlers
`packages/server/src/procedures/knowledge.ts`, listed in `packages/server/src/procedures/index.ts`.
Meta (`procedure({ … })` of `packages/api-contract/src/meta.ts`, as `contract/inbox.ts` does):

| Procedure | feature | grant | effect | Input → output |
| --- | --- | --- | --- | --- |
| `knowledge.sources.list` | `knowledge.crawl` | `customize` | `read` | – → `{ sources }` |
| `knowledge.sources.add` | `knowledge.crawl` | `customize` | `spend` | `{ url }` → source (first crawl queued) |
| `knowledge.sources.remove` | `knowledge.crawl` | `customize` | `change` | `{ id, expectedVersion }` → `{ removed: true }` |
| `knowledge.sources.crawl` | `knowledge.crawl` | `customize` | `spend` | `{ id }` → source |
| `knowledge.items.list` | `knowledge.core` | `customize` | `read` | `{ category?, includeArchived? }` → `{ items }` |
| `knowledge.items.create` | `knowledge.core` | `customize` | `change` | `{ category, title, content, pinned?, position? }` → item |
| `knowledge.items.update` | `knowledge.core` | `customize` | `change` | `{ id, expectedVersion, category?, title?, content?, position? }` → item |
| `knowledge.items.archive` | `knowledge.core` | `customize` | `change` | `{ id, expectedVersion, archived }` → item |
| `knowledge.items.pin` | `knowledge.core` | `customize` | `change` | `{ id, expectedVersion, pinned }` → item |
| `knowledge.search` | `knowledge.core` | (none: members) | `read` | `{ query (1–500), limit? (1–20) }` → `{ facts: { id, category, title, content }[] }` |

A source answers `{ id, kind, url, host, status, lastCrawlAt, lastErrorCode, pagesFound, version,
createdAt, updatedAt }`; an item `{ id, sourceId, origin, category, title, content, quote,
pageUrl, pinned, archived, edited, position, version, createdAt, updatedAt }` (`edited` a boolean,
never the person's id). Times as ISO strings. Categories validate against `KNOWLEDGE_CATEGORIES`
imported from the dependency-free subpath `@erp/knowledge/categories` (TKNWS01): add
`"@erp/knowledge": "workspace:*"` to `packages/api-contract/package.json` and, in
`.dependency-cruiser.cjs`, `T('knowledge', { subs: ['categories'] })` to the list of
`packages/api-contract` only, so the contract (and the browser bundle) can reach nothing else of
the package (`htmlparser2` stays out). If the rule cannot be written that narrowly, the contract
takes `z.string()` and the handler refuses a value that fails `isKnowledgeCategory` with
`VALIDATION` `{ path: 'category', code: 'invalid_category' }`; never copy the list by hand.

Handlers are thin: they call `sources.ts` (TKNWS05), `items.ts` (TKNWS04) and `retrieveKnowledge`
(TKNWS08) with `ctx.db` and `ctx.actor`, and map errors as `mapped` of
`packages/server/src/procedures/inbox.ts` (`ValidationError` → `VALIDATION` with its issues,
`KnowledgeNotFoundError` → `NOT_FOUND`, `KnowledgeConflictError` → `CONFLICT`). The daily crawl
cap: at most 3 crawls per source per UTC day (the first crawl of `add` counts), counted with
`countRequest(authDb(), 'auth', 'knowledge-crawl:<tenant>:<host>:<day>', { window: 86400, max:
3 })` (keyed by the site's host, so removing and adding the source again does not reset it) of `packages/server/src/auth/rate-limit.ts` (as `countDaily` of `procedures/ai.ts`),
after the running check and before the write; refused `VALIDATION` `{ path: 'id', code:
'knowledge_crawl_limit' }` (`path: 'url'` for `add`). A procedure of a source or item id of another
tenant answers `NOT_FOUND` and changes nothing.

Isolation: valid inputs in `packages/server/test/isolation-inputs/knowledge.ts` (as `inbox.ts`
there), with the world (`packages/server/test/isolation/world.ts`, `isolation-inputs/types.ts`)
giving each tenant both feature keys, one source (`knowledgeSourceId`, inserted with plain SQL in
state `ready`, so no crawl is queued in the world and `add`/`crawl` do not answer
`knowledge_crawl_running`; its `version` read again before each call) and one item
(`knowledgeItemId`); `add` runs after `remove` of the world's source or uses the entry's `prepare`
to delete it, so the valid call is not refused `knowledge_one_source`; a crawl the valid calls queue
runs in `isolation/jobs.test.ts` against `FAKE_EGRESS_DIR`, whose `200 {}` answer is `not_html`, so
it ends with no fact and no outside call; every id swapped to B's must answer
`NOT_FOUND` with nothing of B returned or changed; `remove` comes last. The billing-stage matrix
(`packages/server/test/billing-stage/matrix.test.ts`) then calls each in the four stages.

Tests `packages/server/test/procedures/knowledge.test.ts` (after `inbox-admin.test.ts`): each
procedure's happy path; a member without `customize` gets `FORBIDDEN` on every admin procedure and
may call `knowledge.search`; a tenant without the feature key is refused; `knowledge_url_refused`,
`knowledge_one_source`, `knowledge_crawl_running`, `knowledge_crawl_limit` (the fourth crawl of a
day), `knowledge_item_limit`; stale version `CONFLICT`; no answer holds `edited_by`, a job payload
or a page's text; `knowledge.search` returns only the caller's tenant's facts. The file finishes in
under ~15 s (seed with plain SQL, one world for all cases).

Add at the end of `docs/DECISIONS.md`: "TKNWS09: reuse existing countRequest (auth/rate-limit.ts)
for the daily crawl cap instead of a new counter or the source's crawl-run table"; "TKNWS09: reuse
existing procedure meta (feature, grant customize, effect) instead of port of the source's
role checks in knowledge/service.ts"; one line for `add` starting the first crawl.

## Read

- `autobuild/SPEC.md` Q37.8; `docs/design/part-37.md` sections 4 and 5
- `packages/api-contract/src/contract/inbox.ts` lines 1–60 and the `channels` part; `packages/api-contract/src/meta.ts`
- `packages/server/src/procedures/inbox.ts` lines 1–120; `packages/server/src/procedures/ai.ts` lines 200–230
- `docs/HOWTO.md` "Set `effect` on a new procedure"
- `packages/server/test/isolation-inputs/inbox.ts` lines 1–60, `types.ts`; `packages/server/test/isolation/world.ts` around `inboxChannelId`
- `packages/server/test/procedures/inbox-admin.test.ts` lines 1–120 (the test shape)
- `packages/server/src/knowledge/{sources,items,retrieve,index}.ts`; `.dependency-cruiser.cjs` lines 40–130

## Owns

- `packages/api-contract/src/contract/knowledge.ts` (new), `contract/index.ts` (one entry),
  `packages/api-contract/package.json` (one dependency), `.dependency-cruiser.cjs` (one rule), `pnpm-lock.yaml`
- `packages/server/src/procedures/knowledge.ts` (new), `procedures/index.ts` (one entry)
- `packages/server/test/procedures/knowledge.test.ts`, `packages/server/test/isolation-inputs/knowledge.ts` (new)
- `packages/server/test/isolation/world.ts`, `registry.ts`, `packages/server/test/isolation-inputs/types.ts` (additions)
- `docs/DECISIONS.md` (new lines at the end)

## Do not change

- Every frozen file (`packages/server/test/contract/**` included), `packages/knowledge/**`,
  `packages/egress/**`, the migrations, `e2e/**`. No block, page or screen.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/procedures/knowledge.test.ts packages/api-contract/test/contract.test.ts` passes with every case above
- `pnpm check:imports` passes with `@erp/knowledge/categories` the only path of the package the contract reaches
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts` passes with the ten procedures
- `pnpm kpi:k1 --gate` passes with 10 knowledge procedures covered (in the background)

## For the reviewer (independent review: permissions)

You did not see this work; review it as the independent review the rules require for a change to
permissions (`docs/REQUIREMENTS.md` section 12). It would have run on Fable; it runs on Opus at
high. Check every procedure's feature, grant and effect against the table, that ids of another
tenant answer `NOT_FOUND`, that `knowledge.search` exposes nothing beyond the four fields, that the
crawl cap cannot be bypassed by `add`/`remove`/`add`, and that answers hold no person id, job
payload or page text. Flag as MUST any duplicate of code that already exists on main (a second
rate limiter, a second error mapper written from scratch where `inbox.ts`'s shape fits). As your
last change before the report, append to the table of `autobuild/FABLE_OWED.md`:
`| TKNW | TKNWS09 | independent review of the knowledge procedures (grants, effects, isolation inputs, crawl cap) done on Opus at high; Fable second look owed | autobuild/reports/TKNWS09.review.md |`

## Out of scope

- The attack cases of Q37.9 (TKNWS10); screens (written to `autobuild/UI_DEFERRED.md` by TKNWS13).
