# TIMPVDS05 · Acceptance and documents

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named
under "Done when", none failed, skipped or todo, a type check of the step's test file (the repository's typecheck leaves
tests out, so run the gate's `tsc` line too), and the three phases, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.

When all of that passes, run the full verify **once, last, in the background, to its end**, alone. It takes 20 to 40
minutes here; the gate cannot run it, so it reads the result:

```
mkdir -p .tmp && git hash-object packages/server/src/connectors/types/index.ts packages/server/src/connectors/types/monday.ts packages/config/src/features.ts packages/i18n/locales/en.json packages/i18n/locales/ar-XB.json packages/api-contract/test/contract.test.ts packages/server/test/connectors/registry.test.ts > .tmp/mo-verify-TIMPVDS05.sha
pnpm exec tsx tools/db/prune-test-tenants.mjs --all
taskset -c 0-2 pnpm verify
```

Then `cp .tmp/verify/vitest.json .tmp/mo-verify-TIMPVDS05.json` and write `Verify: exit 0 in <s> s` at the start of a line of
your report, only if that was its exit code. The gate checks the copy: at least 63,000 tests, none failed, `monday-harden.test.ts` in it,
begun after the first line above and after the last commit of the step before, and the shared files unchanged since. If only
tests outside the track fail, by time or load, repeat the last two commands **once** and name those tests and both runs in the
report. A second failure is reported, not repeated. Raise no limit and change no other test for it. Stop what you started.

**Reviewer.** Read each sentence of the documents against the code, and the live test (it prints no name, id or token, and makes no request without its variable).
Rerun no suite, no K6 and no full verify; after a change to a document only `node tools/verify.mjs --only check`.

Write the live test, the readings and the documents first; the full verify is the last thing. The suite `verify` of `pnpm accept:run` that autobuild/SPEC.md names is not used: it stops at 1,000 s and no limit is raised.
Never start `pnpm accept:run` without `--only`: it then runs every suite for hours.

## Outcome

The finished track is measured, every acceptance command passes, the live check exists and is skipped, and someone who did not build this can switch it on and knows what was never tried against monday.com.
**monday.com's terms are unread.** No request to `api.monday.com` (its schema file included), no account, no key. Its public documentation may be read.

## Read

- autobuild/SPEC.md Q40.292 and its table of KPIs; autobuild/reports/TIMPVDS01.md to TIMPVDS04.md with their reviews; docs/DECISIONS.md section "Final build, track TIMPVD"
- packages/server/src/connectors/types/monday.ts and packages/server/src/intake/sources/monday.ts: the code wins over a report
- packages/server/test/live/intake-pipedrive.live.test.ts (the pattern)
- autobuild/VENDOR_TERMS.md: the clauses of monday.com's terms with page and date, and a ready-made entry at its end
- docs/HUMAN_TODO.md section "Connected platforms: Pipedrive (track TIMPV1)" and item 12.TIMP-1; docs/ARCHITECTURE.md section "Reading from a connected platform (track TIMPV1)"; docs/BUILD_REPORT.md section "Final build, track TIMPV1"; docs/KPI_LOG.md last rows

## Owns

- packages/server/test/live/intake-monday.live.test.ts (new); after `INTAKE_PIPEDRIVE_TOKEN` in .env.example a comment and `INTAKE_MONDAY_TOKEN=`
- added lines in docs/ARCHITECTURE.md, docs/BUILD_REPORT.md, docs/HUMAN_TODO.md, docs/HOWTO.md (one row), docs/KPI_LOG.md, `- TIMPVDS05:` in docs/DECISIONS.md
- docs/acceptance/suites.json and autobuild/kpi.json as the commands write them

## Do not change

Any file under a `src` folder, any other test, any line of another track. **autobuild/UI_DEFERRED.md gets no row**, although autobuild/SPEC.md says so: autobuild/CHAIN_D.md difference 5 is later and wins. A failing command is reported, not worked around.

## Interfaces

**Live test** `live intake-monday`: skipped with one line on stderr without `INTAKE_MONDAY_TOKEN`; its head says it must not be run before the terms are answered. **Nobody runs it with a token in this track.** It reads through the real runner and prints counts, codes and lengths only:
the account, the boards by kind, the fields and two pages of each of the first boards, subitems against `subitems_ids`, the users, and what "Not confirmed" of TIMPVDS01 lists as far as reading can settle it: among them a page of 500 and then 100 with one cursor, the length of a cursor, and whether boards of 100 a page are given.

**Commands**, each quoted in the report with exit code and time: `env -u INTAKE_MONDAY_TOKEN pnpm test:live intake-monday`; `pnpm test packages/server/test/intake/sources`; if `git rev-parse --is-shallow-repository` says `true`, `git fetch --unshallow origin`;
`pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`; `K6_STEP=TIMPVDS05 pnpm kpi:k6 --gate` **once**; the three phases; last `pnpm verify` as above.

**Readings** in docs/KPI_LOG.md, step TIMPVDS05, one row each: KIMP20, KIMP21, KIMP22 with the figures of .tmp/intake-sources/monday.json and the words "fake only: monday.com was not called"; K6 writes its own. K6 is compared with `git show $(git merge-base origin/main HEAD):autobuild/kpi.json`:
state the difference of the shell in kB and where it comes from (catalog texts and a feature key); the p95 of one run is held to its limit only.

**Documents**

- ARCHITECTURE `## Reading from monday.com (track TIMPVD)`: point to the section of TIMPV1 and do not repeat it. The closed set of documents, the operations, how a board, its subitems and a multi-level board become objects, the cursor and its 60 minutes, how lists by page number are guarded, why changes are `full`, each notice and code, the calls a read takes, the known limits
- HOWTO, table "Commands": one row after `pnpm test:live intake-pipedrive`
- HUMAN_TODO `## Connected platforms: monday.com (track TIMPVD)`, each with a `Confirm:` line:
  TIMPVD-1 (owner, first line of the section) the terms: the clause of monday.com's developer terms that matters most, **word for word**, with its page address and the date it was read, taken from the entry at the end of autobuild/VENDOR_TERMS.md; then the question and
  12.TIMP-1: until a yes no account, no token, no live check, key off. Quote only what that file marks as read on the vendor's page; if it has no such clause, say that and name the page the owner must open. Give no legal opinion;
  TIMPVD-2 (after a yes) a test account with the data of section 6 of the vendor note, and one in the EU, since one address for every region is to be shown;
  TIMPVD-3 the live check, `pnpm test:live intake-monday` with `INTAKE_MONDAY_TOKEN`, never in the repository; the token can write, so regenerate it afterwards, which ends the old one;
  TIMPVD-4 every point of "Not confirmed", and each page that would not open, by address;
  TIMPVD-5 before the key is granted to a customer: TIMPVH is in `main` (until then a workflow step can call an `import_*` operation), and the `API-Version` constant is one the vendor still serves, with the day it leaves "current"
- BUILD_REPORT `## Final build, track TIMPVD`: the steps and their results, the four readings, the commands, `Not verified` (nothing was checked against monday.com), `Screens owed` (the platform in the picker, the field for its token with where to find it, its list of boards with counts and calls, the words for each notice and for "read again from the start"), `Deploy: nothing`, `Frozen clauses changed: none`

## Done when

- the live test runs without its variable, makes no request and exits 0; .env.example has the empty line
- docs/KPI_LOG.md has the four rows; all commands above exit 0
- the five documents have their sections; every sentence agrees with the code; no line of another track is changed; nothing is given as checked against monday.com
- the report has `## Screens owed` with the same list, and the line `Verify: exit 0 in <s> s` of the last full run

## Out of scope

A live call; code; docs/THREAT_MODEL.md; any screen.
