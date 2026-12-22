# Plan review of track T10D

Plan written by the planning agent (Opus, high), commit "T10D: plan". One review round with three
read-only critics, each told to read `autobuild/PLANNING.md`, the spec, the design, the plan and
the briefs and to return at most fifteen MUST/SHOULD findings:

| Critic | Model | Note |
| --- | --- | --- |
| Completeness and architecture | Opus, high | in place of Fable (owner, 9 December 2026); one line owed in `autobuild/FABLE_OWED.md` at closing |
| Step design | Opus, high | |
| Model, effort and cost | Opus, high | confirmed that with `models` `haiku`, `sonnet`, `opus` the retry ladder never reaches Fable |

## Findings applied (round 1)

1. Protect `roles.json`, `quote.json`, `interaction.json` from T10DS02 on, and `pages.json`, `navigation.json` in T10DS01; a later role or type defect is `STATUS: BLOCKED`.
2. T10DS01's `why` names the opus-high independent review in place of Fable and its FABLE_OWED line; T10DS02's review raised to Opus high (page roles, viewer's hidden money).
3. The print page names the three CRM roles like every other CRM page; `crm-quote.test.ts` gains the `limited` case (`print_template_missing` / `NOT_FOUND`) and keeps the viewer case (no money).
4. T10DS05's brief and protect agree: `tools/**` (seed and dev included) is protected and the brief says so.
5. T10DS02 facts: header and footer are built apart (`headerHtml`, `footerHtml`); logo in the header, customer name and address in the body through `print.fields` with `via` and `columns`; assertions on `document.html` and the page number in `footerHtml`, the same split for `readFakePdfs`; `print.lines` sorts by the field id of `position`; node ids `…501801` onward (the `pages.json` convention); `records-formula-flow.test.ts` in Read; the template-test extension imports `printBlockSettings` and a case proves it fails a bad `print.*` node.
6. T10DS04 facts: `listTemplates(config, typeId, lang)` from `@erp/server/print` (one import, checked in `packages/server/package.json`); `loadAccess` with a role cache as `views-staff.test.ts` lines 56 to 66; draft and publish bump `rev`.
7. T10DS03: only `acme` and `globex` get the new types, the gallery's `x_item` seeding unchanged; the seed test may name type keys; checks run the exact test file, count acme's records of the three type ids, and grep the seed diff for CRM words.
8. `pnpm seed` moved from T10DS01 to T10DS03.
9. T10DS03 and T10DS04 depend on T10DS01 and T10DS02 only (order unchanged).
10. T10DS07 `skip_verify` with `pnpm check` as a check; T10DS06 without review, Owns narrowed to generated readings, DECISIONS and the report, any repair `STATUS: BLOCKED`, checks ordered GITHUB_E2E line and floor first, then the two `accept:run`, then validation and the K6 script; the duplicate `crm-template` gate check dropped; wrapper timeout 5400 s.
11. Gate checks that `pnpm verify` already runs removed from plan.json (kept in the briefs as the quick loop); T10DS01 keeps the KD1 test as its check because a KPI step needs one.
12. T10DS05: Playwright check and the "pnpm check beyond verify" claim dropped; `test:split` and the read-only look kept.
13. Every brief states verify's time (about 16 minutes, 967 s of 1000 s), runs narrow commands first and verify once in the background with a log under `.tmp/`; a "For the reviewer" paragraph (rerun only what a fix touched); new DB test files use one workspace per file, few `it`s, one storage setting, about 20 s, a timeout only in the new file.
14. T10DS07 claims only what is reachable now; the SPEC's "What changes" paragraph is not copied; the RUNBOOK does not present `print.templates` as giving people quote PDFs before T10AS11 and the quote page exist; the reviewer checks this.
15. T10DS07 HOWTO: "write an upgrade test of your own" with its own list of removed objects; `docs/THREAT_MODEL.md` added to Owns with one row citing `crm-template.test.ts` and the viewer and `limited` cases.
16. Deferred Q10.70, Q10.73, Q10.74, Q10.76 moved from T10DS01's covers to T10DS07 (written as deferred in the build report).
17. DECISIONS lines: K3 to K5 not run (no code change); the answer to the "last step should be accept" warning (below).

## Not applied

- Setting T10DS03's review to null: kept at Opus, medium, for safety (a sonnet builder touching the seed that every browser suite depends on).

## Warnings of `node autobuild/ab.mjs validate`, answered

- "T10DS02 / T10DS04: has no always-run check of its own": their tests run in `pnpm verify` (finding 11) and each has an Opus review (T10DS02 at high).
- "the last step should be kind accept": the spec's outline and `autobuild/CHAIN.md` ("the acceptance run of the track, then the refresh of the documents") put the documents step last; it changes documents only and reports readings T10DS06 already recorded.
