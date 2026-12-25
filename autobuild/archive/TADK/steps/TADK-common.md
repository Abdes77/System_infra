# Track TADK: what holds for every step

Read this once, right after your brief. It says how a step of this track is proven, reported and
reviewed. Line numbers of `autobuild/SPEC.md` and `docs/design/part-41.md` are exact.

## What the track is

`packages/ads` (`@erp/ads`) is pure arithmetic and data: the plan format, the difference between a
plan and what runs, the spending guard, the watchdog, and a simulated platform that proves them.
**It decides whether real money can be spent past a limit.** When a rule is unclear, take the
reading with the higher worst case (the stricter one), write it down, and go on. Where
`autobuild/SPEC.md` and the design differ, the spec wins (design section 11, point 20); the places are
marked **[stricter]**. Every exported shape of design 14.4 and 14.5 stays word for word.

## Never

- No screen, migration, procedure, job, feature key, server code or connection. No call to an
  advertising platform. A vendor's documentation may be read (WebFetch, WebSearch); what is taken
  from it names the page and the day.
- No other package, no app, no shared file your brief does not name. A need for more goes into
  the report, not into the code.
- No raised limit, no removed or loosened test, no skip, retry, `only` or timeout option.
- `src` has no Node built-in, no clock (`Date.now()`, `new Date()` without an argument), no
  `Math.random`, no `toLocale...`, no `export *`, no JSON import, and only TypeScript that Node can
  strip (no `enum`, `namespace`, parameter properties): the gate loads `src/index.ts` with plain
  `node`. Relative imports carry `.ts`. The words `deal`, `contact`, `company`, `companies` alone may
  not stand in `src` as identifier or string (`pnpm check:no-crm-code`).
- Do not edit `autobuild/steps/**`, `autobuild/SPEC.md` or `autobuild/specs/**`.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the checks need the database).
- `fc.assert` and `fc.check` of fast-check 5 give a promise: always `await` or `return` them. The gate looks.
- Tests of the package: `pnpm test packages/ads/` (with the slash). They run in happy-dom; a file
  that needs Node has `// @vitest-environment node` as its first line. Test files are type-checked.
- The three phases: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- **Time.** Measured alone, no test may take over 1.5 s (inside the full verify it runs beside
  everything else, under a 5 s limit), and the package's tests together stay within the seconds your
  gate names (`node autobuild/steps/tadk-checks.mjs time <seconds>`; 30 at the end of the track). It runs the package three times: every test
  must pass each time, the seconds are the median, because the machine alone varies by about 2 s. Split a
  long property into several tests with their own seeds, and into files when it is over 3 s: a file
  runs on one processor. Never fewer cases than the brief asks for.
  When the package is over its seconds, the older tests count too: any step may make a test file of an
  earlier step cheaper **with every case, seed, count and assertion as it was** (keep a formatter, build an
  input once, compare text before objects; the review of TADKS08 did it for the calendar), and names it with
  `Mended:`. The seconds are not raised. Three vitest workers run here, so a second of the budget is about
  three of one processor.
- **A command over 9 minutes** (the full verify, the heavy proofs): start it once in the background so
  that it writes its exit code at the end, then wait in single calls with a timeout of 600,000 ms:

      mkdir -p .tmp/tadk; rm -f .tmp/tadk/run.exit
      (<command> > .tmp/tadk/run.log 2>&1; echo $? > .tmp/tadk/run.exit) &
      for i in $(seq 110); do [ -f .tmp/tadk/run.exit ] && break; sleep 5; done; cat .tmp/tadk/run.exit; tail -n 20 .tmp/tadk/run.log

  Repeat the last line until the code is there. Do not look at the log in between: every look reads
  your whole context again. Never run two of them, or one beside any test run, at the same time.
  Leave nothing running when you report.

## The full verify

Run `pnpm verify` to its end when your work is finished. It takes 1,000 to 1,500 s here; that is no
failure, and the gate does not repeat it (`autobuild/CHAIN_C.md`, difference 8). **It has the machine to
itself**: `pgrep -fa 'vitest|tools/verify|worker.ts|playwright'` shows nothing before you start it, and you run
nothing beside it, because many tests have a limit of 5 s and fail when the processor is busy. Right after
it: `cp .tmp/verify/vitest.json .tmp/tadk/verify.json`.

**`Verify: exit 0` is written only after a full run that ended with exit 0. No step closes on a red run,
however far the failing test is from this track** (`autobuild/CHAIN_E.md`, difference 12). Change nothing
afterwards but the report, docs/DECISIONS.md and autobuild/FINDINGS.md.

On a second attempt: if you change any file other than those two, delete the old `Verify:` lines first
and run it again. If only the report or docs/DECISIONS.md was wrong, the earlier run stands; say so.

**A red test.** Is it yours (it is in `packages/ads`, or your change can reach it)? Repair the code.
If your step cannot reach it, in this order:

1. Run the failing file alone: `pnpm test <file>`. These are known to fail now and then in a full run and
   to pass alone (`autobuild/FINDINGS.md` has the detail):

   | Test file | What happens |
   | --- | --- |
   | `packages/server/test/isolation/print.test.ts`, `oauth.test.ts`, `inbox.test.ts` | 5 s limit under load; `inbox`: a random id |
   | `packages/server/test/isolation/access-scopes.test.ts` | `schedule_slot_unavailable` in its set-up (seen in the review of TADKS01) |
   | `packages/server/test/request-path/**` | under load; `route-limiter`: a run that crosses a clock minute |
   | `packages/server-admin/test/fleet/alert-rules.test.ts` | under load |
   | `tools/kpi/test/kpi.test.ts` | under load |
   | `packages/server/test/signup/signup-code.test.ts`, `inbox/ingest.test.ts` | once each |
   | `tools/db/prune-test-tenants.test.ts` | 120 s time-out on an `erp_test` grown by many runs |
   | `tools/seed/platform.test.ts`, `staff-roles.test.ts` | old rows of `erp_test` |

2. Write it down, known or not: a line at the end of autobuild/FINDINGS.md (you may add lines there),
   `- <day> (TADK, <step id>), **TADK-F<next free number>**: <file>, "<test>": <what it said>; red in <n> of <m>
   full runs; alone: <passes or fails>`, and in your report on one line
   `Outside failure: TADK-F<number>: <file>, <test>, <runs>, <alone>`. A file that has a TADK finding already
   gets its new runs added to that line.
3. **Run the full verify again**, with the machine to itself. After a second red run, or for the last two
   rows of the table, first build the local test databases again (local throwaway data only):

       for db in erp_test erp_test_platform erp_test_tenant erp_test_tenant_b; do
         runuser -u postgres -- psql -X -q -d postgres -c "drop database if exists $db with (force)"; done
       pnpm db:setup && pnpm db:migrate --target test && pnpm db:migrate --target split

4. Red three times in the same outside test: find out with
   `node autobuild/steps/tadk-checks.mjs base <test file>` whether it fails without this track too (it runs the
   file in a worktree of the commit the track is built on), add the answer to the finding, and report
   `STATUS: BLOCKED` with it: the track session decides and starts the step again. This does not close the
   step, and nobody writes the exit line for it.
5. No limit is raised, no test outside the track is changed, no run is repeated in a loop to hide a cause.

## A fixed case that is wrong

The cases in `packages/ads/test/fixtures/**/*.json` were worked out before the code. The code is made to
fit them. Only when you can show by hand, from the text of the spec, that a case is wrong: correct that
one case and its `why`, and name it (below). No case is ever removed.

## Mending an earlier step

If you find a mistake made by an earlier step in `packages/ads/src`, mend it as small as possible and add
a test that failed before. The same holds for the reference (`packages/ads/test/reference`), when the
spec's text shows by hand that it is wrong or a rule had to become stricter; make the fixed cases and
`src` agree with it. The runners in `test/run/` may be repaired, never made to skip or loosen a case: the
gate runs every case itself.
**Not when the file is under "Do not change" in your brief**: then leave it and write
`Found in an earlier step: <file>: <what>`. When you start, look for such lines
(`grep -h "Found in an earlier step" autobuild/reports/*.md docs/DECISIONS.md`) and mend what is still
open if your step may.

A money rule may only become **stricter**. If a rule must change so that the numbers of
`tadk-checks.mjs` (`spot`, `capabilities`) no longer hold, do not touch that script: write
`Plan changes needed: <which number, the new one, the arithmetic>`, and `STATUS: BLOCKED` if your own
gate cannot pass before the track session has changed it.

## Lines that must survive a second attempt

The report is deleted when a step is tried again; docs/DECISIONS.md is not. So write each of these
**at once, when you make the change**, as a line of docs/DECISIONS.md (`- <step id>: Mended: ...`) and at the
end also in your report. The gate looks for them in both.

- `Mended: <file>: <what was wrong>`
- `Fixture corrected: <kind>/<case name>: <the arithmetic and the Q41 rule>`
- `Reference corrected: <Q41 rule>: <arithmetic>`, when an answer of `test/reference` changes
- `Reference faster: <file>: <what>`, when an old file of `test/reference` changes for its speed alone. `mended` then plays the
  file of the last commit and yours against each other: every fixed case and some 4,000 generated inputs, all equal
- `Found in an earlier step: <file>: <what>`

On a second attempt first read `git diff HEAD --stat -- packages/ads` and docs/DECISIONS.md: the changes of
the attempt before are still in the tree and are yours now.

## docs/DECISIONS.md

New lines only at the end of **our section**, `## Final build, track TADK`: right after its last `- TADK` line and before
the next `## ` heading. (Not at the end of the file: other tracks' sections follow ours since the merges.) Each starts
`- <step id>: `. One line per choice the spec leaves open. Never change or move another line. Where a brief says "new
lines at the end", this place is meant.

## The report

`autobuild/reports/<step id>.md`. Line 1 is `STATUS: DONE`. Copy this form; the gate looks for the words
before each colon at the start of a line and for something behind them:

```
STATUS: DONE

Done when:
- <item>: <command>: <result>

Verify: exit 0
Verify time: 1211 s
Rule 14: <what existing code or package was looked for and used>
Settled details: <what you decided beyond the texts, or none>
<each further line your brief names, for example Provides: ...>
Mended: <...> (and the other lines above, if there are any)
Outside failure: <TADK-F1: ...> (only if there was one)
Deviations: none
Skipped: none
```

## For the reviewer

You did not see the work being made; judge it from the spec and the design, not from the report.
Besides your rules:

- Work out at least five results by hand from the spec's text and compare them with the code; name
  them in the review report.
- Read every `Mended:`, `Fixture corrected:` and `Reference corrected:` line of the build (report and
  docs/DECISIONS.md) and check it by hand. A wrong correction is put back.
- Large fixtures: read the diff without them (`git diff <base> <built> -- '*.ts' '*.mjs' '*.md'`) and print
  single cases with `node autobuild/steps/tadk-checks.mjs show <kind> <name>`; it hides the answer until
  you add `--expected`.
- **No full verify.** This replaces the sentence of your prompt about keeping `pnpm verify` passing: when
  you changed files only in `packages/ads`, run `pnpm test packages/ads/` and the three phases and write
  the line `Checks: exit 0`. Only in TADKS01, TADKS17B and TADKS18, or when you changed a file elsewhere
  (documents apart), run the full verify as above and write `Verify: exit 0`. If you changed nothing,
  write `No changes needed.` at the start of a line.
- **Run and try to break** (rule for every review since 24 December 2026). Run the step's own tests. Plant at least one
  fault of your own in the code the step wrote or mended, see a kept test fail, and take the fault out again (compare
  `git diff` before and after). A fault no kept test sees is a finding: write the test. Follow each new or changed function
  and type to **all** its callers and readers, in `src`, `src/simulate` and `test`.
- End the report with two lists: `Ran:` (each command with its result, the planted faults among them) and `Read:` (the files).
- **Where the brief says "Fable owed"**: this review would have run on Fable; it runs on Opus at high
  (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). Add one line at the end of
  `autobuild/FABLE_OWED.md` (the one file under `autobuild/` beside your report that you may change):
  `- TADK <step id>: <what the brief says Fable was to do> (was fable high, ran on opus high) — commits: <hash of the build commit>, and the review commit (git log --grep '^<step id>')`
