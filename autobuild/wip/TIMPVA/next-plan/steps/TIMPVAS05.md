# TIMPVAS05 · Acceptance and documents

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate runs the commands below that can be repeated, the three phases, and reads the result of **one** full verify that you run. Run the three phases as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`.
Never start `pnpm accept:run` without `--only`: it then runs every suite for hours. Its suite `verify` is not used: it stops at 1,000 s and runs what you run here.

When the step's own tests and the three phases pass, run the full verify **once, last, in the background, to its end**: about 60 to 75 minutes on these machines (3,691 s and 4,234 s were read on the present suite), so never stop it for its time. One CPU stays free, old test tenants go first, and the exit code is written by the same command:

```
mkdir -p .tmp && rm -f .tmp/va-verify-TIMPVAS05.* && git hash-object packages/server/src/connectors/types/index.ts packages/server/src/connectors/types/airtable.ts packages/config/src/features.ts packages/i18n/locales/en.json packages/i18n/locales/ar-XB.json packages/api-contract/test/contract.test.ts packages/server/test/connectors/registry.test.ts packages/server/test/intake/sources/kit.ts packages/server/test/intake/sources/kit.test.ts packages/server/test/intake/sources/fakes/airtable.ts packages/server/test/intake/sources/airtable-fake.test.ts packages/server/test/intake/sources/airtable-connector.test.ts packages/server/test/inbox/ai/kpi.test.ts packages/server/src/intake/sources/index.ts packages/server/src/intake/sources/airtable.ts packages/server/src/intake/sources/airtable-cells.ts packages/server/test/intake/sources/registry.test.ts packages/server/test/intake/sources/airtable-cells.test.ts packages/server/test/intake/sources/airtable.test.ts packages/server/test/intake/sources/airtable-files.test.ts packages/server/test/intake/sources/airtable-signin-harden.test.ts packages/server/test/intake/sources/airtable-harden.test.ts packages/server/test/live/intake-airtable.live.test.ts .env.example > .tmp/va-verify-TIMPVAS05.sha
pnpm exec tsx tools/db/prune-test-tenants.mjs --all
taskset -c 0-2 pnpm verify; e=$?; cp .tmp/verify/vitest.json .tmp/va-verify-TIMPVAS05.json; echo $e > .tmp/va-verify-TIMPVAS05.exit
```

The gate reads these files: exit code 0, nothing failed, at least 96850 tests (the count at `b069e2035`), `airtable-harden.test.ts` in it, begun after the first line above and after the last commit of TIMPVAS04, and every file of the first line unchanged since. Write exit code, seconds and number of tests into your report.
**Beside it only reading** (a reader who compares each sentence of the new documents with the code): no test, type check, phase or gate.
**If it is red outside the track**, by time or load: with nothing else running `su postgres -c 'psql -c "drop database erp_test"' && pnpm db:setup && pnpm db:migrate`, then all three lines **once** more. Name every red file and both runs in the report. If it is red outside the track again, stop there and report it: the orchestrator repeats only these lines on a quiet machine, not the step. A red file of the track is repaired.
A red that is time only, with every test passing, is written down as that (autobuild/CHAIN_C.md, difference 5), **never as exit 0**; the gate stays strict and the orchestrator decides. Raise no limit, change no other test. Stop what you started.

**Reviewer.** Read each sentence of the documents against the code, the quoted terms against their page, and the live test: no token, name, address or id printed, no request without its variable. Nothing may read as tried at Airtable: its pages were read, its service never called.
Run the live command without its variable and the tests of the sources even if you change nothing, and list what you ran and read. The full verify is repeated only if you change a file in the gate's hash; a changed document needs `--only check` alone.

## Outcome

The finished track is measured once more, and somebody who did not build it can run it, switch it on, and knows what was never tried against Airtable.

## Read

- autobuild/SPEC.md Q40.272 and the KPIs; the reports and reviews of TIMPVAS01 to TIMPVAS04 with TIMPVAS03a, TIMPVAS03b and TIMPVAS04a; docs/DECISIONS.md section "Final build, track TIMPVA"; the three Airtable files of src: the code wins over a report; the lines `TIMPVAS04a-G…` of autobuild/FINDINGS.md
- `git fetch origin main`, then call.ts of `origin/main` and of this branch: does it ask once more after a 401 when the stored token changed (G1), and clean an answer all at once (G7)? Both were repaired on `claude/chain-f-repairs-7`. What the documents say of them follows what you see: "repaired on claude/chain-f-repairs-7, not in this branch until main has it", or, when this branch has it, "repaired on claude/chain-f-repairs-7, in main since <commit>"
- packages/server/test/live/intake-pipedrive.live.test.ts, tools/test/live.mjs; docs/KPI_LOG.md (head and last rows)
- docs/HUMAN_TODO.md section "Part 40: switching in (imports)"; docs/ARCHITECTURE.md section "Reading from a connected platform (track TIMPV1)"; docs/THREAT_MODEL.md section "Data from a connected platform (track TIMPV1)"; the last section of docs/BUILD_REPORT.md

## Owns

- packages/server/test/live/intake-airtable.live.test.ts (new; if a second builder wrote it while TIMPVAS03 was built, bring it in and check it against the text below); `INTAKE_AIRTABLE_TOKEN=` with a comment in .env.example, after `INTAKE_PIPEDRIVE_TOKEN`
- added lines in docs/ARCHITECTURE.md, docs/BUILD_REPORT.md, docs/HOWTO.md, docs/HUMAN_TODO.md, docs/THREAT_MODEL.md, docs/DECISIONS.md, docs/KPI_LOG.md; docs/acceptance/suites.json and autobuild/kpi.json as the commands write them

## Do not change

Any file under a `src` folder, any other test (but for the live test), a line of another track, autobuild/UI_DEFERRED.md. A failing command is reported, not worked around.

## Interfaces

**Live test** `live intake-airtable`, skipped with one line on stderr without `INTAKE_AIRTABLE_TOKEN` (any bearer token of a test account of our own; better one from the sign-in, since the terms speak against personal ones). **Nobody runs it with a token in this track**, and its head says: not before the terms are answered. It only reads, through the real gate and runner, and prints counts, statuses and lengths.
It settles "Not confirmed" of TIMPVAS01, at least: one offset asked twice, and with another page size: the same records; the order of two reads; whether the pattern takes the offsets and how long they are; the names (only) of answer headers with `limit`, `remaining` or `retry`; how a computed cell in error looks (its members' names); a missing table: 403 or 404; whether any answer spells a letter, digit or `- . _ ~ + / =` as a `\u` escape (TIMPVAS04a refuses such an answer, so a yes stops every read); the formula
`OR(IS_AFTER(LAST_MODIFIED_TIME(), DATETIME_PARSE("…")), IS_AFTER(CREATED_TIME(), DATETIME_PARSE("…")))`, sent by the test itself since no operation takes one: status, and how many come of an old, a new and a never edited record, with seconds and with milliseconds, in UTC and with a zone.

**Commands**, each in the report with exit code and time: `env -u INTAKE_AIRTABLE_TOKEN pnpm test:live intake-airtable`; `pnpm test packages/server/test/intake/sources`; `git fetch --unshallow origin` if git is shallow, then `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`; `K6_STEP=TIMPVAS05 pnpm kpi:k6 --gate`, once.

**Readings** in docs/KPI_LOG.md, step TIMPVAS05: KIMP20, KIMP21, KIMP22, one row each, from `.tmp/intake-sources/airtable.json`, with the words "fake only: Airtable was not called"; K6 writes its row itself. At the start of the branch, `b069e2035`, the shell measured 319.8 kB (319,801 bytes). "Not worse" is judged on the kB: at most **320.0**, that is 0.2 kB for the labels of two connectors and two keys (track TIMPV1 added 0.06 kB for its first). That allowance gets a `- TIMPVAS05:` line in docs/DECISIONS.md, with 319.8, 320.0 and the reason. More than that is a finding: say what grew. If it came with a merge of `main`, show it by measuring that commit; the orchestrator then changes the figure, not you.

**Documents**
- ARCHITECTURE `## Reading from Airtable (track TIMPVA)`: the two entries and their two keys, the operations, objects and their key, the cells, the cursor, why the order does not matter, pace and the two ways a month ends, why `full`, files and their halved pages, every notice code and what it means to a person, the known limits, and a table **Known gaps** with one row for each line of FINDINGS, `| TIMPVAS04a-G2 | what a person would see | who closes it |`; for G1 and G7 the last cell is the sentence of "Read". **For TIMPVW**: `changedAt` is null; the lists other than rows have no pace, give no wait and never say `quota_spent`: wait `maxCalls × minIntervalMs` between two questions and 30 s after `rate_limited`, count the refusals, and know the cost (`objects` two calls a base, `files` as many as all tables read again, 1,000 calls a month on Free); one object of a connection at a time, 500 ms between two; `not_allowed` on one table is of that table, go on with the next; a list without items and with `base_not_readable` is not "nothing to import"; `base_unavailable` and `table_unavailable` are worth asking again;
  after `cursor_expired` start again from nothing **but keep `read.size`**, a fixed number of times for one object (propose 3), then stop with the code; a file may be listed twice under one id; an absent record is a deletion only after a read that ended; `signed_out` can come while the connection is sound (a refresh in the middle of a read, G1: with the sentence of "Read"), so until this branch has the repair try once more after the refresh before a run ends, and without anybody's doing (a refresh whose answer was lost, G2); keep `account().id` with the state and start anew when it changes (G6); hand `openSource` the features of now at every slice; `refused` also means that the client is not set up on the server; no pace over all workspaces.
  **For TIMPVH**: `readError` gives `{ error: SourceErrorCode }` as Q40.227 wants it, so `quota_spent` comes at once when the runner reads it; every `import_*` needs `sources: ['import']`; the known gaps of the direct call (H15)
- HOWTO: one row `pnpm test:live intake-airtable` after the one of `intake-pipedrive`; one sentence on `cursorNames` in "Add a source to read from"
- THREAT_MODEL, one paragraph at the end of the section above: a token sees every base it was given; a sign-in is one person's grant, callable by whoever may build workflows until TIMPVH; with `intake.airtable_token` alone a token connection works for a direct call although the source is off; a grant wider than asked is stored as it comes; wrong refreshes can end the grant, and so does a refresh whose answer is lost (the used token is sent again: the line on OAuth refresh above says that a rotated token is always stored, which does not hold there; it is another track's line, so say it here); a wrong client secret on our side marks connections as signed out for good (G3); a refresh during a call reports a sound connection as signed out (G1), and a page through a sign-in holds the server's one thread for seconds (G7), both with the sentence of "Read"; a pasted token that can write is not noticed; no revoke address
- HUMAN_TODO, part 40 section, after its last line, each with `Confirm:`; refer to 12.TIMP-1 and 12.TIMP-3, do not repeat them
  - `12.TIMPVA-1` (**owner, first**) the terms, https://www.airtable.com/company/developer-terms, read on 2026-12-24 ("Last Updated: December 1, 2022"). The clauses come first and word for word:
    - Token: an integration must not "Request or make use of a User’s personal access token".
    - Competing use: "Use Airtable’s APIs to replicate or compete with Airtable’s core products or services (for clarity, you will not access or use Airtable’s APIs or Integrations without prior written consent of Airtable if you are, are affiliated with, represent, or become a direct competitor to Airtable)" (forbidden).
    - Bulk copying: these developer terms have no clause that names it. The nearest are "Send excessive data loads to Airtable’s APIs (e.g., more than 15 API calls per second) without Airtable’s explicit permission" (forbidden) and "You may collect, store, or use Data solely as necessary to provide an Integration’s functionality to its Users." Airtable's general terms of service were not read.
    - Then what to ask Airtable for: written consent, and separately whether the token may be used. Confirm: "terms read, use allowed" for each. No app, no token, no live run before the first; `intake.airtable_token` stays off without the second
  - `12.TIMPVA-2` (owner) an Airtable OAuth integration with **only** the two read scopes `data.records:read` and `schema.bases:read` registered (so that nobody can widen a sign-in), terms, privacy and support addresses, and the redirect address `https://app.<APP_DOMAIN>/api/connections/oauth/callback`; `OAUTH_AIRTABLE_CLIENT_ID` and `_SECRET`. **Never change the secret at Airtable before the new one is deployed**: with a wrong one the next refresh marks every connection of every workspace as signed out, and each person has to sign in again (G3). If the secret holds a sign other than letters, digits, `-`, `_`, `.` or `*`, the first sign-in shows whether Airtable takes it: we send it form-encoded, its page shows it raw
  - `12.TIMPVA-3` a test base with every field type and a token of it with **only** the two read scopes (Airtable does not tell us what a pasted token may do, so nobody would notice one that can write), then the live check; what it must settle
  - `12.TIMPVA-4` neither `intake.airtable` nor `intake.airtable_token` is granted to any workspace, a test workspace included, before TIMPVH is in `main`; `intake.airtable_token` never without `intake.airtable`, since alone it still lets a workflow use a token, which the terms forbid; the sign-in also needs `connectors.core` and `connectors.oauth`; before a customer gets it, the repairs of G1 and G7 are in `main` and deployed (with the sentence of "Read"), and G3 of autobuild/FINDINGS.md is closed or accepted by name; then to one test workspace first; and Airtable's permission before many workspaces import at once (15 calls a second)
- BUILD_REPORT `## Final build, track TIMPVA`: steps and results, KIMP20, KIMP21, KIMP22, K6, the commands, `Not verified`, `Deploy: nothing to migrate, two optional variables`, `Frozen clauses changed: none`
- your report autobuild/reports/TIMPVAS05.md, heading `## Screens owed`, at least three rows `| TIMPVA | TIMPVAS05 | <screen> | <what it needs> |`: the platform in the picker with its sign-in, the list of bases and tables to choose from, the words for each notice code and for `not_allowed`, `cursor_expired`, `rate_limited` and `quota_spent`. Say beside them what the catalog has: TIMPVW builds the API only, TUI06 (part 59) has imports and connected accounts in its name but not these screens in its list. The chain session places them

## Done when

- the live test runs without its variable, makes no request and exits 0; the commands above exit 0
- docs/KPI_LOG.md has the four rows; the documents have their sections; no line of another track is changed or removed
- the track's commits touch no file outside its own (the gate lists them)
- last the full run of the gate note

## Out of scope

A live call; code; a screen.
