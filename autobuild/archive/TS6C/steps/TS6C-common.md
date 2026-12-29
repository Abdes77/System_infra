# TS6C: what every step shares

Track TS6C makes the job worker, the nightly copies and an hourly capacity look follow the registry
of tenant databases that track TS6A brings, and lets an idle dedicated database sleep.

**Words.** *Registry*: `platform.databases` (kinds `shared`, `dedicated`, `restore`; states `preparing`,
`active`, `draining`, `disabled`, `retired`). *Lane*: what the worker runs for one tenant database: its
queue, its heartbeat and its loops. *Touch*: the note `touched_at` that a dedicated database was written
to. *Asleep*: nothing queries the database, so its host suspends it.

**Which text wins:** the owner's `docs/REQUIREMENTS.md`; the code as it is; your brief and this file;
`autobuild/SPEC.md`; the design. Say each real conflict you met under `Deviations:`.

## 1. Working rules

- Steps TS6CS01 to TS6CS04 are built on `main` **without** TS6A: they import nothing from
  `packages/db/src/registry.ts` (it does not exist yet), read no column of `platform.databases` that TS6A adds, and use
  neither schema `hosting` nor target `multi`. From TS6CS05 on TS6A is merged.
- **Keep output short.** Send every test, KPI and migrate command to `.tmp/<name>.log` and show only `tail -n 15` of it; on
  a failure `grep -n -A 20 'FAIL' .tmp/<name>.log`.
- **Shared documents get new lines only.** Never change or remove an existing line of `docs/*.md` or `.env.example` (the
  contract files excepted), not even to add a word to it: the gate counts removed lines after every step.
- Never open `docs/DECISIONS.md` (2 MB; `tail -n 20`, add lines at its very end under
  `## Final build, track TS6C`) or `docs/ARCHITECTURE.md` whole.
- Migrations: this track owns platform `3020` to `3029`, no other number, additive. The builder and the reviewer of a step
  may still edit the file that step made; after the step it is never edited, a later repair is a new file from `3024` on.
  After such an edit the local databases refuse (`MigrationChangedError`). Rebuild them, all but the large `erp_perf`:
  `node -e "import('./tools/db/lib.mjs').then(({databases,psql})=>{for(const d of databases)if(d!=='erp_perf')psql('drop database if exists '+d+' with (force)')})"`,
  then `pnpm db:setup`, `pnpm db:migrate` and `pnpm db:migrate --target <t>` for `test`, `split` and `multi` (the browser suite makes `erp_e2e` itself).
- A new `platform_api` function follows `docs/HOWTO.md` "How to add a definer function" and is wired like
  its neighbours in: `packages/db/src/contract.ts` (`PlatformApi`), `packages/db/src/platform-api.ts`,
  `packages/db/test/client-role.extras.json`, `packages/server/test/isolation/client-functions.test.ts`
  (`SURFACE`), `packages/server/test/isolation-inputs/platform-api.ts`, one row in `docs/THREAT_MODEL.md`
  (table of the CF rows; name it `CF-TS6C-<n>`) and one row in tenancy §3.
- A frozen contract change follows `docs/HOWTO.md` "How to change a frozen contract": the clause the brief
  names and nothing else, `pnpm contract:record`, and one `- CONTRACT` line at the end of `docs/DECISIONS.md`
  with `clause: `, `reason: ` and `review: autobuild/reports/<step>.review.md`.
- Tests run beside the whole suite on shared databases (`docs/HOWTO.md` "Write a test that runs beside the
  whole suite"): own tenants, own scratch queue, own ids; no sleep on a wall clock where a clock can be
  injected; no test over 5 s; never raise a timeout to get a pass. The step's new test files have a time budget,
  which `cases` prints and checks; when it is over, make them faster.
- The shared test platform holds rows of `platform.databases` that tests of other tracks left (finding TS6A-F6: `shared`,
  `active`, without a credential; up to 131 seen). Say nothing about a whole list, only about ids of your own or on a platform of your own, and
  delete the rows your tests make.
- Sleeping has an off switch without a deployment (platform cursor `jobs.sleep`, `autobuild/SPEC.md` Q30.42) and is **off for
  everybody** until an operator switches it on; whatever cannot be read means "awake".
- No screen, no feature key, no browser test. Nothing you add may stop an app or worker from starting
  when a variable is missing or wrong: it logs and goes on with what it has.
- A log line or an error never holds a URL, a password, a sealed value or a key.
- Rule 14 (existing code): this track has no generic piece. The queue is pg-boss, sealing and pools are
  TS6A's, copying is `pg_dump`. The report line is `Rule 14: nothing generic in this step`, or what was found.
- `autobuild/steps/ts6c-checks.mjs` is what the gate runs. Run its commands, never edit it. `cases <step>`
  looks for tags in the names of passed tests: for each tag of the brief at least one test name contains
  it, colon included, and that test really proves the sentence beside it. A tag `s6c-<n>:` is an isolation case and
  goes through the real path, not through a helper that is itself the rule.
- "The gate also runs" names long suites the gate runs for you: do not run them, unless the gate failed on one. K1 is the exception, below.
- **K1.** `pnpm kpi:k1` deletes the report of its run, so nobody learns which case failed. The builder of a step whose "Done when" names the
  line `K1 run:` therefore runs the folder itself once, when the work is complete, with nothing beside it (about 240 s; tool timeout 600,000 ms):
  `mkdir -p .tmp; ERP_CONTRACT=1 pnpm exec vitest run --config tools/kpi/k1.vitest.config.ts --reporter=json --outputFile=.tmp/k1-<step>.json > .tmp/k1-<step>.log 2>&1`
  and reports `K1 run: <cases> cases, <failed> failed`, then file, name and first line of the message of **every** failed case. A failed isolation
  assertion is never called flaky, nor run again until it passes: repair it, or `STATUS: BLOCKED`. Only a case that ended at its time limit (the message
  says so) may be run once more, its file alone; it is named all the same.

## 2. The full verify

The gate runs typecheck, lint, check and the step's own checks, not `pnpm verify` (it takes 1,150 to
1,700 s here). The builder runs it once, when the work is complete, with **nothing else beside it**:

```
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup sh -c 'pnpm verify > .tmp/ts6c-verify.log 2>&1; echo "TS6C-EXIT $?" >> .tmp/ts6c-verify.log' >/dev/null 2>&1 &
```

Then repeat this, with a tool timeout of 600,000 ms, until it prints `TS6C-EXIT`:

```
timeout 580 sh -c 'until grep -q "^TS6C-EXIT" .tmp/ts6c-verify.log; do sleep 5; done'; tail -n 5 .tmp/ts6c-verify.log
```

- Exit 0: the report gets the line `Verify: exit 0`, alone on its line, exactly once. Only after a full run
  that ended with exit 0; no other form is accepted.
- Something your change can touch fails: repair it, run again.
- A test your change cannot touch fails: run it alone after the run ended. If it passes alone, add one line at
  the very end of `autobuild/FINDINGS.md` (`- <date> (track TS6C, finding TS6C-<step number>-<n>): <file>,
  "<test>", red in <n> of <m> full runs, passes alone.`), then run the full verify again. If it fails alone too
  and the cause is outside your step, or four full runs were not green: `STATUS: BLOCKED` with the runs.

## 3. The report

Besides rule 13 of `autobuild/RULES.md`: the lines `Verify: exit 0`, `Rule 14: …`, `Decided: …` (every
choice you made that the brief left open, or `none`; the same as lines in `docs/DECISIONS.md`), and what the
brief names.

## 4. Reviewers

- You did not see the work: judge the diff, not the builder's reasons.
- Run the step's `Done when` commands and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only
  check`, and the tests of the packages you changed yourself. **No full `pnpm verify`**, whatever you changed: rule 4
  for reviewers ("keep the verify command passing") means the commands of this line. The next step's builder and
  TS6CS14b run it over your changes.
- A second implementation of something the repository already has is a finding you must fix.
- List every changed frozen contract file by its full path.
