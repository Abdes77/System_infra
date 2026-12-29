# TADQS14 · Documents

- Needs TADQS13. Covers all requirements.

## Outcome

Somebody who has never seen this track can switch it on and off, find a fault, and close an operation of another connector to workflows. Every sentence is true of the code as it is.

## Read

- `autobuild/SPEC.md`; `autobuild/steps/TADQ-common.md`; the reports of TADQS02 to TADQS13 (or to TADQS12) (`Provides:`, `Not confirmed:`, `Not covered:`, `For TADA:`, `Reading:`)
- the last section of each document below, for its form; the code of every name you write (`git grep`)

## Owns

- `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/THREAT_MODEL.md`, `docs/BUILD_REPORT.md`

## What goes where (added sections only; what others wrote stays)

- `docs/ARCHITECTURE.md`: "Google Business Profile (track TADQ)": the way from sign-in to brief, the table with its states, the two jobs in the list of jobs, the hourly part for closed tenants, the five procedures, the port or that it waits for TADA, `PROFILE_COPIES`.
- `docs/HOWTO.md`: "Close an operation to workflows" (`internal: true`, what it refuses, the test); under "Add a tenant table" nothing.
- `docs/RUNBOOK.md`: "Switch the Business Profile off" (one tenant, all tenants, what is still stored and for how long, at once with `remove`), what each state and `error_code` means and what to do, and where copies may remain: the
  planner's tables (`ads_briefs` and `ads_planner_state`: emptied after 28 days and at closing, or not covered yet when TADA is not merged) and **database backups**, which are outside the 28 days: how long they are kept, from the
  runbook's own section on backups, and that TADQ-1 has no answer to it yet.
  Say too that the clean job runs every 12 hours after the 28th day, so that in the database a copy can stand until day 28.5, until day 29.5 when its runs fail for a whole day, inside Google's 30; a closed tenant's until the age the review of TADQS06 gives; readers are given nothing from the 28th day on.
- `docs/THREAT_MODEL.md`: a section with the attacks of TADQS11 and TADQS12, what stops each, what is accepted: a person who may edit the profile at Google can change what plans say; the scope allows writing and only our code does not.
- `docs/BUILD_REPORT.md`: "Final build, track TADQ": steps, readings, not solved, not verified (the spec's list, `Not confirmed:` of the reports), the `Deploy:` line of the spec.
- Plain words, no praise. A place outside the United States: say that it is read, and that the bindings decide what a plan may target.
- `docs/ARCHITECTURE.md` and `docs/RUNBOOK.md` say that the renewal job refreshes every token: `google_business` is the exception (TADQS03b). Correct those sentences where they stand, though they are main's; name them under `Also changed:`.

## Done when

- each command, path, key and name in the new text exists (say how you checked)
- `node tools/verify.mjs --only check` exits 0
- `node autobuild/steps/tadq-checks.mjs scope TADQS14` exits 0; the report has `Sections:` and `Rule 14:`

## Out of scope

- Code; `docs/REQUIREMENTS.md`, `docs/design/**`, `docs/plan/**`; the line TADQ-1 (TADQS01 wrote it).

## Review

Take each sentence that says "never", "always", "at once" or a number and look it up in the code.
