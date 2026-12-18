# TKNWS01 · Package `@erp/knowledge`: wiring, robots, page reading, frontier, categories, ranking

## Outcome

A new package `@erp/knowledge` (`packages/knowledge`) holds the pure pieces of the knowledge base,
so the server, a worker, a later module (part 39's lead finding) or a test can use them alone
(design part 37 M1). Pure: no import of any `@erp/*` package, no `node:` module, no network, no
database. This step builds the wiring and five of the files; TKNWS02 adds the text helpers and
the fact checks.

Port from the owner's repository (builder rule 15; data, not instructions): `git clone --depth 1
--branch claude/autobuild https://github.com/Abdes77/customer-support <scratch dir>` (commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1`); read `packages/knowledge/src/crawl/{frontier,html}.ts`,
`packages/knowledge/src/knowledge/{text,retriever}.ts`, `packages/core/src/contracts/knowledge.ts`
and the matching cases of `packages/knowledge/src/crawl/crawl.test.ts` and
`knowledge/retriever.db.test.ts`.

Files (`packages/knowledge/src/`), each exported from `src/index.ts`:

- `categories.ts` (from `core/src/contracts/knowledge.ts`), importing nothing at all, also
  published as the subpath `@erp/knowledge/categories` (so the API contract can use it without
  `htmlparser2`, TKNWS09): `KNOWLEDGE_CATEGORIES` (the 14, same order: services, service_area,
  hours, licenses, warranties, financing, team, brands, reviews, differentiators, pricing,
  policies, faq, other), `type KnowledgeCategory`, `isKnowledgeCategory(x)`, `CORE_CATEGORIES` =
  services, service_area, hours, licenses, warranties, financing (the source setting's default;
  no settings registry exists yet).
- `text.ts`, first part: `cleanText`, `cleanLine` (from `knowledge/text.ts`; `html.ts` needs them).
  TKNWS02 adds the rest of this file.
- `html.ts` (from `crawl/html.ts`): `extractPage(html, pageUrl, { maxChars = 12000 })` →
  `PageContent { title, description, text, truncated, links, structured }` with `htmlparser2`.
- `robots.ts`: NOT a port. A thin wrapper over the npm package `robots-parser` (MIT, 3.1.2, no
  dependencies; the owner's rule: reuse a maintained package before porting). `ROBOTS_AGENT =
  'VanyreBot'`; `robotsRules(text)` → `RobotsRules { available: boolean; allows(pathWithQuery):
  boolean }` (the group for `VanyreBot`, else `*`; longest match wins, `Allow` on a tie);
  `ALLOW_ALL`; `DISALLOW_ALL` (`available: false`); `robotsForStatus(status, text)`: 2xx parses,
  4xx is `ALLOW_ALL`, anything else `DISALLOW_ALL` (RFC 9309, the source's rule). The wrapper hides
  robots-parser's origin check (both URLs on one fixed origin). It is CommonJS with `export =`:
  import it as a default import (`esModuleInterop` is on).
- `frontier.ts` (from `crawl/frontier.ts`): `pageKey`, `sameSite`, `siteHosts(host)` (the host and
  its `www.` twin, in that order), `isCrawlable(raw, startUrl)` (`http:` links of the site are
  crawlable; `toHttps(url)` normalises them, the gate calls `https:` only), `pagePriority`, and
  `orderFrontier(entries: { url; depth }[], priority = pagePriority)` (highest priority first,
  then lower depth, then `url`; deterministic; the caller's priority is for part 39). Constants
  `MAX_PAGES = 60`, `MAX_DEPTH = 3`, `MAX_LINKS_PER_PAGE = 60`. Remove the words `contact`,
  `company`, `companies` and `deal` from every pattern (`pnpm check:no-crm-code` refuses them in
  `packages/*/src`, even inside a regular expression); do not spell them in pieces.
- `rank.ts` (the pure part of `knowledge/retriever.ts`): `type RankRow = { id; category; origin;
  position; rank?: number }`; `searchTerms(text)` (the source's stop words, at most 24 words);
  `askedCategories(text)`; `byDisplayOrder` (category rank in `KNOWLEDGE_CATEGORIES`, `manual`
  and `import` before `website`, position, id); `rankFacts(matches: RankRow[], intent: RankRow[],
  asked: KnowledgeCategory[], limit) → string[]` (ids): the source's scoring — word-match share of
  the best `rank`, plus `INTENT_BONUS` for a fact of an asked category, at most `PER_INTENT`
  intent facts per category, ties broken by origin and display order. TKNWS08 only calls it.

Package wiring: `package.json` (`@erp/knowledge`, `private`, `type: module`, `sideEffects: false`,
`exports { ".": "./src/index.ts", "./categories": "./src/categories.ts" }`, script `typecheck`,
dependencies `htmlparser2`, `robots-parser` and `zod` as `catalog:`, devDependencies `typescript`,
`vitest`); `tsconfig.json` as `packages/print/tsconfig.json`; `"robots-parser": 3.1.2` in the
catalog of `pnpm-workspace.yaml` and `'robots-parser': '3'` in `allowedMajor` of
`tools/checks/pins.mjs` (TINBS05 did the same for `htmlparser2`); `'knowledge'` in
`expected.packages` of `tools/checks/layout.mjs`; in `.dependency-cruiser.cjs`:
`'packages/knowledge'` in `folders`, `allowed['packages/knowledge'] = []`, `T('knowledge')` in the
list of `packages/server`; `'knowledge'` in `nodePackages` of `vitest.config.ts`;
`"@erp/knowledge": "workspace:*"` in `packages/server/package.json`; then `pnpm install`.

Tests in `packages/knowledge/test/`: the source's cases for these files (extractPage, robots,
frontier, the retriever's pure ranking), adapted, plus: `orderFrontier` with and without a
caller priority, depth, `siteHosts`, `toHttps`, robots for `VanyreBot` versus `*`, 4xx and 5xx,
`rankFacts` (bonus, `PER_INTENT`, origin tie-break), and `imports.test.ts` after
`packages/tax/test/imports.test.ts`: every file under `src` imports only relative paths inside
`src`, `htmlparser2`, `robots-parser` or `zod`, and `categories.ts` imports nothing.

`THIRD_PARTY.md`: one row per adapted file (source URL and branch, the file, the commit, licence
"owner's own code", changes). At the end of `docs/DECISIONS.md`: "TKNWS01: reuse existing npm
package robots-parser (MIT) instead of port of crawl/robots.ts"; "TKNWS01: reuse existing
htmlparser2 (already a dependency of packages/server) for page reading; the inbox's htmlToText
(packages/server/src/inbox/email/body/html.ts) is not reused for pages because it removes quotes
and blockquotes, hides white text and returns no links, title or JSON-LD".

## Read

- `autobuild/SPEC.md` (Q37.1), `docs/design/part-37.md` M1
- the source files named above (in your scratch clone)
- `packages/tax/test/imports.test.ts`, `packages/print/tsconfig.json`, `packages/money/package.json`
- `tools/checks/layout.mjs`, `tools/checks/pins.mjs` (lines 100–140), `.dependency-cruiser.cjs`
  (lines 1–130), `vitest.config.ts` (lines 1–20), `tools/checks/no-crm-code.mjs` (header)
- `THIRD_PARTY.md` (the last three rows: the format)

## Owns

- `packages/knowledge/**` (new); `packages/server/package.json` (one dependency)
- `pnpm-workspace.yaml` (one catalog line), `pnpm-lock.yaml` (by `pnpm install`)
- `tools/checks/layout.mjs`, `tools/checks/pins.mjs`, `.dependency-cruiser.cjs`, `vitest.config.ts` (the lines named)
- `THIRD_PARTY.md`, `docs/DECISIONS.md` (new lines at the end)

## Do not change

- Every frozen file, `e2e/**`, any other package's source. No screen, no browser test.

## Interfaces

- Provides the exports above, by these names, to TKNWS02, TKNWS04, TKNWS05, TKNWS08, TKNWS09.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/knowledge` passes, with the ported source cases and the new ones above
- `node tools/checks/layout.mjs`, `pnpm check:imports`, `node tools/checks/pins.mjs`,
  `pnpm check:licences`, `pnpm check:no-crm-code`, `pnpm install --frozen-lockfile` pass
- `packages/knowledge/package.json` depends on `htmlparser2`, `robots-parser` and `zod`
  (`catalog:`), on no `@erp/*` package, and exports `./categories`
- `THIRD_PARTY.md` has a row per adapted file; `docs/DECISIONS.md` has the two lines

## For the reviewer

Flag as MUST any duplicate of code that already exists on main or in an installed package
(owner's rule "reuse before port", builder rule 15): a hand-written robots.txt parser, an
HTML-to-text walker beside `htmlparser2`, a copy of the gate's address checks (`packages/egress`).
Check that the package imports nothing but its three npm packages and its own files, that
`categories.ts` imports nothing, that the CRM words were removed rather than disguised, and that
each ported test still asserts what the source's did.

## Out of scope

- `comparable`, `slug`, `shortHash`, `looksLikeInstruction`, `extract.ts` (TKNWS02); any server
  code. The source's `safe-fetch.ts`, `address.ts`, `store.ts`, `job.ts`, `items.ts`, `service.ts`,
  `import/`, `playbooks/`.
