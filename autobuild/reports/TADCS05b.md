STATUS: DONE

# TADCS05b · The answers of Google and Microsoft

The recorded answers of all five wires are now read by `answers.test.ts`. The expected states of the 43 `answer*` and `error*`
fixtures of Google (25) and Microsoft (18) were written from Q41.1716 before the test was run, and all held on the first run, so
`answers.ts` is unchanged.

## Done when

- Every fixture of the two folders is named in `answers-expected.json`, and one without an entry fails: the per-fixture test
  compares with `expected[id]`, and `has an entry for every fixture and no other` compares both lists, now over all five folders.
  `node autobuild/steps/tadc-checks.mjs tests packages/server/test/advertising/results/answers.test.ts` -> `Tests 128 passed (128)`,
  `tadc-checks tests: ok`.
- Every code the two wires refuse with by themselves is known to the table: test `knows every code with which the wires of Google
  and Microsoft refuse a result` reads the codes from both `src/results.ts` (7 and 8) and shows each is read as the wire's own
  refusal (not an attempt). None was missing. Same run.
- `node autobuild/steps/tadc-checks.mjs scope TADCS05b` -> `tadc-checks scope: ok`.
- `node autobuild/steps/tadc-checks.mjs needs tadg tadb` -> red, the known case of the brief's "State", output as it is:

      tadc-checks needs: FAILED
      - packages/ads-wire-google/src/index.ts is not in origin/main: TADG is not merged, or uses another name (TADCS01)
      - packages/ads-wire-microsoft/src/index.ts is not in origin/main: TADB is not merged, or uses another name (TADCS01)

- `node tools/verify.mjs --only typecheck` -> `verify: ok`, exit 0; `--only lint` -> `verify: ok`, exit 0; `--only check` ->
  `check ok: ...`, `verify: ok`, exit 0.
- `node autobuild/steps/tadc-checks.mjs names` printed: `docs/DECISIONS.md has no section "TADC: names that differ from the spec"
  yet: TADCS01 writes it`.

Also added: tests for `answer-terms`, `answer-error-without-index` and `error-fault-for-all`, never in question and in question,
with a click id and with hashes only.

Rule 14: nothing searched: the step only adds tests for the track's own decision table. Used what is there: the recorded fixtures
of the two wires and the existing test helpers. Nothing copied.

Provides: no new exports; `readAnswer` in `advertising/results/answers.ts` is unchanged.

Deviations: none. The test's reader takes the Google fixtures' expected output from `answer` and Microsoft's from `result`, and
says a Microsoft row may go twice only when it has a `msclkid` (Q41.1717). The refusals the two wires make in `build`
(`too_many`, a bad goal name and the like) concern the whole request and are not in the per-result list (DECISIONS line).

After the review: `answers.ts` did change (Google's 409 `ABORTED` waits and is sent again instead of ending the result); see
`autobuild/reports/TADCS05b.review.md`.

Verify: exit 0 in 1741 s (1681 test files, 70215 tests)
