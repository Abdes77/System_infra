# TIMPV1S10a · Documents

## Gate note

This step changes documents only. The gate runs its document checks and `node tools/verify.mjs --only check`.
It neither runs nor asks for a full `pnpm verify`.

## Take over first (why this step replaces TIMPV1S10)

TIMPV1S10 wrote every document and stopped, because one check of its plan was out of date: it did not know
that TIMPV1S05a had to add the one feature key to `packages/api-contract/test/contract.test.ts`,
`packages/server/src/testing.ts` and `packages/server/test/billing/support.ts`. The check now allows these three,
and a second one (from TIMPV1S05a) holds them to the one key. You may not touch them.

The work is kept: `git apply autobuild/failed/TIMPV1S10.patch` puts it back; if its lines in `docs/DECISIONS.md` are
there already, leave that file out (`--exclude=docs/DECISIONS.md`) and look that no line is there twice. The old
report is `autobuild/failed/TIMPV1S10.blocked-report.md`: carry what still holds into yours. Read the documents once
against this brief, repair what is wrong, name this step TIMPV1S10a where they name the step (`TIMPV1S10` may
stay as part of that name), run all checks, and report. BUILD_REPORT says in one line that S05, S07, S09 and S10
were replaced by S05a, S07a, S09a and S10a, with S06b added, and why.

## Outcome

The next builder, the owner and a reviewer find what they need in the shared documents. The reviewer reads
each text against the code, not against the reports alone.

The spec (`autobuild/SPEC.md`) and design section 4 are extended by the lines V1 to V11 of
`docs/design/part-40-sources-review.md`, section 1. Where they differ, the V line wins. Your report has
a table with one row per V line this step carries: `| V1 | where it is, and the test that proves it |`.
Say in the architecture section what holds in the code for each of them.

## Read

- autobuild/SPEC.md (Q40.210, "What changes for people using the app", "Screens for later");
  docs/design/part-40-sources.md sections 3, 7.1, 8 ("Screens for later") and 10
- autobuild/reports/TIMPV1S01.md to S09a.md, with the review reports
- packages/server/src/intake/sources/define.ts, run.ts, wait.ts, pipedrive.ts; connectors/types/pipedrive.ts
- docs/HOWTO.md "Add a connector" and "Commands"; docs/ARCHITECTURE.md "OAuth connections (track TOAU)"; the
  last section of docs/BUILD_REPORT.md and of docs/HUMAN_TODO.md; the last rows of docs/KPI_LOG.md

## Owns

Added sections or lines only (rule 4 of `autobuild/CHAIN.md`); only the two wrong points of docs/HOWTO.md change:

- **docs/ARCHITECTURE.md**, new last section `## Reading from a connected platform (track TIMPV1)`: files in
  `packages/server/src/intake/sources/`, the way of one page, `defineIntakeSource`, `openSource`, `askSource`,
  `readPage`, `readSlice`, `nextWait`, `ReadState`, all codes (with `cursor_expired`, `too_many_rows`), the limits, the
  feature `intake.pipedrive`, what TIMPVW and TIMPVH add.
- **docs/HOWTO.md**: a new section `## Add a source to read from` (connector file with `import_*` operations, the
  source with `defineIntakeSource`, the fake, `sourceCases`, the lines in the shared lists and in `KEYS` and
  `KEYS_WITH_OAUTH`, `pnpm i18n:test-language`, the test folder packages/server/test/intake/sources, the terms
  question first; `pipedrive` as the example). In "Add a connector": point 4 names
  `packages/i18n/locales/en.json` and `pnpm i18n:test-language`; point 5 names `@erp/egress/testing`. One row in
  "Commands" for `pnpm test:live intake-pipedrive`.
- **docs/THREAT_MODEL.md**, new last section `## Data from a connected platform (track TIMPV1)`: what a source can
  reach (`callConnector`, `import_*` only), the token with write rights, hostile answers and the cursor, reads
  that never end; every known limit of S08's report, plainly, first of all that a vendor could send the token
  back split or in another encoding (base64) and the gate would not clean it; the gap that a workflow step
  may call an `import_*` operation until TIMPVH; that TIMPVW must check the person's right.
- **docs/HUMAN_TODO.md**, new last section `## Connected platforms: Pipedrive (track TIMPV1)`. **First line: the
  terms.** Someone must read Pipedrive's terms in full, or have a lawyer do it, on the question whether a
  competing product may read a customer's data at that customer's request. Until this is ticked: no account,
  no app, no live check, and `intake.pipedrive` stays off. Only then a test account with sample data, its token as
  `INTAKE_PIPEDRIVE_TOKEN`, `pnpm test:live intake-pipedrive`, and the facts to check live (S01's "Not confirmed").
- **autobuild/UI_DEFERRED.md** (this brief names it): rows `| TIMPV1 | TIMPV1S10a | … | … |`, at least four: the
  platform picker, the token field, the objects with counts and a choice, the progress with the reason for a
  wait. Procedures: "TIMPS's and TIMPVW's, not built yet".
- **docs/BUILD_REPORT.md**, new last section `## Final build, track TIMPV1`: what was built, a table of the steps S01
  to S10 with their status, commands and results (`pnpm verify`: the full run of S09, with its true exit code,
  time and counts; `pnpm kpi:k6 --gate`; `pnpm test:e2e` "run at the track's closing"), KIMP20 to KIMP22 and K6 with
  target, reading and verdict, K1 and K2, `Not verified` (no live answer of Pipedrive was ever seen; the daily
  budget cannot be read; what S07 or S08 left open), `Frozen clauses changed: none`, `Deploy: nothing`.
- **docs/DECISIONS.md**: in the track's section one line per decision S1 to S12, `- TIMPV1S10a (S1): …`, saying what
  holds in the code now.

## Do not change

All code and tests, docs/KPI_LOG.md, .env.example and every other document (protected).

## Done when

- each section above exists once, with the words the gate looks for (the names in this brief); the terms line
  is the first in its section
- docs/DECISIONS.md has a line for each of S1 to S12
- no line was removed from a shared document, but for points 4 and 5 of docs/HOWTO.md
- no file outside the track changed since `main`, and none was deleted
- `node tools/verify.mjs --only check` exits 0

## Out of scope

Closing the track. New measurements. Repairs of code: a text that cannot be true because the code is wrong
is `STATUS: BLOCKED` with the evidence.
