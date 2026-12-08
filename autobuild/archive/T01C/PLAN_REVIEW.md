# Review of the plan of track T01C

The plan was written by one planning agent and then read by critics that did not write it.
Round 1 returned thirty findings (A to AD below, as the track session passed them on). This
file says what they were, what was changed, what was changed differently from the finding and
why, and which deviations from the spec and from `autobuild/CHAIN.md` the plan now carries.
`node autobuild/ab.mjs validate` reports no error and one warning, answered at the end.

## Deviations recorded

- **Three model tiers, not four.** `plan.models` is `haiku`, `sonnet`, `opus`. CHAIN.md step 3
  asks for "the four tiers", but the retry ladder of `autobuild/ab.mjs` (`ladder`, `reviewer`)
  moves a failed build to the strongest tier listed on attempt 3 or 4 and in a rescue. With
  `fable` listed, a build would have run on Fable, which the same step forbids ("Fable builds
  nothing"). No step of this track needs Fable: nothing here changes tenant isolation, sign-in
  or permissions.
- **Nine steps, not eight.** The spec names `T01CS01` to `T01CS08`. T01CS03 was too large for
  one sitting and was split; its second half is `T01CS09` ("Nightly copy: s3 driver, live
  check, job files"). The id is out of order on purpose, so no other id had to change. It runs
  after T01CS05 and before the integrate step. T01CS08 writes one line about it into
  `docs/DECISIONS.md`.
- **One acceptance suite, not two.** The spec adds the suites `rehearse:recovery` and
  `backup:test` to `tools/accept/suites.json`. The time limits of the list may add up to
  16,200 seconds with the extras (`tools/accept/test/accept.test.ts`) and stand at 15,860.
  Only `rehearse:recovery` is added, with 300 seconds (16,160 in all). `backup:test` is left
  out: `pnpm test tools/backup/test` runs inside every `pnpm verify`, so the suite `verify`
  covers it. T01CS07 writes the line into `docs/DECISIONS.md`.
- **K5 is measured.** The spec says K1 to K7 are not measured. T01CS02 changes the Checkout
  session and the stand-in page the signup goes through, so T01CS07 runs
  `K5_STEP=T01CS07 pnpm kpi:k5` and no other entry of `autobuild/kpi.json` may change.
- **Tiers.** T01CS01 is sonnet at high, not haiku (the plan change moves every test tenant and
  both browser demo tenants). T01CS02 is sonnet at high (money, and the stand-in is rewritten
  in several places). T01CS05 is sonnet at high with an opus review, not unreviewed (the
  health route is what uptime is measured with). T01CS06 is opus, as the planning guide says
  for integrate steps.
- **Commit trailer.** `plan.commit_trailer` holds the two attribution lines the session asked
  for.

## What was found, and what was changed

**Plan-wide**

- A. Fable in `plan.models` would let a retry build on Fable. Changed: see the first deviation.
- B. No commit trailer. Added.
- C. The check "no document lost a line" compared with `HEAD`; in the review gate `HEAD` is
  the builder's commit, so a reviewer's correction of a line the builder added would have
  failed it. Changed in every step, in T01CS06's seam check and in T01CS07's `Security:`
  line: the comparison is with the earliest commit `ab.mjs init` makes
  (`git log --reverse --grep="^autobuild: plan for erp-final-T01C" | head -1`), and with
  `HEAD` when there is none.
- D. Commands that can hang had the default limit of 30 minutes. Added `timeout_s`:
  `backup:run` and `backup:live` 300, the hosted-restore command 120,
  `pnpm test tools/backup/test` 600, the recovery rehearsal 600.
- E. The `why` of T01CS02, T01CS03, T01CS04 (and of T01CS05 and T01CS09) now says why the
  review is on opus and not Fable.
- F. Track T00's browser gate refuses `.skip`, `.fixme`, `test.fail(`, `.only(` and the word
  `retries` in `e2e/`. The briefs of T01CS01, T01CS02 and T01CS06 say so, and a check greps
  the whole folder (it holds none of them today). T01CS07 may not change a browser file at
  all.

**T01CS01, the `staff` key and the plan's extras**

- G. Globex and tenants on plan `standard` are used by many more specs than the three the
  first plan ran. The check is now the whole browser suite except the accessibility scans
  (83 tests, 30 minutes limit).

**T01CS02, tax**

- H. Effort raised to high.
- I. The stand-in had no way to create a customer. Added `POST /v1/customers` (with an
  optional address) to the brief, and the case "a customer with an address and no
  `customer_update` is accepted".

**T01CS03 and T01CS09, the nightly copy**

- J. Split as described above. T01CS03 keeps the store with the `file` driver, the keys and
  retention, `run.mjs`, the `.env.example` lines and the decision line on the direct dump.
  T01CS09 has the `s3` driver, the two AWS packages (each at its own latest 3.x, with the
  peer range of `lib-storage` checked), `live.mjs`, the Dockerfile and the template.
  T01CS04 needs T01CS03 only.
- K. Secrets. `pg_dump`, `pg_restore` and `psql` get their connection through `PG*`
  variables (new `tools/backup/pg.mjs`, `pgEnv(url)`), never in the argument list. Temporary
  dumps are created with mode `0600`. For `backup:run`, `backup:restore`, `backup:verify` and
  `rehearse:hosted-restore` a test with a wrong password and one with a closed port prove
  that neither the URL nor the password is in anything logged or thrown. Each brief ends with
  what its reviewer must look at.
- L. The job's policy is exactly six actions on that bucket, with no delete and no bypass
  action; each lifecycle rule has `NoncurrentVersionExpiration` and expired delete markers are
  removed. The template test reads the file as text (no YAML package is added); the gate
  still parses it with Python. The `docs/HUMAN_TODO.md` line names all of it as unverified.
- M. The driver takes an injected `client` (`send(command)`) and an injected
  `upload(params)`, so a test never has to fake the inside of the upload library.
- N. On S3 the live check sends the two delete requests itself (without and with the version
  id) and passes only when both are denied; tested with an injected client.
- O. Monthly copies: completeness is judged per key, so a repeated run on the first of a
  month writes a missing monthly key; `latestCopy` falls back to the monthly copy, and
  `--date` also takes `YYYY-MM`. One test per case.
- P. The backup tests compare the major version of `pg_dump` with the server once and fail
  with a clear message, never skip.

**T01CS04, restore check and recovery**

- Q. A target equal to an entry of `BACKUP_DATABASES` is refused before any statement; the
  restore check empties its scratch database only when it is empty or holds a marker it wrote
  itself. Tests for each.
- R. The target role is checked first (it must bypass row-level security); a copy that names
  a role missing at the target is refused with the role's name. The runbook says which role
  `--to` connects as and what it needs.
- S. The in-process sign-in uses `APP_DOMAIN=localhost:3000` and `acme.localhost:3000`.
- T. The runbook section gained: the AWS credentials and region before the restore,
  `pnpm db:migrate` and `pnpm db:online` after it, and `--log` on the check command.

**T01CS05, hosted restore, monitors, health**

- U. Sonnet at high with an opus review; the review points moved here from T01CS06. Added: a
  ping that times out cancels its query and cannot exhaust the pool; calls in flight share
  one ping (20 calls at once make one; three in a row make three).
- V. The test of the hosted-restore command builds a scratch database of its own, migrates
  it, adds one tenant and takes its server from the test environment, so it holds under
  `pnpm test:split` too (a check runs it there).

**T01CS06, integrate**

- W. The test files the build steps wrote are protected, so a test the integrator judges
  wrong goes to a rescue instead of being edited. `pnpm test:split` is a check (run once
  while planning: it passes on the code as it is, 196 files in 132 seconds). Item 3 is now a
  seam check between the health change and the rehearsal.

**T01CS07, acceptance**

- X. Record-only: applications, packages, browser tests and the three tool folders are
  protected; a failing command fails the step.
- Y. One suite, see the deviations.
- Z. The gate runs `pnpm rehearse:recovery` without `--log` and looks for the builder's own
  row (`| T01CS07 | KF |`), so a repeated gate does not add rows.
- AA. K5 is measured and has an entry in `plan.kpis`; the report has a `CI:` line with the
  state of the newest GitHub run.

**T01CS08, documents**

- AB. `docs/THREAT_MODEL.md` gains the asset "nightly copies", its secrets and boundary rows
  with a test file as proof each; `node tools/checks/findings.mjs --schema` (it exists
  without T00) is a check.
- AC. The health paragraph of `docs/ARCHITECTURE.md` is in section 3, "Roles"; the brief was
  corrected.
- AD. The new section of `docs/BUILD_REPORT.md` holds a row whose first cell is exactly
  `rehearse:recovery` with the cell `pass`; a check looks for it.

## Changed differently from the finding

- **R, where the grantees come from.** The finding says to read owners and grantees from
  `pg_restore --list`. That list shows owners only. The brief names both sources: the list
  for owners, and the `OWNER TO` and `GRANT ... TO` lines of
  `pg_restore --schema-only --file=-` for both.
- **P, dropping leftover databases.** The finding says to drop every `erp_backup_%` database
  in `beforeAll`. Test files run side by side, so one file would drop the databases another
  is using. Each file has a prefix of its own (`erp_backup_<file>_`) and drops only what is
  left under it.
- **AA, who measures K5.** The gate runs `pnpm kpi:k5` itself and then
  `node tools/kpi/validate.mjs --pass K5`, instead of only checking what the builder wrote,
  so the reading in `autobuild/kpi.json` is the gate's.
- **W, which paths are protected.** Besides the paths the finding lists, the two health test
  files of T01CS05 are protected.

No finding was declined.

## Found while applying the findings

- **A path that does not exist switches `protect` off for the whole step.** `ab.mjs` hashes
  the protected paths with one `git add`, which fails as a whole when one path matches
  nothing; the hash is then the empty tree before and after, and nothing is detected. So
  every protected path must exist when its step runs. `tools/backup` was removed from the
  protect list of T01CS05 (it does not depend on T01CS03). The steps that create a file
  T01CS06 protects check that the file exists, and T01CS06's first check fails when one of
  its protected paths is missing.
- **The template may not spell a forbidden action.** `ExpiredObjectDeleteMarker` contains the
  word "Delete", so the tests and the gate look for `s3:Delete`, `s3:Bypass` and `s3:*`, not
  for the bare words.

## The warning that stays

`validate` warns that no step is of kind `harden`. Answer: the track changes no tenant
isolation, sign-in or permission, and adds no tenant table, procedure or migration. Its
security-relevant work is hardened inside the steps that build it, each with an opus review
that is told what to attack: the copy and its secrets (T01CS03), the bucket policy and the
live check (T01CS09), the restore and the scratch guard (T01CS04), the health route
(T01CS05), tax (T01CS02). T01CS08 then writes the threat-model rows for the nightly copies,
each with the test that proves it, and `node tools/checks/findings.mjs --schema` checks that
every proof exists. A separate pass would repeat those reviews.
