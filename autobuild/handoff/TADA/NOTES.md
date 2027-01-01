# Notes: the three briefs against the code of 31 December 2026

**While this was written the merging agent repaired the merge in the working tree (not committed when last looked at, 21:55 UTC): the body of `readBusiness` is swapped with a test for
internal facts and `ai.sends`, and `neutral-words-allow.json`, `docs/ARCHITECTURE.md` and `packages/server-admin/src/lifecycle/export-columns.ts` are filled.** TADAS04d is written for that state.

Compared: the track at `06351c06cd`, main `2efc83bb8`, and their merge `19da6f597e` (file:line is of the merge). Nothing was run but the reading
commands of `tada-checks.mjs` (`scope`, `free`, `needs`, `clean`, `names`) in a detached checkout. "Merge logs" are the merging agent's `check.log`, `tc.log`, `lint.log`.

## 1. Differences

### Whole track, after the merge

| Old | New | Evidence |
| --- | --- | --- |
| `pnpm check` passes | It was **red on the merge commit**, repaired since: `knowledge-door` (3 places in `planner/knowledge.ts`) and `neutral-words` (16 places in `trades.json`, `words/{customers,phrases,restricted}.json`). new files of the planner must hold none of those words | `check.log` lines 48 to 78; `tools/checks/neutral-words.mjs:1` |
| | Exact counts: trades.json car 2, truck 1, garage 1; customers.json car 2, vehicle 1; phrases.json car 2, garage 1, tire 2, truck 2, vehicle 1; restricted.json car 1. Precedent: the ad text's word list | `check.log:63-78`; `neutral-words-allow.json:2-6` |
| `@erp/ads` can be imported by the server | **Nobody imports it and the server may not**: no dependency, no edge in the import rules, so typecheck and `imports` would fail | `packages/server/package.json:37-69`; `.dependency-cruiser.cjs:234-269`; `docs/ARCHITECTURE.md:48` |
| A full `pnpm verify`: 1,150 to 1,900 s | 83 to 153 minutes on a session's machine | order 1031; 13,620 s of tests in 3,861 files (`tools/test/shard-durations.json`) |
| `scope`: ALLOWED | lacks nine files that main made necessary (section 3) | |

### TADAS04d

| Old | New | Evidence |
| --- | --- | --- |
| after TADS too; depends on TADAS01 | TADK and TADW; depends on TADAS00 | coordinator |
| `readBusiness` not owned | swapped by the merge repair; owned here for `factsMayLeave` and to be proven through the brief | `docs/HOWTO.md` "Read the knowledge base", last point; SPEC Q41.1404 |
| `listItems`, `listSources`, own SQL and runtime reader | `readKnowledge(db, advertisingReader, { categories, website: true })` | `knowledge/read.ts:368`; `readers.ts:60` |
| internal facts come through | never selected: a public reader gets `public` at every setting; `off`, or an unknown word: nothing, no website either | `may-leave.ts:22-28`, `:39-49`; `read.ts:386` |
| `byPerson`: not `website`, or edited | `manual`, `answer`, or edited, so `import` would turn to false; the repair adds `import` and `file` and so keeps TADAS04a's rule; `public`, which the old formula would call a person's, is false | `read.ts:226`; old `planner/knowledge.ts:64`; `knowledge.test.ts:88-107` |
| order: display order | the same rule; origin rank company, website, public | `read.ts:215`; `items.ts:39` (500 at most) |
| pages: 200, https, shortest path | the same, only of a source of kind `website` | `read.ts:93`, `:142-156` |
| `custom-domains.ts` lines 295 to 330 | not needed: it holds the domains, which are TADS's | `custom-domains.ts:311` |
| `platform.tenants.name` "through the way the server already reads it" | `platformApi().email_tenant_info(tenantId)` → `name`; the rule for an entity without a name is `entityName` | `money/entity-names.ts:9`, `:30` |
| `gatherBrief` "with the planner's key off" | the key does not exist before TADAS08: tested without any key | `packages/config/src/feature-keys.ts` |
| `advertiserDetails(db)` when TADM is in main | not in main: no call | `packages/server/src/advertising/` has no `managed/` |

### TADAS08

| Old | New | Evidence |
| --- | --- | --- |
| `countDaily` before the request | `refuseAiCall` (the month's tokens, then the day) and `writeAiUsage`; `countDaily` alone would pass the month's limit | `ai/allowance.ts:51-65`, `:67`; `ai/ads-text/index.ts:247`, `:261` |
| `askOnce(..., { ask?, ... })` | `ask` required: two registers go by the file that names `askModel`; if `ask-once.ts` named it, the ad text's entry would have to go and the helper stand there | `test/ai/model-callers.test.ts:85-88`; `tools/checks/automations-registered.mjs` ("no longer asks a model") |
| | new caller in **two** registers: `CALLERS` and `automations/exceptions.json` | `model-callers.test.ts:18`; `exceptions.json:44-48` |
| `end`, `now` given | optional: `imports.test.ts` lets no file of the planner read the clock, and `adsNow` is not there; `options.now` for the day and month | `imports.test.ts` (`timelessDate`, `clock`) |
| a time-out | main counts a request cut off as `ai_turns_unmetered`; the ad text does not, and its protected test holds that | `ai/usage.ts:34-43`; `write.test.ts:684-694` |
| key in features.ts, contract.test.ts, testing.ts, billing/support.ts | feature-keys.ts **and** features.ts (else no compile), contract.test.ts (list and title), ads-connectors.test.ts; **not** testing.ts and support.ts (prefix) | `docs/HOWTO.md:302`; `features.ts` end; `testing.ts:171`; `support.ts:109`; `ads-connectors.test.ts:45-56`, `:220-223` |
| `packages/server/test/ai/ads-text` may be missing | it is there: input, prompt, support, write | `git ls-files` |
| `neutral` "is private" | exported now, but only `knowledge.ts` may import that folder | `knowledge/model.ts:85` |
| `ai.sends` unknown | asked again before the request, by `factsMayLeave`; the extraction does the same | `knowledge/extract-gate.ts:23` |
| `AI_TASKS` has 6 names or fewer | 7; `ads.plan` is the eighth | `ai/tasks.ts:10-18`; `tasks.test.ts:23-31` |
| no case folder yet | still allowed: nothing walks `AI_TASKS` for folders; `ai-tasks` asks evidence only for a cheaper setting | `test/ai-eval/args.ts`; `tools/checks/ai-tasks.mjs` |

### TADAS02c

`checkPlan` and `checkAdText` are as the brief takes them; their codes stand in the brief's table (`packages/ads/src/plan.ts:10-39`, `plan-rules.ts`;
`packages/ads-text/src/types.ts:74-103`). **All 13 groups can be written.** Ten are refused now. Waiting: "a place nobody named" (no
checker sees it), "a key used before" (`checkPlan` knows one plan; `planVersionProblems`, `diff.ts:477`, gives `changed_in_place` only when something else
changed), "another tenant's file" in a plan (`PlanContext` holds no files: `plan.ts:48-61`). The place of the good answer and plan was open: `cases/bad/good/`.

## 2. What the rules of the repository say now (point f)

- "Any copy of record data" (CLAUDE.md, "Data") does not touch these steps: facts and legal entities are not record data, nothing is read from records.
  No table is made. The 28 days are only TADQ's (contract, section 3): ids beside words, as the brief has it.
- What the AI may be sent: `ai.sends` with the reader's audience (`docs/ARCHITECTURE.md`, "Who is given what"), and the route `ai.route_eu`
  (`routeOf`). "Never copy facts into records: a fact is read again on each turn" (`docs/HOWTO.md`, "Use the knowledge base from a module", 2) is about records;
  our run does hold a copy in `work` (section 5, first proposal).

## 3. The gates and `tada-checks.mjs`

- After the merge: `scope` ok, `clean` ok, `needs tadk tadw` ok, `free` ok. `--first-parent --no-merges` leaves the 8,800 commits out, the base commit is
  still found, `codeFiles` and `report` need nothing.
- `free` fails from TADAS04d on, rightly (`@erp/ads`); none of the three gates runs it.
- `covered` is not used any more: without a full run of its own step it only runs the named tests.
- **Corrected**: `ALLOWED` gets feature-keys.ts, model-callers.test.ts, ads-connectors.test.ts, automations/exceptions.json, neutral-words-allow.json, server-admin's lifecycle/export-columns.ts
  (both only for the merge repair, if it is a commit of its own), .dependency-cruiser.cjs, packages/server/package.json, pnpm-lock.yaml. Nothing else changed. Tried in the checkout: these pass, another file of tools/checks is still refused.
- A gap that was there before: `verified` compares only the track's own files, so a merge of `main` after `save` is not seen. Do not merge `main` between
  `save` and the gate of TADAS02c.
- Shards: `--shard` balances by `tools/test/shard-durations.json` and works with path filters. Predicted with three workers: packages/server 6 parts of about 450 s
  (one file alone takes 551 s on GitHub: `intake/sources/microsoft-harden.test.ts`); users of the server 2 of about 400 s; users of `@erp/config` 3 of about 350 s; tools
  about 280 s. A slow machine takes up to 1.6 times that. No command names a vitest project (order 1032).
- "Packages that use them" is taken through (a user of a user too). TADAS08 touches `@erp/config`: its gate is about four fifths of a whole run. `tools` is no package; its tests
  run for TADAS08 because `docs/HOWTO.md` names `tools/seed/platform.test.ts` for a new key.
- Contract file, section 1: its times and "last of all your `save`" are wrong for these steps; the briefs say so. Better corrected there.

## 4. Lines for `docs/DECISIONS.md` (under `## Final build, track TADA`)

- TADA, gates of TADAS04d, TADAS08 and TADAS02c: `needs tadk tadw` in place of `needs tadk tads tadw`, for these three only. They read nothing of TADS, TADM or TADC, which are not in `main`; every other waiting step keeps its `needs`. Each review confirms it and lists what to look at again when TADS is in `main`.
- TADA, gates of TADAS04d, TADAS08 and TADAS02c: by the owner's order 1263 of 31 December 2026 the first two run typecheck, lint, check and all tests of the packages they touch and of those that use them, in parts by `--shard`, in place of `verified`, which asks for a whole `pnpm verify`; the whole run comes after the third, TADAS02c, and covers all three.
- TADA: TADAS04d depends on TADAS00 in place of TADAS01, which compares names of TADS and waits for it; the comparison for these three steps was made by hand on 31 December 2026.
- TADA: the review of TADAS04d runs on Fable at high effort, because the step decides which internal facts reach a model.

## 5. Proposals for later steps (not in the briefs)

1. **TADAS10d: a fact withdrawn during a run.** `work` holds the words of `gather` for up to 14 days. A fact archived or marked `internal` meanwhile is still sent. Before each AI
   request drop the stored entries whose `factId` `readBusiness` no longer gives; the numbers stay. The words stay those stored.
2. **TADAS05 and TADAS10d: `ai.sends` `off`.** `gather` then finds nothing and would say `website_missing` and `services_missing`, so the tenant is asked to "tell us about your
   business" though it told us. Ask `factsMayLeave` first and end `needs` with `ai_off`, which makes no need of the tenant.
3. **TADAS09b**: `writeAdTexts` does not ask `ai.sends`; the caller asks `factsMayLeave` before it, as `askPlan` does.
4. **TADAS05, `phone`**: Q41.1405 says "staff only: no such field exists today". It does now: `phone` of the business profile (`packages/knowledge/src/profile/fields.ts:36`), with its origin.
   The member would clearly be better filled from it when its `from` is `person` or `answer`. It needs a new entry in `sources`, so it is a change of the spec. `languages` and `address` would only back up what the
   brief has; `names` and `legalName` stand in the entity.
5. **TADAS02c, 09c**: a sixth `refusedBy`, `places`, would let "a place nobody named" be played now against `placesFrom`.
6. **TADAS14a**: `packages/server/test/ai-eval/cli.ts:506` has a branch per task of its own form; `ads.plan` needs one.
7. The other waiting briefs still say `countDaily` (TADAS01) and "last of all your `save`"; TADAS01 has to compare `refuseAiCall` too.

## 6. What of the requirements waits for TADS, TADM or TADC

- Q41.1409, last point: `advertiserDetails(db)` (TADM). Q41.1406: the search of a place at the platform (`place_unclear`, TADS).
- Q41.1415: the run's own count and the repair as the next slice are given in as arguments; who gives them is TADAS10d. Q41.1420 and Q41.1431: `previewPlan`, the
  guard and the simulated platform (TADS): the entries for `guard` and `assemble` have never been played.
- `adsNow` (TADS): none of the three needs it.

## From the independent review of the join (31 December 2026), for later steps

- `readBusiness` gives the same empty answer for "no facts" and "facts may not leave" (`ai.sends` off, `knowledge.core` off). TADAS05 and TADAS10d must ask `factsMayLeave` first, or a run ends as `services_missing` and asks the customer to tell us about the business.
- TADAS12c (Q41.1433): a claim whose fact is gone pauses its ad. With `ai.sends` off every fact looks gone, so every running ad with a claim would be paused. The check sends nothing to a model: give it a reader of its own, public and `toModel: false` (docs/HOWTO.md, "Read the knowledge base").
- `work`, `last` and `pending` leave with the customer's export as they are: a step that puts a staff id or a staff note there adds a cut in `export-columns.ts`.
