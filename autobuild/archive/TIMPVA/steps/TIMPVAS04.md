# TIMPVAS04 · Harden: requests, answers, cursors, limits, secrets

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named under "Interfaces", none failed, skipped or todo, all tests of sources and connectors, the figures still at 0, a type check of the test file, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`. Run the gate's `tsc` line too.

When the step's own tests and the three phases pass, run the full verify **once, last, in the background, to its end**: about 60 to 75 minutes on these machines (3,691 s and 4,234 s were read on the present suite), so never stop it for its time. One CPU stays free, old test tenants go first, and the exit code is written by the same command:

```
mkdir -p .tmp && rm -f .tmp/va-verify-TIMPVAS04.* && git hash-object packages/server/src/connectors/types/index.ts packages/server/src/connectors/types/airtable.ts packages/config/src/features.ts packages/i18n/locales/en.json packages/i18n/locales/ar-XB.json packages/api-contract/test/contract.test.ts packages/server/test/connectors/registry.test.ts packages/server/test/intake/sources/kit.ts packages/server/test/intake/sources/kit.test.ts packages/server/test/intake/sources/fakes/airtable.ts packages/server/test/intake/sources/airtable-fake.test.ts packages/server/test/intake/sources/airtable-connector.test.ts packages/server/test/inbox/ai/kpi.test.ts packages/server/src/intake/sources/index.ts packages/server/src/intake/sources/airtable.ts packages/server/src/intake/sources/airtable-cells.ts packages/server/test/intake/sources/registry.test.ts packages/server/test/intake/sources/airtable-cells.test.ts packages/server/test/intake/sources/airtable.test.ts packages/server/test/intake/sources/airtable-files.test.ts packages/server/test/intake/sources/airtable-signin-harden.test.ts packages/server/test/intake/sources/airtable-harden.test.ts > .tmp/va-verify-TIMPVAS04.sha
pnpm exec tsx tools/db/prune-test-tenants.mjs --all
taskset -c 0-2 pnpm verify; e=$?; cp .tmp/verify/vitest.json .tmp/va-verify-TIMPVAS04.json; echo $e > .tmp/va-verify-TIMPVAS04.exit
```

The gate reads these files: exit code 0, nothing failed, at least 96850 tests (the count at `b069e2035`), `airtable-harden.test.ts` in it, begun after the first line above and after the last commit of TIMPVAS04a, and every file of the first line unchanged since. Write exit code, seconds and number of tests into your report.
**Beside it only reading** (a check of the brief of TIMPVAS05 against the code, a reading of the live test, and a first draft of the documents of TIMPVAS05 outside the repository): no test, type check, phase or gate.
**If it is red outside the track**, by time or load: with nothing else running `su postgres -c 'psql -c "drop database erp_test"' && pnpm db:setup && pnpm db:migrate`, then all three lines **once** more. Name every red file and both runs in the report. If it is red outside the track again, stop there and report it: the orchestrator repeats only these lines on a quiet machine, not the step. A red file of the track is repaired.
A red that is time only, with every test passing, is written down as that (autobuild/CHAIN_C.md, difference 5), **never as exit 0**; the gate stays strict and the orchestrator decides. Raise no limit, change no other test. Stop what you started.

**Reviewer: independent, opus at high.** You saw neither the build nor this step. Run the step's tests even if you change nothing, plant faults of your own and see red, and list in the review what you ran and what you read; take repairs out one at a time and see red, and look for what stays green. Only the full verify has a limit: repeat it if you change a file in the gate's hash, and not otherwise.
Signing in, refreshing, switches, tenants and the direct call were TIMPVAS04a and had their own review. If a finding here can only be repaired in `connectors/oauth/`, `call.ts`, `registry.ts`, `store.ts` or `run.ts`, it is not repaired: it goes into the report as kind 1 for the orchestrator, who has it reviewed on Fable.

## Outcome

Somebody with an Airtable account, with names, records, offsets and answers of their own choosing, gets nothing but wrong text into a table. What was found is repaired, each with a test.

## Read

- docs/design/part-40-sources-review.md section 1 (V1 to V11); docs/THREAT_MODEL.md section "Data from a connected platform (track TIMPV1)" and its lines on connectors and OAuth
- whole: packages/server/src/connectors/types/airtable.ts, packages/server/src/intake/sources/airtable-cells.ts, airtable.ts; autobuild/steps/TIMPVAS02.md, TIMPVAS03a.md, TIMPVAS03.md, TIMPVAS03b.md "Interfaces"; the reviews of those steps; the reader's notes on H1, H2, H9 and H12 if there are any
- by titles and exports first: the Airtable tests and the fake; packages/server/test/intake/sources/harden.test.ts lines 1 to 130; kit.ts lines 640 to 720 and run.test.ts lines 1219 to 1300 (`tokenFor`, a gate wrapped with `setEgressForTests`)

## Owns

- packages/server/test/intake/sources/airtable-harden.test.ts (new); repairs with a test each in the three Airtable files of src (as far as "Do not change" leaves them open), the fake and their tests
- `- TIMPVAS04:` lines in docs/DECISIONS.md, one of them: the full verify of this step covers TIMPVAS03a, TIMPVAS03, TIMPVAS03b and TIMPVAS04a too, which had none, because their files stand on this one commit and each was reviewed (order 159)

## Do not change

Files of track TIMPV1; `connectors/oauth/`, `call.ts`, `registry.ts`, `store.ts`, `run.ts`; oauth-fake.ts; the kit; tools/checks. A fault there is reported with file and line.
In types/airtable.ts the two **entries** are closed as well: `oauth`, scopes, hosts, headers, secrets and feature keys were reviewed in TIMPVAS04a. A fault there is kind 1: it goes into the report and back to that review, not into a repair here. The operations and `airtableProblem` stay open.

## Interfaces

H10, H11, H13 and H15 are TIMPVAS04a. Try each of the others and give the report a table `| H1 | what was tried | the test |`. Each row has a describe that starts with its name and a space (`H1 hosts`). Where an end is named, another end is a finding, and so is any test that cannot go red. A `known gap:` test turns red when its gap is closed: its name ends `(turn round when repaired)`, its comment says who is to do it and what it must then expect, and no ordinary test rests on it. Two faults of call.ts are repaired on `claude/chain-f-repairs-7` (TIMPVAS04a, G1 and G7): nothing here expects `signed_out` after a refresh during a call, or compares the time of the two entries:

- H1 hosts: whatever the input or the answer, a request goes only to `api.airtable.com`; an address, a host with a port or a user name as offset, base or table
- H2 paths: base and table ids with `/`, `..`, `%2F`, `?`, `meta`, `{{secret:token}}`, letters of other scripts, 100,000 characters; the same out of an answer, then used
- H3 cursors changed by hand, and the end of each: in `read` one that is no offset (a cursor of `objects` or `files`) `cursor_expired` with no request, another object's offset `cursor_expired` after one; in `objects` and `files` each other's place, `__proto__`, a member too many, `n` as text or negative `cursor_expired` with no request; `n` at its limit, or a text that would pass 65,536 characters, `bad_answer`; a base in `left` the person never allowed is counted `base_gone` and never asked for
- H4 answers of the wrong kind at every member that is read: missing, null, number for text, list for object, 1e308, deep: `bad_answer`, or left out and counted; `linkedTableId` that is no id: no reference; two tables with one id, one record twice on a page or on two: handed on twice (the head says that the caller stores by id); a field deleted between two pages: empty cells; one that changed its type: empty and counted where the value does not fit
  No body at each stage of `objects`, `read` and `files`: never a quiet end but on the first request. Attachments without an id: `file_broken`
- H5 reads without end, and the end of each: an offset that comes back as it was used `bad_answer`; in `read` two offsets that take turns, or a new one for ever, without records `bad_answer` after 6,000 empty pages, with records `too_many_rows` at 250,000 rows (begin from a state near it). The fake fixes a table at its first page, so **a table that grows** shows only by a fault that gives new records and a new offset on every page. `objects` and `files` end by their own `n` with `bad_answer`
  An offset that **always dies** (`offsetDies: 0.4` with `clockOfWaits`, since the pace is 500 ms; `tooFast` refuses one run only and proves nothing): in `read` every new start is `cursor_expired` at the same place: count the calls of three starts, `known gap:`, the rule for TIMPVW is a fixed number of starts, then stop with a code. In `files` the table is started three times, counted, and the next ones come
  Bases that move between two pages of the list (`basesPerPage: 2`), for `objects` and `files`: `cursor_expired`, or all of them; never one missing
- H6 order and stops: an order that changes at every start, a stop after every page and before every save, an offset that dies at each page in turn: whole, or `cursor_expired`; never a hole without a word. One base, and in `files` one table, that is always slow, 5xx, 422 or odd: left out, counted, and all others still come
- H7 slow patterns and size: every regular expression on 100,000 characters under 50 ms of CPU; 100 records of 500 fields, also with names of 8,000 characters and a notice in every cell (a page of short names is the measure: at most twice its CPU); 1,001 tables in one base (`base_too_large`, the next base comes); one record with 5,000 attachments; the largest cursor
- H8 limits: each form of 429 and of the spent month at the first request, in the middle, and in `objects`, `fields` and `files` (there the caller gets `rate_limited`, never `quota_spent`, and paces itself: `known gap:`); 30 s before the next call of a read; `airtableProblem` on bodies made to mislead it; a 403 on one base: counted, the others come; on **every** base: `ok`, no items, `base_not_readable` for each, which is not "nothing to import"; two objects of one connection read at once against `perSecond: 5` are refused: `known gap:`, the pace holds for one object, the rule for TIMPVW is one at a time
- H9 secrets: both kinds of token and the client secret written by the vendor into names, cells, offsets, headers and error bodies, for both entries: in no page, code, detail, log line, call record, audit row or cursor. Every faulted answer must still be JSON and be read, else the test proves nothing. The ends: in a name or cell `[secret]` stands there; in an id of a base or table `bad_answer`, or counted; in an offset `[secret]` passes the pattern, is sent back and refused, so the read is `cursor_expired`, not whole; in an error body only the code. In `\u` escapes `bad_answer` (repaired in TIMPVAS04a). Known and not ours: base64 or pieces (docs/THREAT_MODEL.md, "Known limits")
- H12 only reading, for both entries: no input builds anything but a GET, and no query name but `offset`, `pageSize`, `returnFieldsByFieldId`
- H14 text of the customer: no name of a base, table, field, person or file in a cursor of `objects` or `files`, after every page (the cursor of `read` is the vendor's own text, unchanged: a known limit, not a finding): as it is, percent-encoded, in `\u` escapes, base64 and base64url

## Done when

- the report has `## Looked at` with the rows H1 to H9, H12 and H14, `## Findings` (severity, repair, test), `Known limits:` and the line `Open at high: 0`
- airtable-harden.test.ts and all tests under packages/server/test/intake/sources and packages/server/test/connectors pass; the figures of the source stay at 0
- the three phases pass; last the full run of the gate note

## Out of scope

New columns or features; the live service; the runner.
