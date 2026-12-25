# Spec of track TFIG5: help articles and first steps

Part 57, figures and advice (`docs/design/part-57.md`; read D16, 3.1 (5780), 4.2, 4.7, 5). Help articles in the words of the company's industry, found by search, by page and by error code, and a list of first steps per role that ticks itself where the platform can see that a step is done.
Inventory row: help and first steps (02.10, 24.08).
Needs: TIP4 (a company's industry, `packSection`), TIP11 (`wordsOf`), TIP1 (the section `help`). Migration 5780; numbers 5780 to 5789 are this track's. Step ids `TFIG5S01` and on. Branch `claude/final-build-tfig5`. Feature keys `help.articles`, `help.first_steps`, both off.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. Step gates run the
step's own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
the catalogs, in every language file there. Words are neutral: unit, sale, seller, buyer, job; no word of one trade outside a test's example pack. Nothing here may stop a hosted
app from starting when a variable is missing. Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

**Held.** No track of parts 49 to 57 starts before TIP2 and TIP8 of part 48 are in `main` or in the lane as code. S01, S02, S03 and S06 need nothing of part 48.

## Where the track starts

- There are no help articles and no first-steps list today. `records.search` searches records across types with the caller's rights.
- Built-in texts are catalogs: `packages/i18n/locales/{en,ar-XB}.json`; server modules carry their own (`packages/server/src/print/locales/en.json`). The check `literal-text` guards them.
- The shell bundle is 319.73 kB of at most 350 kB compressed: no article may enter the client's code. The help drawer is loaded on demand.
- A company's own facts and instructions are the knowledge base (`packages/knowledge`, parts 37 and 45). Product help is apart from it.
- Error codes of connections: `packages/server/src/connectors/` and `import-schedules/`.
- The assistant (part 46) offers `help.*` as `read` actions through its rule rows.

## Reuse

`minisearch` (MIT, 7.3.0; looked up on 23 December 2026) as the search index in the server's memory; the step checks licence, size and age again. Catalogs and their checks. New: the article format, the matching by page and code, the steps.

## Requirements

- **Q57.108 An article.** Package `packages/help` (`@erp/help`, server side): `defineArticle({ key, features, audiences, pages, codes, related })`; texts in `packages/help/locales/<language>/<key>.md` with a title, a summary of one sentence, numbered steps, and "if it does not work". Limited Markdown (headings, lists, links to articles and pages); raw HTML is refused.
- **Q57.109 The check.** `tools/checks/help-articles.mjs` with a self-test. It fails only on a fault in an article that exists: a catalog language without it, an unknown feature key, page or code, raw HTML, a word of one trade, a word reference that Q57.110 refuses. Feature keys and failure codes without an article are printed and never fail, so no other chain has a duty and `pnpm check` stays green when a module arrives. `--coverage` measures what this track itself delivers, at its acceptance.
- **Q57.110 The industry's words.** Words stand in the text as `$t(words:unit.one)`, `$t(words:unit.many)` and so on, never right after "a", "an" or "the" (the forms `a` and `the` are there for that). They are filled on the server with `resolveWords` and `wordsOf(ctx, language)`; without a pack that gives the neutral words. The check of Q57.109 refuses a word or form nobody defined and one after an article. Search looks in the filled text.
  The pack section `help` (`packages/industry-packs/src/sections/help.ts`; neutral: empty) holds keys of articles and first steps to leave out or put first, read without a class. The check of Q57.109 compares the keys in the packs with what exists (S05 adds both rules to it). Test with the packs `boats` and `services`; an article or step that needs units is absent where `unitType` is null.
  This track needs TIP4, so S05 also makes `ports/pack.ts` read `packSection` and `packSections` for the section `figures`, if no earlier track did.
- **Q57.111 Only what one has.** `help.search`, `.get` and `.forPlace` give only articles of features the workspace has and audiences the caller belongs to; another is `NOT_FOUND`.
- **Q57.112 Searching.** `help.search({ query })`: at most 10, by title, summary, keywords and text, with prefix and one typing error, in the reader's language, else English and said so. Queries are not stored. 20 set questions, written before the articles, find the right one in the first three.
- **Q57.113 In place.** `help.forPlace({ page?, code? })`: the article for the page or the error. A failed import with a refused sign-in at the other side gives the article whose steps end in "test the connection"; following its steps through the API makes the next run succeed. This is a test.
- **Q57.114 First steps.** `defineFirstStep({ key, audience, feature, article, page, done? })`. Audiences come from rights, not from names or the pack's role sets: `admin` (grant `customize`), `lead` (named action `people_figures`), `seller` (may create the sale type), `worker` (may work on work orders), `everyone`. `done(ctx)` looks at the caller's own data (a unit exists, a connection works, one's name and language are set); steps without it are ticked by hand.
- **Q57.115 The list.** `help.steps.list`: at most 12 steps for the caller in order, with state, article and page. `help.steps.mark` writes one's own row in `tenant.first_steps_done` (`done`, `skipped`), through `commitChange`; nobody sees another person's list. A module switched on later adds its steps; that is the training for a new module. A list where all is done or skipped is empty.
- **Q57.116 A new employee.** Test: a person with the role of a seller finds a unit by its title (`records.search`), its open tasks (`records.list` by the unit) and the guide on that subject (`help.search`), in three calls. For the company without units the same with an assignment.
- **Q57.120 Screen: help.** A button in the header of every page and a link beside each error with a known code open a drawer: the article for this place, search, reading, back. Loaded on demand; the shell grows by at most 1 kB compressed. Focus goes in and comes back; Escape closes.
- **Q57.121 Screen: first steps.** Block `help.first_steps`: steps with tick, link and article; a tick by hand where nothing can be checked; gone when all is done or skipped. It stands on top of the help drawer, and an admin can put it on the home page of a role (`config.homePageId`, in `main`). The "Today" page of `docs/REQUIREMENTS.md` section 23 is in no track of the catalog; nothing here needs it, and whoever builds it can place the block.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFG9 finding | 20 of 20 questions in the first three | `pnpm test packages/help` |
| Coverage, once, at this track's acceptance | 100 % of the failure codes of connections and scheduled imports, and of the feature keys of parts 48 to 58, that are in `main` then | `node tools/checks/help-articles.mjs --coverage` |
| `help.search` | p95 at most 50 ms; the index takes at most 20 MB per process | `pnpm test packages/server/test/help`, printed |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, with this track's cases of design 5.2 | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6, request path and shell bundle | within noise of `autobuild/kpi.json` at the start; the shell grows by at most 1 kB compressed | `pnpm kpi:k6` |

## What changes for people using the app

Nothing until a key is on. Then a help button in the header, and in its drawer the first steps.

## Independent review

Step S11 on Opus at high effort: no access rule changes; it checks that an article's absence tells nothing but the feature list, that no HTML gets through, and it reads every article for truth against the product.

## Frozen clauses changed

None.

## Out of scope

A company's own articles (knowledge base); videos; a guided tour over the screens; an AI that writes articles; the chat.

## Decisions taken by default

- Articles are part of the product and change with a release; a pack changes words and may leave out or order articles and steps, not write text.
- English and the test language first; other languages when the platform's catalogs have them.
- A manual tick is believed.

## Screens

Built here, after the API, from the table of design 4.7 (states empty, loading, no right, error, locked; phone). Look: `autobuild/designs/vanyre/`. Existing blocks and tokens first; words from the catalogs and the pack; `start` and `end`; data only through the hooks of `@erp/blocks`; a hidden field or a refused figure leaves no trace. One short browser path in one spec file, the states as component tests, and `pnpm test:a11y`; the suite's limit is not raised.

| Screen | Built of | Procedures | Requirement | Step |
| --- | --- | --- | --- | --- |
| Help drawer and its button | the shell's drawer (board 25 on 13 and 19), `packages/runtime/src/help/`; no block, because it stands on every page | `help.search`, `.get`, `.forPlace` | Q57.120 | S09 |
| First steps | new block `help.first_steps` (board 26): the steps are no records | `help.steps.list`, `.mark` | Q57.121 | S10 |

Browser path: `e2e/help.spec.ts`: a new employee opens help, ticks a step, opens its article from the list, searches for another.

## For the planner of the track

Not settled by the design; look at the code first and write the answer into the plan.

- How the script knows that a key belongs to parts 48 to 58: `FEATURES` has only `key` and `description`. A list in the check's own fixture, made at the acceptance, is enough, because nothing later depends on it.

## Used of part 48

- `defineSection` (TIP1), `packSection` (TIP4), `resolveWords` (TIP1) and `wordsOf` (TIP11), through `ports/pack.ts`; `unitType`.
- No module: the drawer stands on every page. Only the feature keys and one's rights decide what is shown.

## Step outline

Models by section 13 of `autobuild/COORDINATION.md`: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on the database or on
concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIG5S01 | Format and check | build | `packages/help`, `defineArticle`, parser, the check with fixtures. `pnpm check`, its self-test | opus, high | opus, high | Q57.108, Q57.109 |
| TFIG5S02 | Search and reading | build | Index, three procedures, language fallback. `pnpm test packages/server/test/help` | sonnet, medium | opus, high | Q57.111, Q57.112 |
| TFIG5S03 | Articles: the platform and failures | build | Records, import, connections, reports, roles; each failure code. `pnpm check` | sonnet, medium | opus, high | Q57.109, Q57.113 |
| TFIG5S04 | Articles: the modules | build | Every module of parts 48 to 58 that is in `main`. `pnpm check` | sonnet, medium | opus, high | Q57.109 |
| TFIG5S05 | The industry's words | build | Words in the articles, the section `help` with lines in the three packs, `ports/pack.ts` on the real functions. `help-words.test.ts`, `pnpm test packages/industry-packs`, `pnpm check` | opus, high | opus, high | Q57.110 |
| TFIG5S06 | Table and progress | build | 5780, `help.steps.*`, audiences from rights. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q57.114, Q57.115 |
| TFIG5S07 | The steps | build | At least five steps per audience with their checks. `first-steps.test.ts` | sonnet, medium | opus, high | Q57.114, Q57.115 |
| TFIG5S08 | New employee, failed import | test | The two stories through the API, for both companies. `help-stories.test.ts` | opus, high | opus, high | Q57.113, Q57.116 |
| TFIG5S09 | Screen: help | build | Button, drawer, error links, size of the shell. `pnpm test packages/runtime`, `pnpm kpi:k6`, `pnpm test:a11y` | opus, high | opus, high | Q57.120 |
| TFIG5S10 | Screen: first steps | build | Block, on top of the help drawer, on a home page in the test. `pnpm test packages/blocks/test/help`, `pnpm test:e2e e2e/help.spec.ts`, `pnpm test:a11y` | opus, high | opus, high | Q57.121 |
| TFIG5S11 | Review | review | Findings repaired. `node tools/checks/findings.mjs --closed TFIG5S11` | opus, high | opus, high | all |
| TFIG5S12 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; K6 compared; `docs/ARCHITECTURE.md` (section 10 names each procedure), `docs/HOWTO.md`, `docs/THREAT_MODEL.md`, `docs/RUNBOOK.md`, `docs/DECISIONS.md`; `docs/HOWTO.md` gains "Add a help article and a first step" | sonnet, medium | sonnet, medium | all |

Order: S01; S02 and S03 after S01; S04 after S03; S05 after S02; S06 independent; S07 after S03 and S06; S08; S09 after S02; S10 after S07 and S09; S11; S12.
