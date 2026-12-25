# TWS5S16 · Documents

## Outcome

The documents describe what TWS5 built, as added sections and lines; what other tracks wrote is not rewritten.

- `docs/ARCHITECTURE.md`: `## One way to read the knowledge base (track TWS5)` after `## Knowledge base (track TKNW)` (and after TKNW2's section when it is there): `readKnowledge` and its contract; the list of readers and why an object counts and not a
  shape; the two tables (who, and `off`/`public`/`all`); three queries: the state (always first; it also brings the pages when asked), the facts, the pictures; `revision` and `withheld` and what they do not tell; the setting and that a broken row means `off`; the gate before the extraction; the profile and its order of
  origins; the repair after a restore and its hook; migrations 4540 to 4543 (4544 is not used, there is no new index); the check; which old name reads as whom; that `readKnowledge` replaced what TKNW2's section still says (the inbox reads `coreFacts(tenantId)`, the tool stands on `retrieveKnowledge`, a module without a model loop calls those two), and the option `reader` of
  `lookUpFactsTool`: that section itself stays as it is, since no line is deleted.
- `docs/HOWTO.md`: "Read the knowledge base" and "Use the knowledge base from a module" were compared with the code in TWS5S13; correct only what TWS5S14 changed.
- `docs/RUNBOOK.md`: beside the codes of the crawl and the extraction, `ai_off`: what it means, that it is no fault, how facts come back (the setting, then read the website again). Under the release steps, two lines: **the workers are deployed before the web apps** (an old worker knows neither
  audience nor `ai.sends`: it would send what an administrator has just held back); **before a rollback behind TWS5**, switch off `knowledge.core` and `knowledge.crawl` for the tenants that have an internal fact or a setting other than
  `public` (the old extraction runs under `knowledge.crawl` alone), or archive the internal facts: the old code treats every fact as public.
- `docs/BUILD_REPORT.md`: `## Final build, track TWS5`: what was built, the readings of TWS5S15b (a missed target, and an acceptance suite stopped on its time limit, in the first paragraph, plainly), what is not verified, who reviewed what on which model, deviations from the spec.
- `autobuild/UI_DEFERRED.md`: `### Track TWS5 (one way to read the knowledge base), added by TWS5S16`, in the shape of TKNW's rows: the audience of a fact; the business profile, field by field, with where a value came from; what goes to the AI, in plain
  words, with what `off` stops. Procedures: `knowledge.items.create|update`, `knowledge.profile.get|update`, `settings.module.get|set` (module `knowledge`).
- `docs/DECISIONS.md`: compare with the briefs and reports; the lines that must be there: facts are `public` unless marked; members see internal facts; contact details are not masked; both old functions read as `reply`; a reader counts by identity; `withheld` does not
  depend on the question; an internal change does not change a public revision; a broken setting is `off`; no preset for `ai.sends`; one condition in `extract.ts` beside TSI1; a restore keeps the stricter side; playbook sections are not covered by `ai.sends`; no new index, or
  which one.
- The report holds `Deploy:` (every migration, every new variable and start-up check; expected: tenant migrations 4540, 4541, 4542, 4543, no variable, no start-up check; and the order: workers before web apps) and `For the chain session:` with one line each for TSI1 (the handler of the job, public known facts, the quote rule), TADA
  and TLFP (recipe, reader, whether swapped), TWS4 (a second reader without a model for word-for-word texts at `off`), TWS11 (`saveProfile`, `mayLeave`; `taken_at` is written by it; the files behind `knowledge_images` after a restore), TWS16 (it registers a
  reader of its own for files marked internal, `members` with `toModel: true`: `extractReader` speaks to the public and is not for them), and TAS1 and TAS8 (the assistant's action for company facts must run `readKnowledge` with `assistantReader`, not the procedure
  `knowledge.search`: that one answers a person's screen and gives internal facts at every setting; the design of part 46 names the procedure).

## Read

- `autobuild/steps/TWS5-common.md`; `autobuild/SPEC.md`; `autobuild/reports/TWS5S*.md` (`Deviations:`, `Skipped:`, `For the chain session:`), `autobuild/reports/TWS5S15b.md`
- the headings of the documents (`grep -n '^## '`) and TKNW's sections in them as the model; `autobuild/UI_DEFERRED.md` lines 314 to 325; `docs/RUNBOOK.md` near line 1860
- `packages/server/src/knowledge/{readers,may-leave,index}.ts`

## Owns

- added lines in the documents above

## Do not change

- Code, tests, tools, `docs/design/**`, `docs/plan/**`, `docs/REQUIREMENTS.md`, `docs/OPEN_QUESTIONS.md`.

## Done when

- `Verify: exit 0` (common file) is in the report
- `grep -q '^## One way to read the knowledge base (track TWS5)' docs/ARCHITECTURE.md && grep -q '^## Final build, track TWS5' docs/BUILD_REPORT.md && grep -q 'ai_off' docs/RUNBOOK.md && test $(grep -c '| TWS5 | TWS5S16 |' autobuild/UI_DEFERRED.md) -ge 3`
- `node tools/checks/owner-docs.mjs` and `node tools/checks/findings.mjs --report` exit 0 (`report.mjs` fails on `main` itself for the missing row of suite `kpi:ai`: not this track's; see that you add no other line to it)
- `git diff --numstat HEAD -- docs/ARCHITECTURE.md docs/BUILD_REPORT.md docs/DECISIONS.md` shows 0 deleted lines
- the report has the lines `Deploy:` and `For the chain session:`

## For the reviewer

Review the acceptance step too, which had no reviewer. Run none of its long commands again. Compare the readings in `docs/acceptance/suites.json`, `autobuild/kpi.json` and `docs/KPI_LOG.md` with the targets, with
`git show origin/main:autobuild/kpi.json` and with the claims of `autobuild/reports/TWS5S15b.md` and of the documents: a miss called met is a finding. Each test named for a requirement exists. TWS5S15b changed nothing but readings and rows.

## Out of scope

- Code; the pull request and the archive (the closing of the track session).
