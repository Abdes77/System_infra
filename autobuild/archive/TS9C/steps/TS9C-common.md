# TS9C: what every step shares

Track TS9C lets report pages and report exports use the stored totals of TS9B and the reporting copy of TS9A.

**Which text wins:** the code on this branch; then this file and your brief; then `autobuild/SPEC.md`; then
`docs/design/part-32.md`. The last two are older than the code. Say each new conflict you meet under `Deviations:`.

## 1. Working rules

- **Reading.** Read what your brief names and nothing else unless a real gap stays. Never open `docs/DECISIONS.md` (2 MB) or
  `docs/ARCHITECTURE.md` whole. `docs/DECISIONS.md` only gets lines at its very end, `- TS9CS<nn>: ...`, under the heading
  `## Final build, track TS9C` (add the heading when it is not there).
- **Database.** `pg_ctlcluster 16 main start` before any database command; `pnpm db:setup` is safe to repeat.
- **While working:** `pnpm test <file>`; `pnpm exec biome check --write <files>`.
- **Test names.** Where a brief lists a tag (`thenby-limit:`), the name of a test begins with it, colon included, and that test
  really proves the sentence beside it. The gate looks for the tags and runs the files. No `skip`, `only` or `todo`.
- **Reuse before writing** (builder rules 14 and 15 of `autobuild/RULES.md`). This repository usually has the piece already.
  The report line `Reused:` names each existing function you used instead of writing one; a second implementation of
  something that exists is a MUST finding of the review. For a generic piece (a file format, a protocol, a parser, a known
  algorithm) look first for an installed package, then the npm registry, then GitHub; only MIT, Apache-2.0, BSD, ISC, Unlicense or
  PostgreSQL code; a copied file gets its row in `THIRD_PARTY.md`; never copy from n8n or the projects of `docs/SPEC.md`
  section 4. No step of this track is known to need one, so no search is asked for unless your brief says so.
- **Nothing new on screen:** no page, block visual, layout or browser test. The screens of this track are in
  `autobuild/UI_DEFERRED.md` already; they were put off before rule 16 changed on 23 December 2026, so part 59 builds them.
- **No migration, no feature key, no variable a process needs to start.** Nothing you add may stop an app from starting.
- No record value, group key or bucket in a log line, an audit detail, an event or an error text. Ids and counts only.
- A frozen file (`packages/*/test/contract/**`, `docs/contracts/**`) changes only where your brief names it.

### The full verify (where the brief asks for the line `Verify: exit 0`)

The gate does not run `pnpm verify`: it takes 1,150 to 2,950 s here, over its 1,000 s limit, with every test passing. The
builder runs it once to its end when the work is complete. It contains typecheck, lint and check. Run nothing else beside it.

```
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup sh -c 'pnpm verify > .tmp/ts9c-verify.log 2>&1; echo "TS9C-EXIT $?" >> .tmp/ts9c-verify.log' >/dev/null 2>&1 &
```

Then repeat this, with a tool timeout of 600,000 ms, until it prints `TS9C-EXIT`:

```
timeout 580 sh -c 'until grep -q "^TS9C-EXIT" .tmp/ts9c-verify.log; do sleep 5; done'; tail -n 5 .tmp/ts9c-verify.log
```

- Exit 0: write the line `Verify: exit 0`, alone on its line. Only after a full run that ended with 0.
- A failure your change causes: repair it and run again. Never loosen, skip or delete a test, never raise a limit.
- Only tests your change cannot touch fail: run each alone after the run has ended. If it passes alone it was load: name it
  in the report, add one line at the end of `autobuild/FINDINGS.md` (`- <date> (track TS9C, finding TS9C-<nn>-<n>): <file>,
  "<test>", red in <n> of <m> full runs, passes alone.`) and run the full verify again with the machine to itself.
- No green run after four, or an outside test that fails alone too: `STATUS: BLOCKED`, with the tests and the runs.

### Reviewers

The gate passed the step's checks on this very tree just before you started, and runs all of them again after you. So: **you changed no
file** (your report aside): do not run `kpi:k1`, `kpi:k2`, `test:rollups`, `test:replica` or `packages/records/test`; run single tests to
try a doubt. **You changed something:** run what your change touches, those suites included where it does, and `node tools/verify.mjs --only
typecheck`, `--only lint`, `--only check`. Rule 4 for reviewers ("keep the verify command passing") means these commands; no full
`pnpm verify` unless your brief asks for it. Name every changed frozen file in your report by its full path.

## 2. Settled by the plan (these correct the spec and the design)

1. **Report screen blocks do not exist** (deferred with T10B): the settings, needs, print and sheet halves are in
   `packages/print/src/report/`; there is no `packages/blocks/src/blocks/report/` and no `TotalsNote.tsx`. Nothing here waits for them.
2. **The time of a stored figure** (`computedAt` of a totals result) is printed as "Figures as of {time}" (`reports:asOf` in
   `packages/server/src/print/locales/en.json`, the paper catalog; not `packages/i18n`). A block that reads several totals shows the
   oldest of their times.
3. **"Data as of {time}" appears only when at least one read of the export ran on the reporting copy** (`tx.source === 'reporting'`),
   with the earliest `tx.asOf` of all its reads. A read counts by the run that gave its result: one cancelled on the copy and run again
   on the database itself is a read of the database. Without a copy, and after a full fall-back, the file is exactly today's.
4. **Jobs answered live until now.** TS9B gives `rollups` only to a signed-in person's request (`storeDeps` in `packages/server/src/context.ts`).
   TS9C switches it on in one more place: the two stores `exportReport` builds, for a tenant with `totals.rollups`. Both come from `exportAccess`
   (`packages/server/src/print/access.ts`: a store that reads what the person may read **and** export). No other job and no other caller of `exportAccess` gets it.
5. **A stored figure read on the copy is never newer than the copy:** its `computedAt` is at most `tx.asOf`. Until TS9CS05b the record store refuses
   stored totals on a reporting handle (`!readsCopy(ctx)` in `packages/records/src/store/index.ts`, a repair of TS9B); that step makes this rule true and
   lifts the refusal in one change.
6. **KPI ids are TS9B's:** `TS9B-KT1` (answer time) and `TS9B-KT2` (exactness), measured by `pnpm kpi:totals`, which is a command
   and not a suite of `pnpm accept:run`. The step name is given to the tool in `TS9B_STEP`; the `detail` of a reading in `autobuild/kpi.json` begins with it, and
   without a reading it is `not measured: <reason> (<step> <time>)`. The tool says "not measured" for lack of disk space only when the database
   `erp_perf` is missing **and** under 20 GB are free; it then empties K3 and TS9B-KT1, KT3 and KT4 together. The code "before the track" (before its
   first change to the record store) is the tree of TS9CS02: `git log -1 --format=%H --grep='^TS9CS02: '`.
7. **Suites near their limit** (`tools/accept/suites.json`: `kpi:k1` 240 s, `kpi:k2` 100 s, `test:legacy` 225 s, `check:selftest` 70 s, `test:rollups` 160 s,
   `test:replica` 120 s, `test:e2e` 2,400 s). TS9B measured: `kpi:k1` 182 to 249 s, `kpi:k2` 56 to 94 s (on main since: `kpi:k1` 243 to 392 s when run to its end with 0 leaks, `kpi:k2` 83 to 117 s; expect both to end on their limit), `test:legacy` 305 to 399 s (over its limit already, finding TS9B-13-2),
   `check:selftest` 43 to 48 s, `test:rollups` 106 s; the last runs of `test:e2e` took 2,090 and 2,121 s. Additions are cheap (one shared set-up per file, small data). A suite that ends on its own limit although every test passes is run directly to its
   end, named as "over its limit" with both times, and gets a finding for the keeper in `autobuild/FINDINGS.md`. A run that shows a failing test failed, whatever its limit. `test:e2e` alone counts only
   when it passes within its limit (`accept:run --floor` counts its tests): run nothing beside it. No limit is raised.
8. **`reporting.status` tells what the staff process itself sees.** It needs the reporting variables and the `erp_client` URL
   in the staff process, for each database (`REPORTING_TENANT_DATABASE_URL`, `CLIENT_TENANT_DATABASE_URL`, and both with `_<ID>` for a
   further one); without them it says `configured: false` or `reason: 'error'`, never a wrong "usable".
9. **The policy.** `createRecordStore` applies `effectivePolicy` itself; code that reads a policy directly reads the effective one: the CSV
   columns `MemberAccess.policy`, `buildPrint` and its loader in a report export the `policy` of `exportAccess`.

## 3. The report

First line `STATUS: DONE` or `STATUS: BLOCKED`, then the "Done when" items with proof, then the lines `Verify: exit 0`,
`Reused:`, `Deviations:` and those your brief adds, each at the start of its own line, `none` when nothing.
