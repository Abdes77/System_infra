# TIMPVJS09 · Acceptance: the live test file, the readings and the acceptance commands

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate runs these, and so do you before you report:
- `env -u INTAKE_JOBBER_ACCESS_TOKEN pnpm test:live intake-jobber`
- `node autobuild/steps/timpvj-checks.mjs types TIMPVJS09`
- `pnpm test packages/server/test/intake/sources`
- `node autobuild/steps/timpvj-checks.mjs figures`
- `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`
- `K6_STEP=TIMPVJS09 pnpm kpi:k6 --gate`
- `node autobuild/steps/timpvj-checks.mjs readings`
- `node autobuild/steps/timpvj-checks.mjs full TIMPVJS09`
- `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`

`tests` wants a passing test in every describe named under "Done when", in the file it belongs to and named exactly so, and none failed, skipped or todo.
autobuild/steps/timpvj-checks.mjs is the orchestrator's: a check in it that is wrong is reported, not changed.
After the full run write the report, then run `readings` and `full`, which read it, and correct the report if one fails. This is the named exception to builder rule 13; after them change nothing.

**The full run.** When all of that but `readings` and `full` passes, run `pnpm verify` **once, last, in the background, to its end**, with nothing beside it: 20 to 70 minutes here,
so never stop it for its time. Right before it: `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, then `vacuum analyze` on erp_test. Then
`cp .tmp/verify/vitest.json .tmp/jobber-verify-TIMPVJS09.json`, and `Verify: exit 0 in <s> s` at the start of a line of your report, only if that was its exit code. Write the live test before it.
The gate reads the copy: every test file of the suite, none failed, begun after the last change of any code file of the track. So change nothing after it.
Red only in files outside the track: run those files alone up to three times and write down what came out. If they pass alone, one more whole run as
`taskset -c 0-2 pnpm verify`, both runs named. Red again: `STATUS: BLOCKED` with the files, the runs and whether they touch what this track changed. Loosen no test and raise no limit.

**Orchestrator**, on a BLOCKED that is red only outside the track: `replan`, not `retry` (a second BLOCKED of the same step blocks it and every step after it). No step after this one has a run.
Show the red file red in a worktree of `origin/main`. Red there too: record it as a finding in the closing report, and give this step's check `full` in autobuild/plan.json `--red-on-main <file>` for that file alone. Green there: it is this track's, or load; run again on a quiet machine. No test is loosened.

**Reviewer** (an agent that did not see the work). Read the live test (no token, cell, name or vendor text printed; no request without its variable; nothing but queries), the lines of .env.example and the rows of the log. Rerun no suite, no K6 and no full verify: the gate
repeats the other commands. Only a change to the live test asks for `pnpm test:live intake-jobber`, `types` and the phases; name the file in your report.

The suite `verify` of `pnpm accept:run` is not used: it stops at 1,000 s, no limit is raised, and the full run takes longer here; the phases and the full run stand in its place. Write that as a decision line. Never start `pnpm accept:run` without `--only`: it then runs every suite for hours.

## Outcome

The finished track is measured once more, every acceptance command passes, and the live test exists and is skipped. **No live check is run and no request goes to Jobber.**

## Read

- autobuild/SPEC.md Q40.242 and the table of KPIs; docs/KPI_LOG.md (head and last rows); tools/test/live.mjs; autobuild/reports/TIMPVJS01.md "Not confirmed" and its line on K6
- packages/server/test/live/schedule-google.live.test.ts (a token from the environment, calls through the gate) and intake-pipedrive.live.test.ts (what is printed); connectors/types/jobber.ts; fakes/jobber-schema.ts

## Owns

- packages/server/test/live/intake-jobber.live.test.ts (new); `INTAKE_JOBBER_ACCESS_TOKEN=` with a comment in .env.example (an added line; the comment says NOT before the terms are answered)
- rows in docs/KPI_LOG.md; docs/acceptance/suites.json and autobuild/kpi.json as the commands write them; `- TIMPVJS09:` lines in docs/DECISIONS.md

## Do not change

Any file under a `src` folder, any other test (but for the throwaway one below). A failing command is reported, not worked around. Builder rule 8 asks for an entry on the skipped live check in docs/HUMAN_TODO.md: TIMPVJS10 writes it. Under docs/ only what "Owns" names. docs/HUMAN_TODO.md and docs/THREAT_MODEL.md are protected, whatever a house rule says: what belongs there goes into your report, for TIMPVJS10.

## Interfaces

**Live test** `live intake-jobber`, skipped with one line on stderr without its variable: an access token of a test account made by hand, an hour long. Its head says that it must not be run before Jobber's terms are answered. It builds the connector's own operations, sends them through `egressFromEnv()` with the
token as the secret `oauthAccessToken`, keeps the connector's pace and `waitMs`, and prints counts, codes, statuses and our own words, never a cell, a name, an id or the token. It settles "Not confirmed" as far as reading can:
- the scopes granted, from the payload of the token if it holds them, as counts; a scope that writes makes the test fail with the words "the app may write: tick read only"; none found is said
- one page of every document; the same with `updated_since`; jobs newest first, and whether they are in that order; a page of clients with `first` 100 (6,700 points by our reading). `quote_lines` is asked with 20 parents and never more than 40: at 50 it costs 12,100, more than the pool of 10,000. A page that is `not_allowed` is asked once more without the counts of notes and lines, and the test says which of the two was hidden
- **whether rows can be missing**: `totalCount` of clients without a filter beside the sum with `isArchived` true and false and with `isLead` true and false, the same for the statuses `archived` of requests, quotes and jobs (no source names these filter members: take them from the introspection; a refused count is printed as refused and fails nothing else), and of users without a filter beside both states; the order each list comes in
- **the form of the cursor**: whether it decodes to a plain number or a list of values, said as "a place", "a value" or "neither", never printed; a used cursor changed by one character: the code; the filter at the very time of a row: whether that row comes
- the cost each document really has beside ours, the bytes of each answer beside the limit of 4,194,304; the version the answer names and whether it warns; whether visits name nobody while `users` answers
- by an introspection query that stands in this file only: the type names and members behind custom values (LINK above all), the custom values of a `User`, `salesperson` of a quote, `sortOrder` of a quote line, `notes`, form answers, contacts of a property, payments of an invoice. Names of the vendor's types and fields are no customer's data and are printed

**Tried once on the fake.** The body of the live test is a function that takes the sender. Before the full run, run it in packages/server/test/connectors/jobber-throwaway.test.ts against `jobberWorld()` through `createTestEgress`, then delete that file. The fake refuses the introspection and the counts with a filter, and the test must
survive that. The report quotes the lines printed and says that a search of them for the token and for every text of the made-up data found nothing.

**Terms** (board order 507). `## Terms` in your report, before the readings: `https://www.getjobber.com/terms-of-service/`, the words "the terms of service and the Developer Center's documentation (https://developer.getjobber.com/docs/) answered 403 to automated reading on 24 December 2026; the Developer Center's own terms were never asked for, because we know no address for them: look for them from that site", and four lines that start with `- ` and each hold the words `not read at the source` and what the notes report
(docs/design/part-40-vendors/jobber.md section 6, autobuild/JOBBER_FACTS.md "Terms and access"): may a customer's own token be pasted; may a competing product use the API; is an approval or a written consent needed; what limits. Make no request to read them: a person must, in a browser. Where an answer is
unclear the key stays off. TIMPVJS10 puts these lines first into docs/HUMAN_TODO.md, and chain D asks the owner from there.

**Readings** (the date of the day, step TIMPVJS09): KIMP20, KIMP21, KIMP22, one row each, with the figures out of `.tmp/intake-sources/jobber.json` and the words "fake only: Jobber was not called"; the row KIMP22 adds "`\u` form not covered until TIMPVGS10a is in main". K6 from its command, which writes the row
itself when `K6_STEP` names the step. The report says `K6 shell: <a> kB at the start, <b> kB now`, out of TIMPVJS01 and that row; more than 1 kB larger does not pass. The start value came from another track's row, so also run `pnpm bundle:report` in a worktree of `git merge-base origin/main HEAD` (outside the tree, removed after) and write `K6 shell at the merge base: <c> kB`: more than 1 kB above that is a finding, whatever `readings` says.

**Commands**: those of the gate note, each quoted in the report with its exit code and time. If `frozen:reviewed` finds no merge commit, the clone is shallow: `git fetch --unshallow --no-tags --refmap= origin main`.

## Done when

- the live test runs without its variable, makes no request and exits 0; every document in it, but for the introspection and the counts with a filter, passes `checkDocument` in a check you ran and describe; its body ran once on the fake, with the lines it printed in the report
- docs/KPI_LOG.md has the four rows, and only rows were added
- all commands above exit 0, and the report has `## Terms` with its four answers and the lines `K6 shell:` and `Verify: exit 0 in <s> s`

## Out of scope

A live call; the documents (TIMPVJS10); a new acceptance suite.
