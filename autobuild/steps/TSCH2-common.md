# TSCH2: what every step shares

Read this beside your brief. Where the two disagree, your brief wins.

## The full verify (the T12G arrangement, `autobuild/COORDINATION.md` section 7)

`pnpm verify` takes 1,000 to 1,400 s on this machine, longer than its limit of 1,000 s, so the gate of a build, integrate or
harden step does not run it. The gate runs the step's own checks, `node tools/verify.mjs --only typecheck`, `--only lint`
and `--only check`, and reads one line of the builder's report. The builder runs the full `pnpm verify` once, to its end, when
the work is complete. Nothing else runs beside it: no test, check, build, server or browser (tests fail under load).

```
pg_ctlcluster 16 main start; mkdir -p .tmp; rm -f .tmp/tsch2-verify.log
nohup sh -c 's=$(date +%s); pnpm verify > .tmp/tsch2-verify.log 2>&1; c=$?; echo "TSCH2-EXIT $c in $(($(date +%s)-s)) s" >> .tmp/tsch2-verify.log' >/dev/null 2>&1 &
```

Then repeat, with a tool timeout of 600,000 ms, until it prints `TSCH2-EXIT`:

```
timeout 580 sh -c 'until grep -q "^TSCH2-EXIT" .tmp/tsch2-verify.log; do sleep 5; done'; tail -n 12 .tmp/tsch2-verify.log
```

- **Exit 0:** the report gets the line `Verify: exit 0 in <s> s`, alone on its line, and below it the number of test files and
  tests. The line is written only after a full run that ended with exit 0, without exception. A run over 1,000 s counts;
  add one line on its time to `autobuild/FINDINGS.md`. Change no code after that run; if you must, run it again.
- **A test of this track, a test of code the step changed, typecheck, lint or check fails:** repair the cause and run again.
- **Only tests outside the track fail:** when the run has ended, run each of those files alone. Write one line in
  `autobuild/FINDINGS.md` (below) and in your report, then make the full run again with the machine to itself. A test that is
  red twice is a real failure: find its cause. A red test is never closed over.
- No limit is raised, no test removed, loosened, skipped or given a retry or a timeout.

**Reviewers:** when you changed code or a test, run the full verify the same way after your last change and write the line
`Verify: exit 0 in <s> s` in your review report. When you changed nothing but your report, do not run it; say so.

## Running things at the same time

Checks that do not depend on each other may run at the same time: the `node tools/checks/*.mjs` checks, `pnpm check:licences`,
`check:imports`, `check:no-crm-code`, typecheck, lint. **Two database suites never share a test database at once.** One at a
time, each to its end: `pnpm test` (also of a single file of `packages/db`, `packages/server` or `packages/server-admin`), `pnpm
test:contract`, `pnpm db:migrate`, `pnpm kpi:k1`, `kpi:k2`, `kpi:k4`, `pnpm accept:run`, `pnpm verify`.

## Ids carry the track

Main and the other tracks count on; "the next free id" collides at the merge. This track takes:

- **Lines in `autobuild/FINDINGS.md`** (flakes, timings, things outside the track), added at the end:
  `- <date> (track TSCH2, finding TSCH2-<step>-<n>): <file>, "<test>", red in <n> of <m> full runs, passes alone. Cause: …`,
  e.g. `TSCH2-04-1` for the first of step TSCH2S04.
- **Entries of `docs/security/findings.json`**: `tools/checks/findings.mjs` accepts only `F-` and digits, and a track never
  changes a check. So the ids are the track's own migration block, which no other track may use: `F-3730`, then `F-3731` up
  to `F-3739`, the first one not yet in the file. The title starts with `TSCH2:`.
- **The `docs/HUMAN_TODO.md` item of an open finding** (`findings.mjs` accepts only `<n>.<n>`): `12.` and the finding's number,
  a line that starts `12.3730 (from <step>, track TSCH2) `; the finding's `reason` says `docs/HUMAN_TODO.md item 12.3730`.
- **Every other `docs/HUMAN_TODO.md` item**: `12.TSCH2-<n>` (TSCH2S02 writes `12.TSCH2-1`, TSCH2S03 `12.TSCH2-2`), in section 12.
- **KPI ids**: `TSCH2-KS3` (AI booking) and `TSCH2-KS4` (calendars), the design's KS3 and KS4 with the track's id, and
  `TSCH2-KS5` (booking callers, order 14); the test
  titles carry them.

## Rules of the hosted app and of the branch

- **Nothing this track adds may stop a hosted app from starting** when a variable is missing. No start-up check, no read of a
  variable when a module loads that throws. Without the `OAUTH_GOOGLE_*` or `OAUTH_MICROSOFT_*` pair everything starts and
  runs as before, and a sign-in is refused with TOAU's code `oauth_not_configured`.
- **Main is not merged again during the build.** Fetching `origin/main` to compare is fine; merging, rebasing or pulling it is not.
- Audit and event rows: code outside `packages/db` writes them only through `commitChange` and never names `tenant.audit_log`,
  `tenant.outbox` or their dated twins `tenant.audit_log_v2`, `tenant.outbox_v2` (`pnpm check:log-tables`). A test that looks
  for something in them reads both tables of each pair: `AUDIT_LOG_SOURCE` and `OUTBOX_SOURCE` of `@erp/db`.

## For every reviewer: how to read the diff

The step's commit also holds the builder's report, so the diff command you were given prints it. Add the path filter
`-- . ':!autobuild'` to every `git diff`, `git show` and `git log -p` until your own findings are written down. Open the report after
that.

## Before the full verify

Print the gate's own list for your step and run its quick commands (greps, `test`, `tools/checks/*`) before you start the full
`pnpm verify`. One of them once failed on a missing word and cost a second full run:
`node -e 'for (const c of require("./autobuild/plan.json").steps.find((s) => s.id === "<your step>").checks) console.log(c.cmd ?? c)'`.
