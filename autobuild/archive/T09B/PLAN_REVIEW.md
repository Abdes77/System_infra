# Plan review of track T09B

## Critics (round 1)

Three read-only critics read `autobuild/PLANNING.md`, the spec, the design, the plan and the
briefs, as autobuild/CHAIN.md step 4 asks:

- completeness and architecture: **opus at high, not fable** (autobuild/CHAIN.md, "Fable reviews
  wait for the owner", 9 December 2026: no agent runs on Fable; owed as a line of
  `autobuild/FABLE_OWED.md`);
- step design: opus at high;
- model, effort and cost: opus at high.

The coordinator merged their findings into one list (A to T, one rejected). The MUST/SHOULD mark
below is the planner's reading of each finding's weight (MUST: a step would fail, build the wrong
thing or leave a permission gap; SHOULD: cost, clarity or a stronger proof).

## Findings

| # | Mark | Finding | Outcome |
| --- | --- | --- | --- |
| A | MUST | `verify_timeout_s` 1000 (the limit itself); drop `fable` from `models` | Applied: `verify_timeout_s` 1000; `models` haiku, sonnet, opus (validate accepts it), so the retry ladder tops out at opus; `max_attempts` stays 4 |
| B | SHOULD | Builders and reviewers run `pnpm verify` (11 to 22 min) in the background | Applied to every brief whose Done when has it (S01 to S04, S06) |
| C | SHOULD | Drop from `checks` what `pnpm verify` already runs | Applied: package tests, `test:contract`, `check:contract` and the plain package test lines removed from the checks of S01 to S04 and kept in Done when as the quick loop; case counts, the resolve-cases diff, file and line checks, i18n regeneration, browser specs, K1 and `frozen.mjs --reviewed` kept |
| D | SHOULD | S03 without its own review; S04 reviews S03's diff and runs its browser specs | Applied: S03 `review: null`; S04's brief reviews S03's diff as its reviewer would, reads `T09BS03.md` instead of a review report; S04 checks run `e2e/blocks-list.spec.ts e2e/builder-preview.spec.ts` (1500 s) |
| E | SHOULD | S06 without a review; threat-model proof cell only paths; `findings.mjs --schema` | Applied with one change: S06 `review: null`; a check proves each backticked proof path is an existing file (or a finding id) and nothing else is in the cell. `node tools/checks/findings.mjs --schema` already fails at the start commit on two rows of other tracks (TPERF "Scoped reads through the record index" names a folder; part 10 "Print templates and made files" has a stray backtick), and S06 may only add lines (CHAIN.md rule 4, rule 7), so the check fails only when the schema check names the T09B row; the two rows go to the chain session (DECISIONS line) |
| F | MUST | Sort 1 to 3 entries on different fields (`SORT_KEYS_MAX`) | Applied in S01 (schema, tests for four sorts and a repeated field) |
| G | MUST | View checks from the `FIELD_TYPES` flags, with `not_groupable` and `not_sortable` | Applied in S01 (rules as `checkGroupBy` and the list sort check; §4.2 sentence; DECISIONS line; a test per message) |
| H | MUST | `views.core` last in `FEATURES`, the api-contract key test, out of the test plans | Applied in S02 (all three files in Owns; "without the key" is the default test plan; a check greps the three files) |
| I | MUST | S04 findings tags and a check on both reports | Applied (literal tags; check after TPERF's, on `T09BS04.md` and `T09BS04.review.md`; tested against sample reports) |
| J | MUST | System field names are camelCase (`createdAt`) | Applied in S01's fixture and S02's matrix |
| K | MUST | KC7 test states the hidden fields itself; mixed-role case; every generated view sound; `it.each` per case | Applied in S02 (role `x_auditor` hides `subject`, `agent` hides `priority`; the set agent + x_auditor is "hidden in one, visible in another") |
| L | MUST | S04 paths: draftGet, preview as roles, staff draftApply; fixed labels; check | Applied (seven labels, each must name an existing test file; S04 may fix `procedures/config.ts`, `runtime/src/device/**`, `server-admin/src/**`, `api-contract/src/schemas/config.ts`) |
| M | MUST | Merge rule with T09F (same files, next free clauses) | Applied in S01, S02 and a DECISIONS line |
| N | SHOULD | Server test of `config.resolved` with the feature on and off | Applied in S02 |
| O | SHOULD | A joined filter over `EXPR_MAX_NODES` | Applied in S03: `expandView` refuses it (`too_complex`), the block gets `{ code: 'VALIDATION', reason: 'too_complex' }`, no call, no retry; DECISIONS line |
| P | SHOULD | `workflow-kind.test.ts` expects `view` last | Applied in S01 (noted as an order change, not a weakening) |
| Q | MUST | One exported helper for a view's field references | Applied: `viewFieldRefs` in S01, used by `refsOf`, the view rules and S02's keep rule; a second listing is a MUST finding |
| R | MUST | The page scope read in the block's render; an `AppRuntime` component test | Applied in S03 |
| S | MUST | S05 K3 check starts the database; `k3-ready` exit 2 is a failure | Applied (check and brief) |
| T | SHOULD | Preview wording: `pages` preview published views, `full` preview the whole draft | Applied in the decisions file and S01 |
| — | SHOULD | S05 on haiku | **Rejected**: kept on sonnet at medium. Acceptance reads many results and writes the readings every later merge trusts; a wrong record costs more than the tier difference |

Every plan choice above is a `- T09B plan:` line of `autobuild/steps/T09BS01-decisions.txt`,
which T09BS01 copies into `docs/DECISIONS.md`.

## Warnings of `node autobuild/ab.mjs validate`

- "the last step should be kind accept": intended. The owner's order for every track is the
  acceptance run, then the document refresh (CHAIN.md step 3). T09BS06 depends only on T09BS04 so
  it still runs if acceptance is blocked, and it is listed after acceptance.

## Fable owed

No agent of this track runs on Fable. The reviews the spec put on Fable run on opus at high by
agents that did not see the work, and each is owed as a line of `autobuild/FABLE_OWED.md`:
T09BS02 (the keep rule, what a user is given, and the feature rule of `draftApply`), T09BS04 (the
keep rule and the expansion end to end), and the completeness critic of this plan review.
