# TS7CS12 · Repairs of the independent security review

**Needs TS6A, TS6B and TS7A merged here** (`node autobuild/steps/ts7c-checks.mjs ready all`; when it fails, write `STATUS: BLOCKED` with that one reason and change nothing).

## Outcome

Before this step an agent that built nothing read the whole credential path and the swap of this track and wrote `autobuild/reports/TS7C-security-review.md`. This step repairs what it found, each repair with a test that fails without it, so that nothing critical or high is open at the merge
(docs/REQUIREMENTS.md section 12). A finding you think is wrong is answered with the code lines that show it; the reviewer decides.

## Read

- autobuild/steps/TS7C-common.md; autobuild/reports/TS7C-security-review.md (whole). If it is missing, write `STATUS: BLOCKED` with that one reason: only the orchestrator can have it made
- for each finding, the files and lines it names and their tests; docs/contracts/tenancy.md §1.1 to §1.8 where a finding touches a privilege

- the four points under "For the security review" in autobuild/reports/TS7CS09b.review.md (a role without a proven login, `--region` with a silent platform side, `--names` in a disaster, the old state file without `--registry`) and finding TS7C-M4 in autobuild/FINDINGS.md: only after you have read the security review

## Owns

- the files the findings name under tools/standby/**, tools/rehearse/**, tools/db/**, tools/neon-mock/**, packages/db/src/** and their tests; a SQL repair is a new additive platform migration numbered 3106 to 3109 (3105 is applied and never edited); docs/DECISIONS.md (new lines at the end)

## Do not change

- autobuild/reports/TS7C-security-review.md; packages/*/test/contract/**, docs/contracts/**; an assertion is never loosened; no feature is added

## Rules

- Each line `F<n> | <severity> | …` of the review gets one line in your report: `F<n>: repaired | <file> | <test file and case>`, `F<n>: wrong | <file:line that shows it>` or, for medium and low only, `F<n>: left | <why it would grow this step, and where it goes>`.
- The five points of the last line under "Read" are not in the security review's hands: it was not told of them. Each gets the same kind of line, `P1:` to `P5:`; one that the review also found points to its `F<n>`.
- Critical and high are repaired here. One that cannot be: `STATUS: BLOCKED`, naming it.
- With no finding, or none that needs a change outside documents, change no code and write `Verify: not needed, no code changed` in place of the full run.
- What needs the owner goes under `For HUMAN_TODO:`, what the threat model must say under `For THREAT_MODEL:` (TS7CS14 writes both). A finding in code of TS6A, TS6B or TS7A outside this track's paths is `left`, with a line for the trunk under `For the chain session:`, unless it is critical or high here.

## Done when

- `node autobuild/steps/ts7c-checks.mjs findings TS7CS12` prints ok
- the report has the line `Verify: exit 0 in <n> s` from one full `pnpm verify` (or `Verify: not needed, no code changed`, which the gate accepts only when that is so)
- `node autobuild/steps/ts7c-checks.mjs tests tools/standby packages/db/test/hosts packages/db/test/migrate packages/db/test/registry packages/db/test/hosting packages/db/test/platform/database-standbys.test.ts tools/db tools/neon-mock tools/rehearse/test/standby.test.ts tools/rehearse/test/standby-registry.test.ts` prints ok (whole folders: the full verify leaves out every `*.slow.test.ts` file, and a repair can break any of them)

The gate also runs `pnpm kpi:k1 --gate`, `ts7c-checks.mjs frozen` and `pnpm rehearse:standby --registry --gate`; you need not.

## Out of scope

Findings of your own beyond the report (a serious one: repair it and add it as `N1: …`), documents (TS7CS14).

## For the reviewer

Read the security review first, then this diff. Is each critical and high finding really closed, by a test that fails without the repair? Is every `wrong` really wrong?
