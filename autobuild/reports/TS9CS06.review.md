# Review of TS9CS06: Staff see the reporting copy (`reporting.status`)

No fault found in the behaviour of the code or in the tests. One gap in the set-up notes, closed.

## Found and changed

1. **The lag limit of the staff process was not mentioned (low, documentation).** `reportingState` judges the lag by the
   `REPORTING_MAX_LAG_SECONDS` of the process it runs in. With a lower limit in the client API than in the admin project (say 60
   against the default 300), staff would read `usable: true` for a copy the client API does not use, and with a higher one
   the reverse. The comment of `procedures/reporting.ts` said "never a wrong usable", and the new admin line of `.env.example` named
   the two URLs only. Both now say that the value must be the client's. Comments only, so no test. Found by reading.

## Found and not changed

- **For the chain session, TS9CS12:** its brief lists the two URLs for RUNBOOK and HUMAN_TODO, but not `REPORTING_MAX_LAG_SECONDS`.
  Where the client API sets it, the admin project needs the same value.

## Checked

- The answer against the brief: `jobs.read` with `admin.core`, no input, the six members, `main` first then by id through
  `platformDatabaseIds`, `configured` from the reason, `asOf` null without a lag, all databases asked at once.
- Without the `erp_client` URL the staff process ends in `error`, and a URL of the admin role is refused by the role check. No URL, host
  or error text can reach the answer: the handler copies named members only.
- `.env.example` is outside "Owns"; the line is justified and the builder reported it. No path on the frozen list was changed.
- The tests can fail (each trial restored afterwards): without the line in `READ_ONLY_PROCEDURES`, `status-roles:` fails; without
  the ordering and the null `asOf`, `status-none:` and both `status-error:` tests fail.
- The database row the test registers is deleted at the end and takes no tenant while `main` accepts new ones.
- No duplicate implementation, no copied file, no stub.

## Run after the change

- The six test paths of "Done when": 16 files, 873 tests passed, `staff.test.ts` for `reporting.status` among them (seen by name in a
  verbose run before the change).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. No full `pnpm verify`, as TS9C-common.md section 1
  ("Reviewers") says.

Frozen contract files changed: none, by the step or by this review.
