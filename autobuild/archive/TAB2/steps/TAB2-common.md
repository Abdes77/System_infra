# TAB2: what every step of this track shares

The track gives tests with real visitors and companies their figures, and stores for the first time what each
company paid (design part 43). In code such a test is an **experiment**, because "test" already means a software
test. Your brief is the whole task: do not read `docs/DECISIONS.md`, `autobuild/SPEC.md`, other steps' briefs or
other designs. A step whose brief names `TAB2-money.md` or `TAB2-figures.md` (both in this folder) reads that file too.

## Rules

- Tenant data only through `getTenantDb(tenantId)`; tenant writes only through `commitChange` (audit row and
  outbox entry in one transaction). Platform tables: staff processes through `authDb('admin')`; a tenant's or the
  webhook's process only through `platformApi()`. No SQL names a platform table and a tenant table together: they
  may be in different databases.
- Ids from `newId()` (`@erp/db/id`); times in UTC; money in minor units with a currency code; a rate is a string,
  never a JavaScript number; conditions are JSON, never code; no `eval`. The clock is an argument in every
  function that decides by time.
- Migrations: 4310 to 4319 only, additive, never edited after they were applied anywhere but here. They depend on
  nothing of a higher number and name no table of 4300 to 4309 (the tables of a test name each other by id only,
  without a foreign key). One exception: 4313 of TAB2S11b puts an index on `platform.experiment_units`.
- Staff-only code only in `blocks-staff`, `api-contract-admin`, `server-admin`, `apps/admin`. New feature keys
  start off. Built-in text comes from a catalog. No screen, no browser test; a wish for a screen is a line
  `Screen:` in your report (what it must do, which procedures it calls).
- A job ends within 20 seconds; longer work is done in slices that go on where they stopped.
- Nothing this track adds may stop a hosted app from starting or change what an access check answers, and no page
  of the app asks the test engine.
- Stripe is never called for real: tests use the stand-in `tools/stripe-mock`. What only the real Stripe can show
  goes into your report as a line `Open check:`.
- **Files of other tracks.** Track TAB3 is built beside this one and owns `policy.ts`, `gate.ts`, `arm.ts`,
  `touch.ts`, `recheck.ts`, `apply.ts` and `watch.ts` in packages/server/src/experiments and
  packages/server-admin/src/experiments, the migrations 4320 to 4329, the procedures `kinds.*`, `limits.*`,
  `applies.*`, `decide` and `undo`, and every alert about a verdict: never create, change or import one of them (the
  one exception stands in the brief of TAB2S07b). A verdict moves nothing in this track: it drops, applies, returns and ends nothing. Files of TAB1 (engine) and TAB7
  (packages/experiment-rules) are used, not changed, except where a brief names the line to add.
- In lists that several tracks extend (a manifest, a wrapper, a test's list of names) add single lines at the place
  the brief names and move nothing, so that a later merge keeps both sides.
- A piece that is not specific to this product (a parser, a statistic, a file format): one short search, installed
  packages first, then the npm registry, then GitHub; MIT, Apache-2.0, BSD, ISC, Unlicense or PostgreSQL only;
  nothing from the projects `CLAUDE.md` names or from n8n; a copied file gets its row in `THIRD_PARTY.md`. Look
  first in this repository: a second copy of something it already has is a fault.
- Never weaken, skip or loosen a test or a check, never raise a limit. Never edit `autobuild/steps/**`.
- Decisions the brief leaves to you: one line `- TAB2S<nn>: …` in the last section of `docs/DECISIONS.md`,
  `## Final build, track TAB2` (the first step that needs it adds the heading at the end of the file). Do not read
  that file, only append (`tail -n 30` is enough).

## Commands

- `pg_ctlcluster 16 main start` before any database command (safe to repeat).
- After a migration: `pnpm db:migrate && pnpm db:migrate --target test && pnpm db:migrate --target split`. An
  applied file whose text changed is refused. While you still change a migration of your own step, drop the local
  databases first (`databases` in `tools/db/lib.mjs`; `runuser -u postgres -- dropdb --force --if-exists <name>`),
  then `pnpm db:setup` and the three commands again.
- The three phases every step passes: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- **One full `pnpm verify`, last**, when every file but the report is final. It takes up to 30 minutes, so it runs
  in the background, and you edit nothing and run no test meanwhile:
  `bash autobuild/steps/tab2-verify.sh start TAB2S<nn>`, then `bash autobuild/steps/tab2-verify.sh wait TAB2S<nn>`
  (tool timeout 600000 ms) again and again until it prints `VERIFY-END exit <code> in <n> s`. Only exit 0 counts.
  The report then holds the line `Verify: exit 0 in <n> s` with that number. The gate compares this line with the
  record of the run (`autobuild/reports/<step>.verify.json`, written by the script) and refuses it when any file
  outside `docs/` and `autobuild/` is another one than that run saw. So edit documents after it if you must, and
  code never: then run it again.
- Steps that add only stories or measurements have no full run: their brief says so, and the next step's run covers them.
- `packages/server/tsconfig.json` leaves out its tests, and `tools/` has no typecheck. The files of this track whose
  types matter are checked by `node autobuild/steps/tab2-checks.mjs types <file> …` (tab2-types.json).
- A slow verify is often a bloated test database. The script packs it before each run. By hand, while no test runs:
  `runuser -u postgres -- vacuumdb --full --analyze -d erp_test`. Never raise a limit instead.
- A failing test that is not yours: run that file alone. If it passes alone, write it in the report under `Flaky:`
  (file, test, runs) and run the full verify again with nothing beside it. If it fails alone too, report
  `STATUS: BLOCKED` with the output. Do not repair another track's test.

## Steps that need another branch

A brief of the later parts begins with `Needs in the tree:` and a command,
`node autobuild/steps/tab2-checks.mjs tree <marks>`. Run it first. When it fails, report `STATUS: BLOCKED` with its
output and write nothing else: the track session merges the other track, at the head the chain session named and only when
that track is finished; no builder does. **Names, signatures and paths
these briefs quote from TAB1 were taken from its briefs while some of its steps were not built yet: check each
against the code first; where they differ, the code wins,** and you name the difference under `Deviations:`.

## Report

The gate looks for the lines your brief names. Write each as plain text at the very start of a line (no list mark, no
bold). Besides what `autobuild/RULES.md` asks: `Rule 14:` (what was searched and used, or "nothing generic"),
`Settled details:` (what the brief left open and you chose), `For later steps:` (names, signatures or behaviour that
differ from the brief).

## For every reviewer

You did not see the work. Duplicates of code this repository already has are a MUST. If you changed a file, run the
step's own commands and the three phases until they pass; you do not run the full `pnpm verify` (this replaces 'keep
"pnpm verify" passing' of your prompt: the next step's full run covers your change). A repair of an applied migration is a new migration in 4313 to 4319.
