# TIMPVMS07 · Acceptance: the live test file, the readings and the acceptance commands

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate runs the commands of "Commands"
below but the full verify, a type check of the live test, and the three phases. Run those as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.

When all of that passes, run the full `pnpm verify` **once, last, in the background, to its end**, with nothing beside it: 20 to
40 minutes here, so never stop it for its time. Then `cp .tmp/verify/vitest.json .tmp/ms-verify-TIMPVMS07.json` and
write `Verify: exit 0 in <s> s` at the start of a line of your report, only if that was its exit code. The gate reads the copy: the
whole suite, none failed, `microsoft-harden.test.ts` in it, and that the run began after the last commit of TIMPVMS06. If only tests outside the track fail, by time or load, run
`pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, then `taskset -c 0-2 pnpm verify` (one CPU stays free), and name both runs. Raise no
limit and change no other test for it. Stop what you started.

**Reviewer.** Read the live test (no token, name, address or folder name printed; no request without its variable), the line of `.env.example` and the rows of the log. Rerun no
suite, no K6 and no full verify: the gate repeats the short commands. Only a change to the live test asks for `pnpm test:live intake-microsoft` and the phases.

The full verify is not in the gate, and the suite `verify` of `pnpm accept:run` is not used: it stops at 1,000 s and a full run needs more here, no limit is raised (docs/DECISIONS.md), and the full
run is repeated when the track closes. Never start `pnpm accept:run` without `--only`: it then runs every suite for hours, whatever other flag is given (`--help` too).

## Outcome

The finished track is measured once more, every acceptance command passes, and the live test exists and is skipped.

## Read

- autobuild/SPEC.md Q40.262 and the table of KPIs; docs/KPI_LOG.md (head and last rows); tools/test/live.mjs
- packages/server/test/live/schedule-calendly.live.test.ts (the pattern of a live test that calls operations only); packages/server/src/connectors/types/microsoft.ts
- autobuild/reports/TIMPVMS01.md "Not confirmed"

## Owns

- packages/server/test/live/intake-microsoft.live.test.ts (new); one line with a comment in .env.example, after `INTAKE_PIPEDRIVE_TOKEN`
- rows in docs/KPI_LOG.md; docs/acceptance/suites.json and autobuild/kpi.json as the commands write them
- `- TIMPVMS07:` lines in docs/DECISIONS.md

## Do not change

Any file under a `src` folder, any other test. A failing command is reported, not worked around.

## Interfaces

**Live test** `live intake-microsoft`, skipped with one line on stderr when its variable is missing: `INTAKE_MICROSOFT_ACCESS_TOKEN`, empty in .env.example, an access token with `Contacts.Read` and `User.Read`, made by hand, about an hour long.
**Nobody runs it with a token in this track**: no app is registered and no key exists. It builds the operations' requests, sends them through `egressFromEnv()` with the token as the secret `oauthAccessToken`, and settles what "Not confirmed" lists, as far as reading can. At least:

- the account; whether the top list names the default folder (the `parentFolderId` of a row), and whether that id has the same form there; whether it lists subfolders of the default one too
- `/me/contacts/delta` with the constant `$select`: status, rows, which link, how many characters its token has and whether our pattern takes it; the page sizes 100, 200 and 1,000 against the rows that came; the header `preference-applied`
- the second page by our own address with the token alone: status, and whether its rows bring every member asked for; a delta token at once: no rows, a new link
- delta of a folder and of a folder in a folder; whether a list of folders goes on by `$skip` or `$skiptoken` (only if there are more than 100)
- how many birthdays have the years 1, 1604 and from 4500 on; how many addresses start with `/o=`
- distribution lists: status, and one with its members: which member names came; a damaged token: its status

It prints counts, statuses and lengths, never a name, an address, an id or the token.

**Readings** (the date of the day, step TIMPVMS07): KIMP20, KIMP21, KIMP22, one row each, with the figures out of
`.tmp/intake-sources/microsoft_contacts.json` and the words "fake only: Microsoft was not called"; K6 from its command,
which writes the row itself when `K6_STEP` names the step.

**Commands**, each quoted in the report with its exit code and time: `env -u INTAKE_MICROSOFT_ACCESS_TOKEN pnpm test:live intake-microsoft`;
`pnpm test packages/server/test/intake/sources`; `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`;
`K6_STEP=TIMPVMS07 pnpm kpi:k6 --gate`; the three phases; last `pnpm verify`, as the gate note says.

## Done when

- the live test runs without its variable, makes no request and exits 0
- docs/KPI_LOG.md has the four rows, and only rows were added
- all commands above exit 0, and the report has the line `Verify: exit 0 in <s> s`

## Out of scope

A live call; the documents (TIMPVMS08).
