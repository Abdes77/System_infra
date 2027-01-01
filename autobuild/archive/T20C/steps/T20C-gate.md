# Track T20C: how a step proves itself

Read by every builder and reviewer of the track beside the step's brief.

## What the gate runs

`pnpm verify` takes 1,000 to 1,400 s on this machine against the gate's 1,000 s, so the gate of a
build step does not run it (`autobuild/COORDINATION.md` section 7, `autobuild/CHAIN_C.md` difference
8). It runs the step's own checks, `node tools/verify.mjs --only typecheck`, `--only lint` and
`--only check`, and `node autobuild/steps/t20c-checks.mjs verified <step id>`: the full run is yours in
T20CS01 to T20CS03. In T20CS04a (which replaces T20CS04)
the gate makes it when no green run holds for the code; T20CS05 has none.

## The full `pnpm verify` (T20CS01 to T20CS03)

When your work and the rest of your report are done and the step's own checks pass:

1. Stop everything you started. Nothing runs beside the full run: no second test run, no server, no
   browser. Run `pg_ctlcluster 16 main start`.
2. Start it detached; it returns at once:
   `mkdir -p .tmp && setsid nohup node autobuild/steps/t20c-checks.mjs verify <step id> > .tmp/<step id>-run.log 2>&1 &`
3. Repeat `node autobuild/steps/t20c-checks.mjs wait <step id>` (tool timeout 600000 ms; each call
   ends within 10 minutes) until it prints `Verify: exit 0 in <s> s`, `Verify RED: ...` or `run <n>
   DIED ...`. Change no file meanwhile.
4. Exit 0: copy the line `Verify: exit 0 in <s> s` into the report, at the start of a line. That is
   the report's last change.

Every run, red ones too, is added to `autobuild/reports/T20C-verify.json` with a hash of the code, tests
and tools; the command writes it, nobody edits it, and no entry is removed (`t20c-checks.mjs runs` prints
them). A green run of any step of the track holds as long as the hash is that of the code as it is;
after a change to code, tests, tools or `.env.example` another run is needed. Other documents and
reports may change after it.

**Red run.** The line is never written on a red run, however far the failing test is from the track.

- What failed gets one unwrapped line in your report, whoever caused it:
  `Finding: T20C-F<n>: <file or phase as the run names it>, <test name>: <what it was>`. One of your own
  change: repaired, and how. One outside the track: in how many of how many full runs it failed and
  that it passes alone (`pnpm test <file>`); do not touch it. A run that died: `run <n> died`. Take the
  next free `<n>` of the track (`grep -rhoE 'T20C-F[0-9]+' autobuild/reports | sort -u`). The gate
  fails while a red run of the step stands without such a line. On a later attempt, name the red runs
  of the earlier attempts again: the old report is gone, the list is not.
- Then repair, or, for a test outside the track, start the full verify again from 1.
- Three red runs on the same code are the end: the command refuses a fourth. Write
  `STATUS: BLOCKED` with every failing test and its run alone.

Never raise a limit, add a retry, a skip or a timeout, or loosen a test.

**Reviewers.** Without a change to code, tests or tools you run neither the full verify nor a KPI
command: the builder's run holds and the gate measures again. After such a change, however small, run the
full verify as above and write its line, and a `Finding:` line for each red run, into your review report.

## Files

- Change only the paths under "Owns" (the gate runs `t20c-checks.mjs files <step id>`). A defect in
  a file outside them that is not of this track goes into the report as a `Finding: T20C-F<n>:` line
  (T20CS05 copies every such line into `autobuild/FINDINGS.md`). One that
  the step needs changed: `STATUS: BLOCKED`, with the file and the reason.
- Under `autobuild/` only your report and the list of runs come from you (T20CS05: two more files, named in
  its brief).
- `docs/DECISIONS.md` has a section `## Final build, track T20C` at its end. Every choice the brief
  leaves open gets one unwrapped line `- <step id>: <choice and why>` at the end of that section, at
  least one per step.
- No migration, no online step, no new variable, no start-up check, no screen, no text of the
  catalogue, no browser test. Frozen files (`packages/*/test/contract/**`, `docs/contracts/**`) do
  not change; if you find that one must, stop with `STATUS: BLOCKED` and name file and clause.

## Tests

- They run beside the whole suite, which is near its limit (`docs/HOWTO.md`, "Write a test that runs
  beside the whole suite"): every case far under the 5 s limit, own tenants per file, purged at the end;
  `vi.stubEnv` and `vi.spyOn` undone in a top-level `afterEach`; no real waiting: time comes from
  `memoryRateStore({ now })`.
- Each app keeps a tenant's limits 30 s (`runtimeReaderWith`): write an override before the first
  request of a new `portalApp()` / `testApp()`.
- `packages/server/src/portal/**` imports nothing of `auth/`, `billing/` or `procedures/`.
- Report the time of each new test file alone under `Timed:`.
