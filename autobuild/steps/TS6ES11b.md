# TS6ES11b · Repairs of the independent security review, and what no step has tried

Group 2: tracks TS6A, TS6B, TS6D and T11F are in this branch.

**Words.** A *restored copy* is one tenant's data as it was at a moment, in a database of its own beside the live one
(this track). A *restore* is track TRST1's: the live tenant itself goes back in place (`tenantRestore.*`, `pnpm
tenant:restore`, `platform.tenant_restore_runs`). Never use one word for the other, in names, texts or comments.

## Outcome

1. **Every finding of `autobuild/reports/TS6E-security-review.md` is answered.** The orchestrator had it written before this step by
   an agent that saw none of the work (docs/REQUIREMENTS.md section 12). If it is missing, report `STATUS: BLOCKED`. For each
   finding check it against the code; repair it in the code with a test that failed before, or show with a test or a line
   why it is wrong. The report has one line per finding: `F<n>: repaired <file>, <test>`, `F<n>: wrong, <evidence>`, or `F<n>:
   left, <reason>` (never for critical or high). A finding outside this track goes under `Findings:` for the chain session.
2. **Four things no earlier step tried**, each proven by a case or repaired:
   - a release between request and run, with a copy alive: `pnpm db:migrate --all`, `pnpm db:versions --gate`, an online step
   - a type with 100,000 differences: memory of the walk, size of the row, seconds, `truncated`
   - a worker pointed at a copy by a wrong URL: the copy holds the tenant's open outbox rows; no job runs, no mail leaves
   - an in-place restore (track TRST1) to a moment before a move of the tenant is refused `moved_since`, and one while a copy is
     being made leaves the copy right

The kills, moves, deletions, two requests and workflows are proven in TS6ES07 to TS6ES09: do not repeat them.

## Read

- autobuild/reports/TS6E-security-review.md, and the files its findings name
- tools/db/test/restored-copy/kit.ts; packages/server/test/isolation/restored-copies.slow.test.ts

## Owns

- repairs in this track's code with their cases; docs/THREAT_MODEL.md, docs/DECISIONS.md (added lines)
- tools/db/test/restored-copy/hard.slow.test.ts (new)

## Do not change

- autobuild/reports/TS6E-security-review.md; existing isolation cases; applied migrations (a repair is a new file
  `304<n>_…`); frozen files without a record line

## Done when

- `node autobuild/steps/ts6e-checks.mjs findings TS6ES11b` prints ok: every finding has its line, none critical or high is left
- `node autobuild/steps/ts6e-checks.mjs tests tools/db/test/restored-copy/hard.slow.test.ts:5` prints ok, and `ERP_SLOW_TESTS=1 pnpm
  test packages/records/test/copy-back packages/db/test/restored-copy packages/server-admin/test/restored-copies
  packages/server-admin/test/restore/past.slow.test.ts packages/server/test/isolation/restored-copies.slow.test.ts
  tools/db/test/restored-copy` passes with nothing skipped
- `pnpm kpi:k1 --gate` exits 0; `node autobuild/steps/ts6e-checks.mjs frozen` and `leftovers` print ok
- the report has a line per point of 2: tried, found, test
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- New features, taste, the documents of TS6ES13.

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database or service:
  `unset NEON_API_KEY` in every command you run.
- After your last change, one full `pnpm verify` to its end, in the background with a timeout of 3,600 s, and wait
  for it (12 to 23 minutes). It contains typecheck, lint, check and all ordinary tests: after it passed, run none of
  them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and below it
  `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If tests fail
  that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red twice is
  `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was checked. One
  who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit 0` alone on its
  line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- Ids and counts only in rows, reports, logs, errors and answers: never a value of a record, a URL, a password or a key.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
- No new screen and no new browser test (owner, 9 December 2026).
- A new test file that creates or migrates a database, or copies one, is named `*.slow.test.ts`, so `pnpm verify` stays
  under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>` (without the variable vitest leaves it out without a
  word). The gate runs every named file and fails when one did not run. A case there may take up to 60 s; share one copy
  or database per file where no case changes it. The report has one line `Slow files: <file> <seconds> s` per slow file.
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track TS6E`. Shared
  documents get added lines only.
- Names of other tracks were compared with the merged code before this group began. Where one still differs, the code
  wins; say so under `Deviations:`.

## For the reviewer

Read each repair and each finding called wrong or left against the code: is the finding really gone, and did the repair open
something else? List every frozen file a repair changed by its full path.
