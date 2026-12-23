# TS7BS17 · Repairs of the independent security review

**Needs TS6A, TS7A and TS6B merged into this branch, and TS7BS16b done.** First run
`ls packages/db/src/registry-write.ts packages/db/src/migrate-targets.ts packages/db/src/create.ts packages/db/src/hosts/regions.ts tools/db/create.mjs`: if one is missing,
write `STATUS: BLOCKED` with that reason and change nothing. TS6B's names were read on its branch and in its plan on 23 December 2026, compared again in autobuild/reports/TS7B-name-check-2.md; where the merged code differs, the code wins and the difference goes under "Deviations".

## Outcome

Before this step an agent that built nothing read this track's isolation path and wrote autobuild/reports/TS7B-security-review.md (docs/REQUIREMENTS.md section 12). This step repairs what it found, each repair with a test that fails without it, so that nothing critical or high is open at the merge.
You did not write the code and do not judge the review in your own favour: a finding you think is wrong is answered with the lines that show it, and the reviewer decides.

## Read

- autobuild/reports/TS7B-security-review.md (whole). If it is missing: `STATUS: BLOCKED` with that reason; only the orchestrator can have it made
- for each finding the files and lines it names and their tests

## Owns

- the files the findings name among those this track made or changed, and their tests; a SQL repair is a new additive platform migration 3113 to 3119; docs/DECISIONS.md

## Do not change

- autobuild/reports/TS7B-security-review.md; docs/contracts/** and packages/*/test/contract/** (a repair that needs a clause is `left`, with the clause it needs, and the orchestrator plans a step for it); existing migrations; no assertion is loosened, no feature is added

## Rules

- New lines at the end of docs/DECISIONS.md start `- TS7BS17: ` (choices the brief left open, and what it names); never open that file whole
  (2 MB: `tail -n 20`). Shared documents get added lines only.
- No screen, no feature key, no browser test, no hosted change, no paid resource. A missing or empty variable never stops an app
  from starting. No log line, error or answer holds a URL with a password, a key or a sealed value.
- The report ends with three lines, each filled or `none`: `For docs:` (what ARCHITECTURE, HOWTO or RUNBOOK must say, with exact names), `For HUMAN_TODO:`, `For THREAT_MODEL:`. TS7BS19 collects them.
- Send long output to `.tmp/` and show its last 15 lines. A test runs beside the whole suite: own tenants, own ids, no wall-clock sleep.
- Each line `F<n> | <severity> | …` of the review gets one line in your report: `F<n>: repaired | <file> | <test file and case>`, `F<n>: wrong | <file:line that shows it>` or, for medium and low only, `F<n>: left | <why, and where it goes>`. Critical and high are repaired here; one that cannot be: `STATUS: BLOCKED`, naming it.
- With no finding that needs a code change, change no code and write `Verify: exit 0 not needed, no code changed` in place of the full run.
- What the owner must do goes under `For HUMAN_TODO:`, what the threat model must say under `For THREAT_MODEL:` (TS7BS19 writes both).

## Done when

- `pnpm verify` exits 0: one full run to its end by the builder (15 to 30 minutes: start it in the background with its output in
  `.tmp/ts7b-verify.log` and nothing else beside it, wait for it), and the report has a line `Verify: exit 0 in <seconds> s`. A failing
  test your change cannot touch: run it alone, note it under `Flaky:`, run the full verify again (or the line above when no code changed)
- every finding of the review has its line; `grep -c '^F[0-9]*:' autobuild/reports/TS7BS17.md` equals the number of findings in the review
- `pnpm test packages/server/test/isolation/regions.test.ts`, `pnpm test packages/db/test/regions packages/server/test/regions` and the tests of each repaired file pass
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0; `node tools/checks/frozen.mjs --reviewed` exits 0

## Out of scope

Findings of your own (a serious one: repair it and add it as `N1: …`), faults in the code of TS6A, TS7A or TS6B (`left`, for the trunk), documents. Rule 14: no search.

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- Read the security review first, then this diff. Is each critical and high finding closed by a test that fails without the repair? Is every `wrong` really wrong?
