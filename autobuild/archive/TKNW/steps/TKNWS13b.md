# TKNWS13b · Documents, screens for later, port record (replaces TKNWS13)

TKNWS13 was skipped only because TKNWS12 was blocked by a wrong check (see `autobuild/steps/TKNWS12b.md`).
This step is TKNWS13 unchanged, except that the acceptance readings come from TKNWS12b
(`autobuild/reports/TKNWS12b.md`) and the screen rows and DECISIONS line carry the id TKNWS13b.


## Outcome

The shared documents describe the knowledge base as built, the screens it would have had are
listed for the owner's mockups, and the port record is complete, so the next person (or TKNW2,
or part 39's lead finding) can use the module without reading the track. Added lines only: what
other tracks wrote is not rewritten (`autobuild/CHAIN.md` rule 4). The screens and the licence
record are folded into this step (`autobuild/SPEC.md` outline): each porting step already wrote its
`THIRD_PARTY.md` rows, so here they are only checked.

1. `docs/ARCHITECTURE.md`: a section "Knowledge base (track TKNW)" at the end: the package
   `@erp/knowledge` and what is pure; the three tables; the flow `knowledge.sources.add`/`.crawl`
   → job `knowledge.crawl` (slices, the gate policy, robots, page states) → event
   `knowledge.page.changed` → job `knowledge.extract` (askModel with the forced `record_facts`
   tool, `verifyFacts`, store rules, billing stage and AI allowance) → `knowledge_items`; the
   bounds that keep each run under the runner's 20 s (slices of about 14 s, 12 s model calls); the interface of design
   part 37 section 10 as built (`coreFacts`, `retrieveKnowledge`, `KnowledgeFact`, from
   `packages/server/src/knowledge/index.ts`); `crawlSlice`, `readPage`, `CrawlPageStore`,
   `siteOf` and `sitePolicy` as the reusable per-site crawl (the shape part 39's `crawlSite` can
   wrap); the ten procedures with feature, grant and effect; the optional members of
   `AskModelInput`; the subpath `@erp/knowledge/categories` used by the contract. Names exactly as in the code (read it).
2. `docs/HOWTO.md`: "## Read a tenant's website into facts" (grant the two keys, add the source,
   what happens, how to re-crawl, the daily cap and the AI allowance, `KNOWLEDGE_CRAWL_INFO_URL`)
   and "## Use the knowledge base from a module" (call `coreFacts`/`retrieveKnowledge` with the
   turn's tenant, treat facts as data in a prompt, never copy them into records; reuse
   `crawlSlice` with your own `CrawlPageStore` for another kind of crawl).
3. `docs/RUNBOOK.md`: a section "Knowledge: a website crawl that fails" (read the source's
   `status`, `last_error_code` and its page states; the codes `robots_unavailable`,
   `address_not_public`, `host_not_allowed`, `knowledge_ai_limit`, `knowledge_extract_failed`,
   `knowledge_spend_paused`, `knowledge_crawl_failed` (page codes on the page rows, crawl codes on
   the source);
   what to tell the tenant).
4. `docs/BUILD_REPORT.md`: "## Final build, track TKNW": steps, the readings of TKNWS12b (from
   `docs/KPI_LOG.md`, not re-measured), the reuse decisions (the `docs/DECISIONS.md` lines
   "reuse existing … instead of port" of TKNWS01–TKNWS09, and the steps of the first outline
   folded into others: limits into the extraction and procedures steps, screens and licences into
   this one), the independent reviews and their `FABLE_OWED.md` rows, what is
   left for TKNW2.
5. `docs/HUMAN_TODO.md`: one item under its environment-variables section: set
   `KNOWLEDGE_CRAWL_INFO_URL` to a public page that describes the crawler (optional; the crawl
   works without it).
6. `autobuild/UI_DEFERRED.md`: a subsection "### Track TKNW (knowledge base), added by TKNWS13b"
   with the three rows of "Screens for later" of `autobuild/SPEC.md` as table rows
   `| TKNW | TKNWS13b | <what the screen must do> | <procedures> |`, procedures named exactly as built (`knowledge.items.*`,
   `knowledge.sources.*`, `knowledge.search`).
7. `THIRD_PARTY.md`: every file of the track that was copied or adapted from
   `Abdes77/customer-support` has its row — at least `packages/knowledge/src/{html,frontier,text,
   extract,rank,categories}.ts` and `packages/server/src/knowledge/{items,sources,crawl,model,
   extract,retrieve}.ts` — (source URL and branch, source file, commit
   `5e75fe36b576617e6b0c1c77781239d5c18196c1`, licence "owner's own code", changes); add a missing
   one. Compare with `git diff origin/main --name-only` and each step's report.

Add at the end of `docs/DECISIONS.md`: "TKNWS13b: the screens and licence steps of the first outline
folded into the documents step; each porting step wrote its own THIRD_PARTY.md rows".

## Read

- `autobuild/SPEC.md` ("Screens for later", "What changes for people using the app")
- `docs/design/part-37.md` section 10
- `docs/ARCHITECTURE.md` section "Unified inbox (track TINB)" (the shape); `docs/HOWTO.md`
  "Add an inbox channel" (the shape); `docs/BUILD_REPORT.md` "Final build, track TINB" (the shape)
- `autobuild/UI_DEFERRED.md` lines 220–240; `docs/KPI_LOG.md` (the TKNW rows)
- `autobuild/reports/TKNWS*.md` (deviations and what was built); `docs/DECISIONS.md` (the TKNWS lines)
- `packages/server/src/knowledge/index.ts`, `packages/api-contract/src/contract/knowledge.ts`

## Owns

- `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/BUILD_REPORT.md`,
  `docs/HUMAN_TODO.md` (added lines only), `docs/DECISIONS.md` (new lines at the end)
- `autobuild/UI_DEFERRED.md` (the subsection), `THIRD_PARTY.md` (missing rows only)

## Do not change

- Any code, test or tool (`packages/**`, `apps/**`, `tools/**`, `templates/**`); every frozen file;
  `CLAUDE.md`, `docs/README.md`; what other tracks wrote in the shared documents.

## Done when

- `pnpm verify` exits 0
- the two HOWTO headings, the BUILD_REPORT heading and `retrieveKnowledge` in `docs/ARCHITECTURE.md` exist
- `autobuild/UI_DEFERRED.md` has the three `| TKNW | TKNWS13b |` rows naming `knowledge.search`
- `node tools/checks/report.mjs --extras`, `node tools/checks/owner-docs.mjs`, `pnpm check:licences` pass
- `THIRD_PARTY.md` has a row for each server file of item 7 and at least six naming `packages/knowledge`
- `git diff --numstat HEAD` of the five shared documents shows no deleted line

## For the reviewer

Check every name, path, code and number in the new text against the code and `docs/KPI_LOG.md`;
nothing claimed that the code does not do; no line of another track rewritten. Flag as MUST any
document that describes a duplicate of existing code as new (builder rule 15).

## Out of scope

- Code changes of any kind; merging `main`.
