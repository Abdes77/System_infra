# TEVLS04c · Reports: Markdown and static HTML report files; the how-to example as a test

## Outcome

A finished run can be read by a person: a short Markdown summary (for a pull request or a log)
and one self-contained static HTML file (inline styles, no script, no external URL) with the
verdict, the scores per criterion and per scenario, the comparison with the baseline, the errors
and each conversation's transcript with its check results and the judge's reasons. Both are files
written to the folder the caller names; nothing serves them: no route, no screen, no app page
(owner rule 16; spec "Decisions taken by default"). Report text is English developer output like
the source's, not product text, so it does not come from the i18n catalog; write one line in
`docs/DECISIONS.md` saying so (`- TEVLS04c: …`), and a second line "reuse existing escapeHtml of
@erp/print/html instead of port" of the source's `esc`.

Port, source → target (`SRC` = `packages/evals/src` of the port source; targets under
`packages/ai-evals/`):

- `SRC/report/markdown.ts` → `src/report/markdown.ts`: `renderSummaryMarkdown({ result, comparison,
  verdict, rubric })`.
- `SRC/report/html.ts` → `src/report/html.ts`: `renderReport({ result, comparison, verdict, rubric })`,
  escaping every value with `escapeHtml` from `@erp/print/html` (allowed for this package by
  TEVLS01; do not write an escaper). Labels come from the scenario ids and the suite, persona and
  profile titles in the run, never from the source's businesses, personas or profiles. Logical CSS
  only (`margin-inline-start`, `padding-inline-end`, `text-align: start`, `inset-inline-start`;
  never `left` or `right`): `pnpm check:logical-css` does not scan CSS inside a `.ts` string, so the
  gate greps `src/report/html.ts` for `(margin|padding|border)-(left|right)`,
  `text-align: left|right`, a bare `left:`/`right:`, `<script` and `http(s)://`.
- `src/report/write.ts` (new): `writeReports(dir, input, { task, date })` writes
  `<dir>/<YYYY-MM-DD>-<task>.md` and `.html` next to TEVLS04's JSON files.
- Tests: `SRC/report/report.test.ts` → `test/report.test.ts`: keep every case not about the source's
  fixtures; add that a transcript line with `<script>` and `"` is escaped, that the rendered HTML has
  no `<script`, no `http` URL and none of the physical-direction patterns above, and that a stand-in
  run's report carries the stand-in notice and no score.
- `test/howto-example.test.ts` (new): the end-to-end example `docs/HOWTO.md` will quote (TEVLS07),
  at most about 30 lines, using only the public exports of `@erp/ai-evals` and
  `@erp/ai-evals/testing`: a tiny world → `buildMatrix` → `runSuite` with the stand-ins and a
  scripted bot → `writeRunFiles` and `writeReports` into a temporary folder → `decideVerdict`; mark
  the example with `// howto:start` and `// howto:end` comments.

Each ported file gets a `THIRD_PARTY.md` row (source URL and branch, commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1`, licence "owner's own code", changes).

## Port source

Clone at `/tmp/claude-0/s/638823647961/scratchpad/cs` (`git -C <dir> rev-parse HEAD` must print
`5e75fe36b576617e6b0c1c77781239d5c18196c1`; if missing: `git clone --depth 50 --branch claude/autobuild https://github.com/Abdes77/customer-support <scratch>/cs`
and check out that commit, or `gh api repos/Abdes77/customer-support/contents/<path>?ref=<commit>`).

## Read

- `packages/ai-evals/src/index.ts`; `src/run/{rows,runner,summary,verdict,baseline,files}.ts` (types);
  `src/grade/types.ts`; `src/testing/rows.ts`; `packages/print/src/html/escape.ts`
- `SRC/report/markdown.ts`, `SRC/report/html.ts`, `SRC/report/report.test.ts`

## Owns

- `packages/ai-evals/src/report/**`, `packages/ai-evals/test/{report,howto-example}.test.ts`;
  additive exports in `src/index.ts`; two `docs/DECISIONS.md` lines; `THIRD_PARTY.md` rows

## Do not change

- `packages/ai-evals/src/ports.ts`, `src/run/**`, `test/suite.test.ts`, `test/baseline.test.ts`
  (the reports read the run, they do not change it); `packages/print/**`, `packages/server/**`,
  `vitest.config.ts`, frozen contract files, `e2e/**`.

## Done when

While working, run `pnpm --filter @erp/ai-evals typecheck` and the two test files; run
`pnpm verify` once, last.

- `pnpm verify` exits 0
- `pnpm test packages/ai-evals/test/report.test.ts packages/ai-evals/test/howto-example.test.ts` passes
- the gate's grep over `packages/ai-evals/src/report/html.ts` (physical directions, `<script`,
  `http(s)://`) finds nothing
- `grep -rn "function esc\b\|&amp;" packages/ai-evals/src` prints nothing (no own escaper)
- `THIRD_PARTY.md` has rows for `src/report/markdown.ts`, `src/report/html.ts` and the test

## Out of scope

- Any screen, route or served page (`autobuild/UI_DEFERRED.md` gets nothing: the spec lists no
  screen). This step does not touch tenant isolation, sign-in or permissions.
