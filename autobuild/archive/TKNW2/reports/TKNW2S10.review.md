# TKNW2S10 · Review

No wrong reading and no false "Done when" item found. Seven gaps in the documents were filled, each found by comparing the text with
the code. No code, test or frozen file changed. In the four shared documents I only added lines, because the step's check allows
no deleted line there; where a sentence of the builder was inexact, the line after it says it exactly.

## Problems found and changed

1. **Medium, `docs/HOWTO.md`: a playbook could be published where no workspace reads it.** The how-to called the segment "a slug such as
   `roofing`". `tradeSegment` maps other names of a built-in trade ("plumbers", "electrician") to `plumbing` and `electrical`, while
   `staff.playbooks.generate` accepts the other names as segments. The step now names the five segments to use. It also says which trades
   make no segment: "Heating & cooling" gives null (run against the code). `docs/ARCHITECTURE.md` has the same fact.
2. **Medium, `docs/HOWTO.md`: a workspace's own sections have no effect until a playbook is published for its segment.** The how-to did not
   say so (`docs/ARCHITECTURE.md` did).
3. **Low, `docs/HOWTO.md`: "nothing else is granted" is true for the playbooks only.** Switching `knowledge.playbooks` on for a workspace
   or a plan needs `plans.write`; added. Also added: a workspace's own override outlives a change of its plan.
4. **Low, `docs/ARCHITECTURE.md`: "it is off" read as if rows wait.** Without `ANTHROPIC_API_KEY` and `AI_MODEL` the runner still claims
   a waiting row and ends it `failed` with `playbook_search_unavailable`. Added, with which failures are tried again. The `Deploy:` line of
   the step's report has the same short wording; read it with this.
5. **Low, `docs/BUILD_REPORT.md`: the paragraph on reviews said more than the reviews do.** F-3710 was found by the attack step itself, not
   by a review. The Fable review ran within TKNW2S08, before S09 and S10. The reviewers of S01, S06, S07 and S08 write that they had
   opened the builder's report before the diff, against their brief. All three facts are added. Whether S06's review is enough as the independent
   permissions review was left to the orchestrator by its reviewer.
6. **Low, `docs/HOWTO.md`: "one line per pass" of the worker's log** holds only for a pass that worked on a generation; added.
7. **Low, `autobuild/UI_DEFERRED.md`, tenant row:** choosing the trade needs the feature `inbox.ai.reply` (a note of TKNW2S07); added.

## Checked, nothing to change

- `docs/ARCHITECTURE.md` against `look-up.ts`, `knowledge/playbooks.ts`, `procedures/knowledge.ts`, `generate.ts`, `runner.ts`, `store.ts`,
  `procedures/playbooks.ts`, both contracts, the task table, `web-search.ts` and migrations 3710 and 3711: names, limits, times, grants and outputs agree.
- `docs/BUILD_REPORT.md` against `docs/KPI_LOG.md`, `autobuild/kpi.json`, `docs/acceptance/suites.json` and `TKNW2S09.review.md`: every
  reading agrees, the K3 miss and the K4 losses are stated plainly. The six open notes agree with `autobuild/FINDINGS.md`.
- The two added rows of "## Suites" (`kpi:k1` fail, `kpi:ai` pass) say what `suites.json` holds; no older row was changed.
- `THIRD_PARTY.md`: every playbook file whose header names the source has a row; the row of the checks tells F-3710 to F-3712 as the code
  does. The order-14 line and the reuse lines the brief names are in `docs/DECISIONS.md`.
- `Deploy:` against `git diff origin/main...HEAD`: two migrations, comments only in `.env.example`, one feature key, no start-up check.
- `.tmp/TKNW2S10-verify.log` ends `exit 0 in 1724 s`, 57,813 tests passed, as reported.

## Commands run after the changes

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `report.mjs --extras`, `owner-docs.mjs`, `findings.mjs --report`, `pnpm check:licences`: exit 0 each. The numstat, `UI_DEFERRED` and
  `THIRD_PARTY` checks of the plan pass.
- Not run: the full `pnpm verify` (the brief's gate note asks a reviewer for the three `--only` commands; only documents changed).

## For the closing of the track

`docs/acceptance/suites.json` still holds `kpi:k1` and `verify` as `fail` (both ended by their time limits), so `accept:run --check` would
stop on them, as the step's report says.

Frozen contract files changed by the step or by this review: none.
