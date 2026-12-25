# Track T20B: how a step proves itself

Read by every builder and reviewer of the track beside the step's brief.

## What the gate runs

`pnpm verify` takes 1,000 to 1,900 s on this machine against the gate's 1,000 s, so the gate of a
build step does not run it (`autobuild/COORDINATION.md` section 7, `autobuild/CHAIN_C.md` difference
8). It runs the step's own checks, `node tools/verify.mjs --only typecheck`, `--only lint` and
`--only check`, and `node autobuild/steps/t20b-checks.mjs verified <step id>`: the full run is yours in every
build step up to T20BS09b. The gate makes it itself after a review that changed code, and always in T20BS10a;
T20BS11 has none.

## The full `pnpm verify` (every builder but those of T20BS10a and T20BS11)

When your work and the rest of your report are done and the step's own checks pass:

1. Stop everything you started. Nothing runs beside the full run: no second test run, no server, no
   browser. Run `pg_ctlcluster 16 main start`.
2. Start it detached; it returns at once:
   `mkdir -p .tmp && setsid nohup node autobuild/steps/t20b-checks.mjs verify <step id> > .tmp/<step id>-run.log 2>&1 &`
3. Repeat `node autobuild/steps/t20b-checks.mjs wait <step id>` (tool timeout 600000 ms; each call
   ends within 10 minutes) until it prints `Verify: exit 0 in <s> s`, `Verify RED: ...` or `run <n>
   DIED ...`. Change no file meanwhile.
4. Exit 0: copy the line `Verify: exit 0 in <s> s` into the report, at the start of a line. That is
   the report's last change.

Every run, red ones too, is an entry of `autobuild/reports/T20B-verify.json` with a hash of every file but
`docs/` and `autobuild/`; its log and vitest's JSON report stay under `.tmp/t20b/`, and the gate compares them
with the entry. Only the command writes the file: a committed entry that is changed, moved or gone fails the
gate. A green run of any step holds as long as the hash is that of the code as it is; after any change
outside `docs/` and `autobuild/` another run is needed.

**Red run.** The line `Verify: exit 0` is never written on a red run, however far the failing test is from the track.

- `node autobuild/steps/t20b-checks.mjs alone <run>` (detached and waited for when it is long) runs each failed file
  alone and records the result. **One** repeat on the same code is allowed, and only when every failed file is a
  test file this track did not change and passes alone; a died run may be repeated once too.
- A failure that does not qualify is yours to repair by its cause: a file the track changed, one that fails alone, a
  typecheck, lint or check phase. After the repair the hash is another one and the full run starts again.
- A second red run on the same code: `STATUS: BLOCKED` with every failing test and its run alone.
- Whoever caused it, what failed gets one unwrapped line in your report:
  `Finding: T20B-F<n>: <file or phase as the run names it>, <test name>: <what it was, how repaired or why outside>`.
  A run that died: `run <n> died`. Take the next free `<n>` of the track (`grep -rhoE 'T20B-F[0-9]+' autobuild/reports |
  sort -u`). On a later attempt, name the red runs of the earlier attempts again: the old report is gone, the list is not.

Never raise a limit, add a retry, a skip or a timeout, or loosen a test. A time-out is a red result, K1 and K2 included.

**Reviewers.** You never wait for a full verify. After a change of yours, however small, run the tests of what you
changed and typecheck; the gate then makes the full run. Without a change you run no KPI command either.
A step that changed a frozen file (`docs/contracts/*.md`): your report lists each by its full path
(`node tools/checks/frozen.mjs --reviewed` reads it), and after an edit of yours to such a file its record
line gets the new hash (`pnpm contract:record`). Every review of permissions searches the whole of packages/server and
packages/server-admin for `getUserRoleIds(`, `rolesOf(`, `roleIdsOf(` and `heldRoleIds`: each place where a member's raw
role ids decide something must leave portal roles out.

One review on Fable of the whole track follows T20BS09a (`T20B-fable.md`), started by the track session; T20BS09b answers it.

## Files

- Change only the paths under "Owns" (the gate runs `t20b-checks.mjs files <step id>`). A defect in
  a file outside them that is not of this track goes into the report as a `Finding: T20B-F<n>:` line
  (T20BS11 copies every such line into `autobuild/FINDINGS.md`). One that the step needs changed:
  do the closest correct thing inside your paths and say so under "Deviations"; only when nothing
  correct is possible, `STATUS: BLOCKED` with the file and the reason.
- Under `autobuild/` only your report and the list of runs come from you (T20BS11: three more files, named
  in its brief; the Fable review writes `autobuild/reports/T20B-fable.md`).
- `docs/DECISIONS.md` has a section `## Final build, track T20B` at its end (T20BS01 makes it; if another
  step runs first, that step does). Every choice the brief leaves open gets one unwrapped line
  `- <step id>: <choice and why>` at the end of that section, at least one per step.
- A frozen document changes only where the brief names the clause: edit it, run `pnpm contract:record`,
  append the printed `- CONTRACT` line at the end of the track's section with `clause`, `reason` and
  `review: autobuild/reports/<step id>.review.md` filled in. The frozen tests
  (`packages/*/test/contract/**`) and `docs/contracts/records.md` do not change in this track.
- No migration, no online step, no new variable, no start-up check, no screen, no text of the
  catalogue, no browser test. Nothing you add may stop a hosted app from starting when a variable is missing.
- Track T20C (portal fair use, `origin/claude/final-build-t20c`) is finished and may reach `main` while this
  track runs. In the files both change (`packages/server/src/portal/{app,rpc,state,index}.ts`,
  `packages/server/src/procedures/portal-users.ts`, `packages/server/src/limits/**`,
  `packages/server/test/isolation/portal.test.ts`, `tools/accept/suites.json`) add small separate lines or
  blocks; move and reformat nothing.

## Tests and code

- Tests run beside the whole suite, which is near its limit (`docs/HOWTO.md`, "Write a test that runs
  beside the whole suite"): every case far under the 5 s limit, own tenants per file, purged at the end;
  `vi.stubEnv` and `vi.spyOn` undone in a top-level `afterEach`; no real waiting.
- Each app keeps a tenant's features and limits 30 s: write an override before the first request of a new
  `portalApp()` / `testApp()`.
- `packages/server/src/portal/**` imports nothing of `auth/`, `billing/` or `procedures/` (rule
  `portal-no-member-path` of `.dependency-cruiser.cjs`).
- Builder rule 14: everything here is platform code (roles, permissions, record store, isolation), so no search
  for packages; the report has the line `Rule 14: no search (platform code); reused: <names>`. A second
  implementation of something the brief names as existing is a MUST for the reviewer.
- Builder rule 16: no screen. A screen part you find missing becomes a report line `UI deferred: <what> |
  <procedures>`.
