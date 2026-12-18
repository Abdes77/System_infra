# Plan review of track TKNW

Round 1, 17 December 2026: three read-only critics, all on `opus` at `high` (no Fable, owner's
rule of 9 December 2026): completeness and architecture, step design, model and cost.
39 findings (11 MUST, 28 SHOULD), merged into 28 items; all applied by the planning agent except
one SHOULD rejected for cost (a separate frozen-tests step before the crawl step).

Main changes:
- `models` is `["haiku","sonnet","opus"]`, so retries and third review tries never reach Fable.
- Crawl slices and extraction calls fit the job runner's 20 s run limit (gate `timeoutMs` 5000,
  slice budget about 14 s, `askModel` gains optional `abortSignal`/`timeoutMs`/`toolChoice`/
  `maxOutputTokens`, no SDK retries); DECISIONS lines record the departures from the spec.
- Stuck sources recover (stale `crawl_started_at`, `failed` on the last attempt); robots.txt per
  host, gate errors on robots defined; redirects followed by the crawl itself, each hop checked
  by the gate and robots.
- Categories reach the contract through a dependency-free subpath `@erp/knowledge/categories`.
- `rankFacts` takes category, origin and position, so the source's ranking is ported once.
- KK3 timing runs behind `KNOWLEDGE_KPI=1`; the share target stays in `pnpm verify`.
- Steps split to focus the security reviews: 13 steps; independent reviews (opus high, a line in
  `autobuild/FABLE_OWED.md`) on the tables, the crawl through the gate, the procedures, any
  hardening repair of those, and the whole-track review TKNWS11 and its repairs.
- The crawl is shaped for a later `crawlSite` entry point (part 39): DB-free `knowledge/site.ts`,
  exported `readPage`, `crawlSlice`, `CrawlPageStore`; part 39 itself is not built.
- `protect` lists enforce the briefs' "do not change" paths; `packages/knowledge/**` stays open
  to the hardening and review steps so they can repair the pure fact checks.
- The track's `autobuild/SPEC.md` step outline matches the 13-step plan.

Round 2 not run: every MUST was applied and `node autobuild/ab.mjs validate` is clean
(13 steps, 0 errors, 0 warnings).
