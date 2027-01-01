# TEVL2S09 · Documents: how-to, architecture, owner's list, build report, third-party rows

## Outcome

The documents describe what was built, as added sections and lines only (`autobuild/CHAIN.md` rule
4): the gate fails on any removed line. Write from the code as it is, not from the briefs.

- `docs/HOWTO.md`, new section `## Run the inbox evaluation` right after "Evaluate an AI feature
  with @erp/ai-evals": the command with its options and exit codes; the two tasks and what each set
  holds; the stand-in run (what it proves: the rules in code; for `inbox.reply` a
  passing run still lists `check failed` lines of guarantee `model`, from scripts that break a rule on
  purpose; for `inbox.leads` every failed check fails the run; what it does not prove: the quality of
  answers, nor the real opt-out state, which the ingest's tests prove: `opt_out_respected` tests the evaluation's own walk); the live run (`ANTHROPIC_API_KEY`, `AI_MODEL`); the files and where they go; saving a
  baseline from a complete, passing live run (a person, never CI) and comparing with it; that
  `--write-baseline` with `--scenarios` replaces the full baseline by one of that subset, so never use them
  together on the default file; that a run worse than the baseline does not pass and so never replaces it (remove
  the file first to accept a lower one); that a scenario passes only when all its repeats pass; that
  `--repeat` counts only when files are written and stays well below 30 (the evaluation's tenant has
  10,000 AI requests a day, after which the bot goes silent and scores badly; 30 is a reviewer's estimate); how to add a
  scenario, a business or a check, and when: before a change to the inbox's prompt, guard, tools or
  qualification rules ships.
- `docs/ARCHITECTURE.md`, new section `## Inbox evaluation set (track TEVL2)` at the end: the
  folder `packages/server/test/inbox-eval/` and its files; the bot port (it calls `decideTurn`,
  `extractLeadFacts` and `assessLead`; what of production it leaves out); how parallel conversations
  are kept apart; world → scenarios → run → report; the checks and their guarantees (`code` counts always, `model` in a live run and in the stand-in run of `inbox.leads`; some read English by pattern, the rest is the judge's); that the rubric is the library's `GENERIC_RUBRIC`, none of its own; where the run sits in `pnpm test`.
- `docs/HUMAN_TODO.md`, one item in a new subsection `## Inbox evaluation (track TEVL2)` at the end, id and
  command on one line:
  first line, unwrapped (the gate greps id and command on it):
  - [ ] TEVL2-1 (after the AI key, item 5.5; before the inbox's AI is switched on for customers) **Run the live evaluation of the inbox**: `pnpm ai:eval:inbox --live --write-baseline`, then the same with `--task inbox.leads`.
  Below it, as sub-lines: read `<date>-<task>.run.md`; commit the reports and baselines under
  `docs/ai-eval/`. Confirm: `<date>-<task>.json` of both says `"live": true` and both `.run.md` say
  `PASSED`. `INCOMPLETE` (exit 3): run again. Known weakness of the set, not proof of a bad bot:
  `electrical.ready_to_book` and `roofing.ready_to_book` of `inbox.leads` can fail `facts_captured` and
  `outcome_expected`, because they expect a name and a phone number that nothing in the inbox's prompt
  tells the bot to ask for (`autobuild/reports/TEVL2S07b.md`, point 4). If only these fail, no baseline is
  saved: give the report to Claude, who decides whether the scenarios or the prompt change. Say the same
  in `docs/HOWTO.md` (live run) and in `docs/BUILD_REPORT.md` as an open point, and write it as a
  `FINDINGS:` line in your report. Do not repair it here (the code is final). Look first
  (`grep -n 'inbox' docs/HUMAN_TODO.md`) whether TINB3 or TINB4 left a line that asks for the same: then name it in yours.
- `docs/BUILD_REPORT.md`, new section `## Final build, track TEVL2` at the end: what was built; the
  readings of TEVL2S08 in a table `| Measure | Reading | Target | Verdict |` (verify, test:e2e,
  check:selftest, KE3, KE4, KEB; verify is "missed on time, every test passed": 3,541 s and 3,133 s against 1,000 s); that K1 to K7
  were not measured again and stand as on `main`, where `kpi:k1` finds 0 leaks but passes its 240 s limit and is
  recorded as `fail` in `docs/acceptance/suites.json` (check the entry before you write it); "Not verified: a live run against a real model (no key;
  `docs/HUMAN_TODO.md` TEVL2-1)"; what was ported from the owner's repository
  (businesses, profiles, twelve customers, checks, scripts) and what is new; the reviews of the steps (all on Opus at high, none on Fable; the
  steps change no product code, so nothing of isolation, sign-in or permissions); and, apart from them, what
  the merges changed, each with its independent review: main b069e2035 (`TEVL2mergemain.review.md`),
  TINB4 before it is in main (`TEVL2mergeTINB4.review.md`), the CRM import profiles
  (`TEVL2crmrepair.review.md`), main 25691b4a5, where the rules on who sees `senderProven` were joined
  (`TEVL2mergemain2.review.md`, on Fable at high, so nothing is owed for it).
- `THIRD_PARTY.md`: a row for every file of this track that holds copied content, by its header. At
  least `fixtures/{businesses,profiles,personas}.ts`, `checks.ts`, `stand-in-scripts.ts` and the ported
  tests (Q37.119), and `fixtures/lead-settings.ts` or `lead-personas.ts` only where the file holds copied content and its header says so; compare each header with its row and add what a step forgot. No row claims a port that did not happen.
- `docs/DECISIONS.md`: append what the step reports decided and no line holds yet, and the plan's
  defaults: the spec's six steps became thirteen (S01, S02, S03a, S03b, S04a, S04b, S05, S05b, S06, S07a, S07b, S08, S09: the
  port in four steps, a repair after an independent reading, the assessment and qualification behind TINB4); `BotReply.usage` and the cache figures of `Usage` in `@erp/ai-evals`; (the command's
  extra options, `AI_MODEL` and the skipped run's exit 0 have their TEVL2S05 lines: do not repeat them); builders run on sonnet or
  opus, every review on opus at high, none on fable (haiku is in the plan's list but no step uses it);
  the full `pnpm verify` is the acceptance step's own check instead of the accept suite `verify`; the
  34 reply and 10 lead scenarios are the library's core selection of ported and new customers, and the
  emergency after hours is one reply scenario more.

## Read

- `autobuild/steps/TEVL2-common.md` (all of it); `autobuild/SPEC.md` Q37.119, "Decisions taken by default"
- `autobuild/reports/TEVL2S0*.md` (their `Deviations:`, `Skipped:`; also "Repairs after the independent reading" point 4 of `TEVL2S07b.md`, "Read and left as it is" of `TEVL2S05.review.md`, "Left as it is" of `TEVL2S05b.review.md`), `TEVL2S08.md` (readings); `docs/DECISIONS.md` lines starting `- TEVL2`
- `packages/server/test/inbox-eval/{args,cli,bot,run,scenarios,checks}.ts`; `pnpm ai:eval:inbox` once
- the TEVL sections as the model: `docs/HOWTO.md` "Evaluate an AI feature with @erp/ai-evals", `docs/ARCHITECTURE.md` "AI evaluation toolkit (track TEVL)", `docs/BUILD_REPORT.md` "Final build, track TEVL"

## Owns

- Added lines in `docs/HOWTO.md`, `docs/ARCHITECTURE.md`, `docs/HUMAN_TODO.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`, `THIRD_PARTY.md`

## Do not change

- `packages/**`, `apps/**`, `tools/**`, `templates/**`, `e2e/**` (the code is final), what other tracks wrote, `CLAUDE.md`, `docs/README.md`, frozen files.

## Interfaces

- None. This is the track's last step; closing is the orchestrator's.

## Done when

- a full `pnpm verify` exited 0 (common file section 1; the report's `Verify:` line)
- the three headings and the item `TEVL2-1` exist as named above; every command in the new texts was run as written (the live ones: only their skipped line); every `--stand-in-report` command in them has `--out .tmp/<folder>`, and `git status --porcelain -- docs/ai-eval` prints nothing
- against the last merge into this branch no document of "Owns" has a removed line
- every file of the track whose header names the source has its `THIRD_PARTY.md` row (at least six); `pnpm check:licences` passes
- `node tools/checks/owner-docs.mjs` exits 0

## Out of scope

- Code; `autobuild/UI_DEFERRED.md` (no screen was left out); merging `main`.

## Rules

Common file sections 2 and 3: slow commands side by side, `pg_ctlcluster 16 main start` before
database commands, every server stopped, no `e2e/` change, no screen, nothing from n8n, no model
identifier in the texts beyond the variable `AI_MODEL`.
