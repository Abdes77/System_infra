# TADHS16b · Second look at what the last reviewer changed

## Outcome

The reviewer of TADHS16 reads the whole track last and may change sign-in, credential or isolation code. A fresh agent that
saw none of it reads only those changes. When there are none, this step ends at once.

## Read

- `git log --format='%h %s' --grep='^TADHS16: '`: the older commit is the build, the newer (`TADHS16: review`) the review. Then
  `git diff <build> <review> -- . ':!autobuild'`. **Empty, or no review commit: write the report below and stop.**
- `autobuild/reports/TADHS16.review.md`; for each changed file only the code around the change, and of autobuild/SPEC.md only
  the requirement it touches

## Owns

- The files of that diff, to repair a mistake the review brought in, with its test; your report
- docs/DECISIONS.md: one line per choice, `- TADHS16b: <choice and why>`, at the very end under `## Final build, track TADH`
  (add the heading if missing); older lines are not touched

## Do not change

- Everything else.
- oauth-golden.json, oauth-golden.test.ts and body-limit.test.ts in packages/server/test/connectors/, and
  packages/egress/test/body-limit.test.ts (TADHS02): the specification of "nothing changed".

## The contract

For each hunk one line in the report: file, what it changes, right or wrong, and the test that proves it. Look for: a check
that became wider; a test that asserts less; a value that can reach a log or an answer; an order of checks that changed; a
migration edited without a rebuilt database. Repair only what is wrong. The report has the line `Verdict:` followed by
`nothing changed`, `all hunks right` or `repaired: <files>`.

No full `pnpm verify` here: TADHS17 runs it next. (This step's independent look was owed to Fable and runs on Opus at high.)

## Done when

- the report has a verdict per hunk and the line `Verdict:`
- when you changed something: `pnpm test` for the folders of the changed files passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0 (the gate runs them; you only when you changed
  something)

## Out of scope

- Another review of the whole track.
