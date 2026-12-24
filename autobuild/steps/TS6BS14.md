# TS6BS14 · Repairs of the independent security review

## Outcome

Before this step a Fable agent that built nothing read the whole security path of this track (roles, credentials, hosts, staff permissions) and wrote `autobuild/reports/TS6B-security-review.md`. This step repairs what that report found, each repair with a test that fails without it, so that nothing critical or high is open at the merge
(docs/REQUIREMENTS.md section 12). You did not write the code and you do not judge the report in your own favour: a finding you think is wrong is answered with the code lines that show it, and the reviewer decides.

## Read

- autobuild/reports/TS6B-security-review.md (whole). If it is missing, write `STATUS: BLOCKED` with that one reason: only the orchestrator can have it made
- for each finding, the files and lines it names and their tests; docs/contracts/tenancy.md sections 1.1 to 1.8 where a finding touches a privilege

## Owns

- the files the findings name under packages/db/src/**, packages/server-admin/src/**, packages/api-contract-admin/src/**, tools/db/**, tools/neon-mock/**, tools/checks/ci-workflow.mjs, .github/workflows/ci.yml (job `migrate`) and .github/workflows/generated-migrations.yml, their byte-for-byte copies in tools/checks/ci-workflow/ (a workflow, its copy and the literal in its test change together), and their tests; a SQL repair is a new additive platform migration numbered 3011 to 3019; docs/DECISIONS.md (new lines at the end)

## Do not change

- autobuild/reports/TS6B-security-review.md; packages/*/test/contract/**, docs/contracts/**; an assertion is never loosened; no feature is added

## Rules

- Each line `F<n> | <severity> | …` of the review gets one line in your report: `F<n>: repaired | <file> | <test file and case>`, `F<n>: wrong | <file:line that shows it>` or, for medium and low only, `F<n>: left | <why it would grow this step, and where it goes>`.
- Critical and high are repaired here. One that cannot be: `STATUS: BLOCKED`, naming it.
- With no finding, or none that needs a change outside documents, change no code and write `Verify: not needed, no code changed` in place of the full run.
- What needs the owner goes under `For HUMAN_TODO:` (TS6BS16 writes it), what the threat model must say under `For THREAT_MODEL:`.

- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table"), so `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.

## Done when

- `node autobuild/steps/ts6b-checks.mjs findings TS6BS14` prints ok
- `pnpm verify` exits 0: one full run to its end (about 27 minutes here: start it in the background with
  its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`
  (or the line `Verify: not needed, no code changed`, which the gate accepts only when that is so). A reviewer who changed
  anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- every slow and ordinary test file of the repaired code passes; the gate runs those of roles, creation, removal, the exports, the comparison, the credential search, the generated tables, the command, the staff procedures and the staff's access to tenants
- `pnpm kpi:k1 --gate` exits 0; `node autobuild/steps/ts6b-checks.mjs frozen` prints ok

## Out of scope

Findings of your own beyond the report (a serious one: repair it and add it as `N1: …`), the code of other tracks (TS6A, TS7A, T12G in main; T11F in this branch before it is in main): a finding there is `left` with its track's name, for the trunk; a critical or high one in T11F's code or in what the merges of this branch changed is repaired here all the same, because this track's merge would carry it, documents (TS6BS16).

## For the reviewer

Read the security review first, then this diff. Is each critical and high finding really closed, by a test that fails without the repair? Is every `wrong` really wrong?
