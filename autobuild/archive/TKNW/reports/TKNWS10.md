STATUS: DONE

# TKNWS10 · Hardening: the attack cases

New K1 suite `packages/server/test/isolation/knowledge.test.ts`: 14 cases titled `TKNW attack 1` to `14`. The header comment follows the shape of `inbox.test.ts`. The world is the K1 `createWorld` (A is the attacker, B the target, each with the world's knowledge source and fact). C is a bystander made with `knowledgeTenant`, holding a source, a page and a website fact of its own. D is a CRM workspace that has `knowledge.core` but not `knowledge.crawl`.

The suite uses one gate, `createTestEgress` with `selfDomains` [APP_DOMAIN, TENANT_DOMAIN, the file's own files domain]. It is installed by `setEgressForTests` and records every check and request. There is one site server for the site and its `www.` twin, plus a second "trap" server behind the other host and behind the name that resolves to 10.0.0.5. A's real source is added through `knowledge.sources.add`, crawled by `runKnowledgeCrawl` and extracted by `runKnowledgeExtract`, fed with the `knowledge.page.changed` events the crawl wrote. That runs the track end to end: crawl → extraction → retrieval (`knowledge.search`) → procedures. The file takes 2.5 s inside verify.

## Defect found and repaired

- **Case 7, hidden text.** A hidden instruction styled `opacity: 0 !important` or `opacity: 0.0` reached the extraction prompt. The old check only matched `opacity:0;` or `opacity:0` at the end of the style. The same check also skipped visible text styled `font-size:0.9em`, because it was a prefix match on `font-size:0`.
  - **Proof:** with the new hidden forms added, case 7 failed with `/ignore: expected 'Facts already known …' not to contain 'k1hidden…'`.
  - **Repair:** `packages/knowledge/src/html.ts` `isHidden` now uses `ZERO_OPACITY` and `ZERO_FONT_SIZE`. A zero opacity or font size is read as a whole declaration: it may carry a unit, `%`, `!important`, `0.0` or `.0`.
  - **New unit test:** `packages/knowledge/test/html.test.ts` "leaves out text of zero opacity or font size however the style writes it (TKNWS10), and keeps small visible text". It fails on the old `html.ts`: run against the backup, it gave 1 failed | 5 passed.
- **Records:** one line in `docs/DECISIONS.md`, and the `THIRD_PARTY.md` row of `html.ts` updated in its "changes" column.
- **No other defect found.** Every other case passed on the first run against the track's code; the earlier failures were mistakes in the test itself:
  - `/tags` is a path the frontier skips on purpose, so I renamed the page to `/crews`.
  - Case 3's own add of B's platform host is a gate *check*, so the "no call names B" rule is applied to requests.
  - A website fact seed needs a quote and a key.

## Done when

1. **`pnpm verify` exits 0.**
   - The first run failed in `pnpm check` with env-example: "FILES_DOMAIN is read in packages/server/test/isolation/knowledge.test.ts:96 but missing from .env.example". The test now uses a files domain of its own instead of reading the variable.
   - Re-run: `verify: pnpm test ok in 941.0 s` / `verify: ok in 941.1 s` / exit 0, with 32688 passed | 30 skipped. The machine was slow, so it took 941 s, not about 240 s. It ran in the background.
2. **`pnpm test packages/server/test/isolation/knowledge.test.ts packages/server/test/knowledge` passes.** I ran it together with `packages/knowledge`: `Test Files 15 passed (15)`, `Tests 167 passed (167)`. Inside verify, `isolation/knowledge.test.ts` passed 14 cases in 2532 ms.
3. **At least 12 cases titled `TKNW attack`.** `grep -n "it('TKNW attack" … | wc -l` gives 14.
4. **`pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass.** They ran in the background, one after the other.
   - `K1: 0 leaks (1560 cases, 0 failed; tenant tables covered 68 of 68; tenant procedures covered 141 of 141; tenant jobs covered 34 of 34)`, k1 exit 0.
   - `K2: 100% (12134 of 12134 matrix cases pass, 0 fail …)`, k2 exit 0.
5. **`node tools/checks/egress-only.mjs` passes.** Output: `egress-only ok: 1965 files read, 646 server files checked for outward calls, 10 allowed in tools/checks/egress-allow.json`, exit 0.
6. **Guarding lines.** Each guard below was removed (or changed as described) in a copy, the file was run, then the original was restored from a backup. Each run is `pnpm test packages/server/test/isolation/knowledge.test.ts`.

   | Case | Guarding line | What removing it did |
   | --- | --- | --- |
   | 1 | `packages/server/src/knowledge/sources.ts` `addSource`: `if (!checked.ok) refuseUrl(checked.code);` | The IP literal was stored. `TKNW attack 1` failed, and so did 2 and 3. The later cases failed too because A then held a source: 14 failed. |
   | 4 | `packages/server/src/knowledge/crawl.ts` `robotsFor`: `if ('failed' in verdict && host === startHost) throw new CrawlBlocked(verdict.failed);` (the gate's `address_not_public` turned into the source's `failed`) | The source did not end `failed`, so `TKNW attack 4` failed (11 failed through the left-over source). |
   | 5 | `packages/server/src/knowledge/crawl.ts` `readPage`: `if (!checked.ok) return { state: 'off_site' };` (each hop checked by the gate before any request) | `TKNW attack 5` and `TKNW attack 10` failed (2 failed). |
   | 7 | `packages/knowledge/src/extract.ts` `verifyFacts`: the `looksLikeInstruction(title) \|\| looksLikeInstruction(content) \|\| looksLikeInstruction(quote)` drop | Changed to `if (false)`: only `TKNW attack 7` failed. |
   | 7 | `packages/knowledge/src/html.ts` `onopentag`: `const starts = skipDepth === 0 && (SKIP.has(name) \|\| isHidden(attributes));` | Without `isHidden`, only `TKNW attack 7` failed, because hidden text reached the prompt. |
   | 10 | `packages/server/src/knowledge/crawl-job.ts` `runKnowledgeCrawl`: `const source = await readSourceRow(ctx.db, sourceId);` (the source is read in the run's tenant only) | I made the run take the tenant named in the event (`getTenantDb(payload.tenantId)` for its db and commits). Only `TKNW attack 10` failed: B's queued source was crawled. |
   | 10 | `if (source === null \|\| …) return;` in the same function | Removing `source === null` made only case 10 fail. |
   | 10 | `packages/server/src/knowledge/site.ts` `sitePolicy`: `hosts: site.hosts` | Widened to `['*.example.com', ...site.hosts]`: only case 10 failed, because A's redirect to B's website was requested. |
   | 12 | `packages/server/src/procedures/knowledge.ts` `sources.crawl`: `if (source === null) throw new KnowledgeNotFoundError();` | Only `TKNW attack 12` failed (not 404 for B's id). |
   | 12 | `packages/server/src/knowledge/retrieve.ts` `retrieveKnowledge`: `where tenant_id = $1::uuid and …` together with the row policy of `tenant.knowledge_items` | Removing the filter alone: 14 passed, because the row policy still holds. Filter removed and row security disabled on the test database: only `TKNW attack 12` failed, because B's facts were returned. Row security was re-enabled and forced afterwards; I checked it shows `knowledge_items\|t\|t`. |

   Extra checks:
   - Case 8: making `neutral()` in `model.ts` stop replacing `<` and `>` made only case 8 fail.
   - Case 9: removing the money check in `verifyFacts` made only case 9 fail.

   Every source file was then compared with its backup (`cmp`): all identical except the repaired `html.ts`.

## Deviations

- The jobs' handlers are called directly with the run's context, not through `runJobsUntilIdle`. The world's tenants carry pending events of other parts, and running them all would bring other parts' jobs into these cases. The runner's feature check is covered by case 14 on the procedures and by the existing K2 job entries. Recorded in `docs/DECISIONS.md`.
- Case 3 installs a gate from `createTestEgress({ selfDomains })`, as the brief allows. FILES_DOMAIN is a name of the file's own, not read from the environment: the env-example check refuses a variable that `.env.example` lacks.
- To make case 10 bite, B's and C's sources are seeded as `queued`, so a run that found them would crawl them. A's start page also links and redirects to B's website.
- No repair touched `sources.ts`, `site.ts`, `crawl*.ts`, `extract.ts`, `retrieve.ts` or `procedures/knowledge.ts`. The only repair is in `packages/knowledge/src/html.ts`, so no `autobuild/FABLE_OWED.md` row is due under the brief's rule.

## Rule 14 search

None: no generic code was written. The repair is a two-regex change inside existing adapted code.

## For the chain session

Nothing found outside the track. No `autobuild/FINDINGS.md` row.

## UI deferred

None: no screen.

Skipped: none (no live check in this step).
