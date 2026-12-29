# TWEM: the full verify, and what reviewers run

## Builders: one full run

The gate does not run `pnpm verify`: it takes 1,150 to 1,900 s here. You run it **once**, when the work is complete, through the track's
script, which keeps its record. **Nothing else runs beside it**, no test, no build. It contains typecheck, lint and check.

```
nohup node autobuild/steps/twem-checks.mjs verify <step> > .tmp/twem-verify.out 2>&1 &
node autobuild/steps/twem-checks.mjs wait <step>      # tool timeout 600,000 ms; repeat until it prints the result
```

(`mkdir -p .tmp` first.) It ends with the lines your report needs. Three outcomes:

- **Green:** the line `Verify: exit 0`, alone on its line.
- **Only tests of others are red** (files this track did not change; what came with TINB2 is not the track's, the script knows): the script has run each of those files alone. Copy its lines
  (`Verify: outside red: <file> > <test> (alone: pass|fail)`) into the report and add for each test one line at the very end of `autobuild/FINDINGS.md`, allowed here in spite of builder rule 11:
  `- <date> (track TWEM, finding TWEM-<step number>-<n>): <file>, "<test>", red in 1 of 1 full runs, passes alone.` If it fails alone as well, the line says instead `fails alone. Not caused by the track: <why>`. **Then the
  step goes on; no second run** (owner, 18 December 2026, "Keep going"). If you find the track did cause it, it is yours to repair.
- **Anything else** (a test in a file of the track, typecheck, lint, check): repair, run again. No test, limit or check is loosened.

The gate compares the report with the record. Code changed after the run makes the record worthless, so change none. Known on 22 December 2026: the board's selftest
(`tools/autobuild/coord.test.ts`) can be red until pull request 115 is in `main`.

Before the report: write it to `.tmp/<step>.md`, run `node autobuild/steps/twem-checks.mjs report <step> .tmp/<step>.md`, then put it in its place as your last action.

## Reviewers

You did not see the work: judge the diff against the brief and `TWEM-wire.md`, not the builder's reasons. Run
`node autobuild/steps/twem-checks.mjs code <step>` and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. **This replaces "keep `pnpm verify` passing" of your
prompt:** no full `pnpm verify`. Look at each `outside red` line: is the test really none of the track's doing? You need not open `autobuild/plan.json`.
