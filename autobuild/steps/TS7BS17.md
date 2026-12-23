# TS7BS17 · Repairs of the independent security review

**Needs `main` merged into this branch, TS7BS16c done and the security review written.** First run
`ls autobuild/reports/TS7B-merge-main-1.md autobuild/reports/TS7BS16c.md autobuild/reports/TS7B-security-review.md autobuild/specs/TS7B-JOIN.md packages/db/src/region-scope.ts`: if one is missing,
write `STATUS: BLOCKED` with that reason and change nothing (only the orchestrator can have the review made). Track TS6B is not in this branch and is not waited for: it lands later and joins by autobuild/specs/TS7B-JOIN.md.

## Outcome

Before this step an agent that built nothing read this track's isolation path and wrote autobuild/reports/TS7B-security-review.md (docs/REQUIREMENTS.md section 12). This step repairs what it found, each repair with a test that fails without it, so that nothing critical or high is open at the merge.
You did not write the code and do not judge the review in your own favour: a finding you think is wrong is answered with the lines that show it, and the reviewer decides.

## Read

- autobuild/reports/TS7B-security-review.md (whole); autobuild/specs/TS7B-JOIN.md section 9 (what is not this track's any more)
- for each finding the files and lines it names and their tests

## Owns

- the files the findings name among those this track made or changed, and their tests; a SQL repair is a new additive platform migration 3113 to 3119; what the merge of `main` joined to them (autobuild/reports/TS7B-merge-main-1.md), when the finding is about that joint; docs/DECISIONS.md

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
- A finding whose repair needs TS6B's code is `left | TS7B-JOIN.md: <the text its section 4 or 5 must get>`: the orchestrator adds that text to the file. Critical and high are never left this way while North America could be open: say why the closed region covers it, or repair it.
- What the owner must do goes under `For HUMAN_TODO:`, what the threat model must say under `For THREAT_MODEL:` (TS7BS19 writes both).

## Done when

- `pnpm verify` exits 0: one full run to its end by the builder (15 to 30 minutes: start it in the background with its output in
  `.tmp/ts7b-verify.log` and nothing else beside it, wait for it), and the report has a line `Verify: exit 0 in <seconds> s`. A failing
  test your change cannot touch: run it alone, note it under `Flaky:`, run the full verify again (or the line above when no code changed)
- every finding of the review has its line; `grep -c '^F[0-9]*:' autobuild/reports/TS7BS17.md` equals the number of findings in the review
- `pnpm test packages/server/test/isolation/regions.test.ts`, `pnpm test packages/db/test/regions packages/server/test/regions packages/server-admin/test/tenants` and the tests of each repaired file pass
- `pnpm kpi:k1 --gate` (0 leaks; more than 240 s is no failure) and `pnpm kpi:k2 --gate` exit 0; `node tools/checks/frozen.mjs --reviewed` exits 0

## Out of scope

Findings of your own (a serious one: repair it and add it as `N1: …`), faults in the code of other tracks that `main` brought (`left`, for the trunk; a critical or high one that this track's code makes reachable is repaired here), documents. Rule 14: no search.

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- Read the security review first, then this diff. Is each critical and high finding closed by a test that fails without the repair? Is every `wrong` really wrong?
