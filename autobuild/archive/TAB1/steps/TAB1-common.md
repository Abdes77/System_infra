# TAB1: what every step of this track shares

The track makes the engine for tests with real visitors, companies or cases (design part 43). In code a
test is an **experiment**, because "test" already means a software test. Your brief is the whole task: do
not read `docs/DECISIONS.md`, `autobuild/SPEC.md`, other steps' briefs or other designs.

## Words

- **Kind**: a sort of thing that can be tested, registered in code. **Subject**: the one thing a test is
  about; one open test per subject. **Version** `a` to `d`: `a` is always the version in use at the start,
  so the safe one. **Unit**: who keeps a version (a person, visitor, company, case).
- **Drawn**: given a version by chance. **Counted**: its result enters the figures. **Stage**: a stretch of
  time with fixed shares; growing a share begins a new stage. **Goal**: a figure with measure, direction
  and time; exactly one goal is `winner`.
- **States**: `draft` → `running` → (`waits` →) `watching` → `ended`; `running` → `ended` is always
  possible. Open means `running`, `waits` or `watching`.
- **Two homes**: tests about things of the platform are rows of schema `platform`, tests about a tenant's
  own things are rows of schema `tenant`. The deciding code is the same pure package.

## Rules

- Tenant data only through `getTenantDb(tenantId)`; tenant writes only through `commitChange` (audit row
  and outbox entry in one transaction). Platform tables: staff processes through `authDb('admin')`; a
  tenant's process only through `platformApi()`. No SQL names a platform table and a tenant table
  together: they may be in different databases.
- Ids from `newId()` (`@erp/db/id`); times in UTC; money in minor units with a currency code; conditions
  are JSON, never code; no `eval`. The clock is an argument in every function that decides by time.
- Migrations: 4300 to 4309 only, additive, never edited after they were applied anywhere but here.
- Staff-only code only in `blocks-staff`, `api-contract-admin`, `server-admin`, `apps/admin`. New feature
  keys start off. Built-in text comes from a catalog. No screen, no browser test; a wish for a screen is a
  line `Screen:` in your report.
- Nothing may stop a hosted app from starting. No page of the app asks the test engine.
- Track TAB7 builds beside this one and owns `packages/experiment-rules`: never create, import or name a
  file there. In `.dependency-cruiser.cjs`, `tools/checks/layout.mjs` and `pnpm-lock.yaml` add single
  lines and move nothing.
- A piece that is not specific to this product (a parser, a statistic, a file format): one short search,
  installed packages first, then the npm registry, then GitHub; MIT, Apache-2.0, BSD, ISC, Unlicense or
  PostgreSQL only; nothing from the projects `CLAUDE.md` names or from n8n; a copied file gets its row in
  `THIRD_PARTY.md`. Look first in this repository: a second copy of something it already has is a fault.
- Never weaken, skip or loosen a test or a check, never raise a limit. Never edit `autobuild/steps/**`.
- Decisions the brief leaves to you: one line `- TAB1S<nn>: …` in the last section of `docs/DECISIONS.md`,
  `## Final build, track TAB1` (the first step that needs it adds the heading at the end of the file). Do
  not read that file, only append (`tail -n 30` is enough).

## Commands

- `pg_ctlcluster 16 main start` before any database command (safe to repeat).
- After a migration: `pnpm db:migrate && pnpm db:migrate --target test && pnpm db:migrate --target split`.
  An applied file whose text changed is refused. While you still change a migration of your own step, drop
  the local databases first (`databases` in `tools/db/lib.mjs`; `runuser -u postgres -- dropdb --force
  --if-exists <name>`), then `pnpm db:setup` and the three commands again.
- The three phases every step passes: `node tools/verify.mjs --only typecheck`, `--only lint`,
  `--only check`.
- **One full `pnpm verify`, last**, when every file but the report is final. It takes up to 30 minutes, so
  it runs in the background, and you edit nothing meanwhile:
  `bash autobuild/steps/tab1-verify.sh start TAB1S<nn>`, then
  `bash autobuild/steps/tab1-verify.sh wait TAB1S<nn>` (tool timeout 600000 ms) again and again until it
  prints `VERIFY-END exit <code> in <n> s`. Only exit 0 counts. The report then holds the line
  `Verify: exit 0 in <n> s` with that number. The gate does not start the full run itself: it compares this
  line with the record of the run (`autobuild/reports/<step>.verify.json`, written by the script) and
  refuses it when any file outside `docs/` and `autobuild/` is another one than that run saw. So edit
  documents after it if you must, and code never: then run it again.
- A failing test that is not yours: run that file alone. If it passes alone, write it in the report under
  `Flaky:` (file, test, runs) and run the full verify again with nothing beside it. If it fails alone too,
  report `STATUS: BLOCKED` with the output. Do not repair another track's test.

## Report

The gate looks for the lines your brief names. Write each as plain text at the very start of a line (no
list mark, no bold): `KTB1: 0 of 1,000,000 …`. Besides what `autobuild/RULES.md` asks: `Rule 14:` (what was searched and used, or "nothing generic"),
`Settled details:` (what the brief left open and you chose), `For later steps:` (names, signatures or
behaviour that differ from the brief).

## For every reviewer

You did not see the work. Duplicates of code this repository already has are a MUST. If you changed a file,
run the step's own commands and the three phases until they pass; you do not run the full `pnpm verify`
(this replaces 'keep "pnpm verify" passing' of your prompt: the next step's full run covers your change).
The one exception is the review of TAB1S11, whose brief says so. A repair of an applied migration is a new
migration in 4304 to 4309.
