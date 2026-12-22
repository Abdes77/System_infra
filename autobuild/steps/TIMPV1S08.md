# TIMPV1S08 · Harden: ways out of the connection, the host and the read operations

## Gate note (chain C, differences 5 and 8)

The gate runs the step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint` and
`--only check`. It asks for proof of one full `pnpm verify` (about 1,150 to 1,370 s here):

- Run it **once, last**, in the background, after everything else passes (`pg_ctlcluster 16 main start`
  first). Run it again only if a file changed after it. A failing test is not `exit 0`.
- Right after it ends: `cp .tmp/verify/vitest.json .tmp/timpv1-verify-TIMPV1S08.json`. The gate reads the
  copy: no failed test, and a passing entry for `packages/server/test/intake/sources/harden.test.ts`.
- Write `Verify: exit 0 in <s> s` at the start of a line of your report, with the file and test counts.
- One known failure is not this track's: `packages/server/test/limits/import-start.test.ts` can fail 9 of 9
  with 404 on a new database (chain B's pull request 103 repairs it). Never repair, change or skip it. If it
  is the **only** failing file, write the true exit code instead, exactly
  `Verify: exit <code> in <s> s, only packages/server/test/limits/import-start.test.ts failed`; the gate
  accepts that line when the copy agrees, and never `exit 0` beside a failure.
- If only test files outside this track fail, run those files alone. If they pass, run the full verify once
  more and name both runs in the report. The gate still wants a clean copy, or the known failure alone.
- **Reviewer:** no change, no full run. A change only under `packages/server/src/intake/sources` or
  `packages/server/test/intake/sources`: the step's tests and the three `--only` phases. A change to
  `call.ts`, `connectors/types`, features.ts, the catalogs, `registry.test.ts` or `oauth-fake.ts`: a new full
  run, with a new copy and a new line in the step's report.
- This machine is slow and tests outside the track fail under load: run the full verify alone, as
  `taskset -c 0-2 pnpm verify` (same tests, same limits), on a fresh `erp_test` when it is above 300 MB (drop it,
  `pnpm db:setup`, `pnpm db:migrate --target test`, `--target split`). A test that fails now and then is named in
  the report as a finding, with its file and words, never retried until green.
- Leave no vitest or verify process running that you started.

## Outcome

You did not build this code. Read it as someone who wants another customer's data, the token, or a
worker that never stops, and as a vendor whose answers are wrong. What you find is repaired here with a
test each. A second agent, who saw neither the build nor this step, reviews the result.

The spec (`autobuild/SPEC.md`) and design section 4 are extended by the lines V1 to V11 of
`docs/design/part-40-sources-review.md`, section 1. Where they differ, the V line wins. Your report has
a table with one row per V line this step carries: `| V1 | where it is, and the test that proves it |`.

## Read

- docs/design/part-40-sources.md sections 3 (S1, S5, S6, S11), 4 and 5; docs/design/part-40-sources-review.md
  sections 1 and 2 (findings 1 to 4, 15, 16)
- packages/server/src/intake/sources/ (all files); packages/server/src/connectors/types/pipedrive.ts, call.ts,
  registry.ts, oauth/refresh.ts; packages/server/test/intake/sources/ (all files)
- the lines `Kit changes:`, `Runner changes:` and `Deviations:` of autobuild/reports/TIMPV1S03.md to S06.md, and
  autobuild/reports/TIMPV1S07a.md if it exists (S07 may have been left out)

## Owns

- packages/server/src/intake/sources/** except table.ts; connectors/types/pipedrive.ts
- packages/server/test/intake/sources/** (new `harden.test.ts`); a new attack that every source
  should meet goes into a new file `cases-extra.ts` (`EXTRA_CASES`, the shape of `cases.ts`), which
  `sourceCases` then also runs, each with a breaker
- docs/DECISIONS.md: `- TIMPV1S08:` lines

## Do not change

`registry.ts`, `registry.test.ts` and everything outside the track (protected). `cases.ts` is frozen (the gate compares it with S03's
commit). In `call.ts` only the word
`'import'` is this track's. No case, breaker or assertion is removed or loosened. If a hole can only be closed
in a file you may not touch, write it into the report for the chain session, with a proposal.

## What to try; one table row each in the report, `| A1 | tried | result | test |`

- **A1** another tenant's connection id; a connection swapped for one of another connector, disabled or removed
  between two slices (V5)
- **A2** `ctx.call` with an operation not listed, not `import_*`, or of another connector; a source that keeps
  `ctx` and calls after its page ended
- **A3** a cursor, object key, id, mark or parameter that holds a path, host, scheme, line break, encoded
  slash or `{{secret:token}}`; a saved state changed by hand (sizes below 1, wrong types)
- **A4** every `import_*` with generated inputs: only GET, only the fixed host, only the known paths
- **A5** the token in a page, notice, account label, code, thrown error, log line, call record or audit row,
  in the forms the gate cleans. The vendor could also send it back split, or in another encoding such as
  base64, and the gate does not clean that: try it, and write it plainly under `Known limits:` in the report,
  for the threat model (S10) and the chain session. It is not repaired here
- **A6** never ends: endless new cursors with and without rows, two cursors in turn, `waitMs` for ever,
  `too_large` at every size, an offset that does not move
- **A7** time (V4): a slow token refresh, a hang in the second call of a page, `onPage` that takes long; no page
  starts that cannot end by 15 s
- **A8** broken answers (V2, V3): deep nesting, wrong types in every place, rows without an id, 10,000 columns,
  very long cells, prototype keys such as `__proto__`
- **A9** lost or doubled rows: rows deleted or added between pages in every list read by offset (V9), the
  change from the normal to the archived list, the lines of deals across pages, equal ids in both lists
- **A10** the feature or `connectors.core` switched off in the middle of a read
- **A11** the kit itself: read every breaker and case once; would the case fail for the reason it names?
- **A12** V1 to V11: each line of the review met in the code, not only in a report
- **A13** S07: are its measurements honest (what is sampled, when, and what is left out)? Read every line of
  its `Runner changes:` and the diff behind it. If S07 was left out, say so and what is therefore not known

## Done when

- the report has `## Looked at` (files, and rows A1 to A13), `## Findings` (how serious, repaired where, which
  test; or "none"), `Known limits:` and the line `Open at high: 0`
- `harden.test.ts` has describes whose names hold "connection", "host", "read operations" and "never ends";
  every finding has a test that failed before the repair (say how you saw it fail)
- V1 to V11: one report row each, with the test that proves it
- `pnpm test packages/server/test/intake/sources packages/server/test/connectors` passes; the KIMP figures of both
  sources still hold; `cases.ts` is S03's
- the decisions lines are written
- the three `--only` phases exit 0; last, one full `pnpm verify` as in the gate note

## Out of scope

The known gap that a workflow step may call `import_page` (TIMPVH closes it; S10 writes it into the threat
model). The right to start a read (TIMPVW). New features. Documents (S10).
