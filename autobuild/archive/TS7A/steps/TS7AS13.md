# TS7AS13 · Documents: runbook, architecture, variables, owner work, build report

## Outcome

The owner and the next tracks can find and run what TS7A built: how to set up the standby, what to do
when it falls behind, how to switch in a lost region and back, and how to rehearse; where the standby
sits in the architecture and which variables exist; what only the owner can do. Added lines only:
nothing another track wrote is rewritten (CHAIN.md, rule 4).

## Read

- `autobuild/SPEC.md` (Q31.13), `docs/design/part-31.md` sections 2.4, 2.6 to 2.10, 2.12, 7, 8
- `tools/standby/*.mjs` headers and `package.json` scripts `standby:*`, `rehearse:standby`;
  `tools/standby/targets.json`; `tools/deploy/regions.mjs`
- `docs/DECISIONS.md` lines of the track (search `TS7AS` and `TS7A merge of main`)
- `autobuild/reports/`: `TS7A-merge.md`; `TS7AS11b.md` ("Plan changes needed") and `TS7AS11b.review.md` (its last
  sections); `TS7AS04b.review.md`; `TS7AS11c.md`
- `docs/RUNBOOK.md` sections "Run migrations and online steps", "Come back at another host from the
  nightly copy", "Live updates: after a restore or failover", "Dated parts: the hourly warnings", "The portal
  project (track T20A)", "Uptime from outside" (style); `tools/checks/runbook.mjs`
- `docs/ARCHITECTURE.md` sections 10, 15, 16, 18; `.env.example`; `docs/HUMAN_TODO.md` (last entries);
  `docs/BUILD_REPORT.md` section "Final build, track TS9M" (shape); `docs/HOWTO.md` "Add a migration", "Add a dated table",
  "Commands" (line 473)
- `autobuild/reports/TS7AS12.md` (readings), `autobuild/FABLE_OWED.md` (TS7A lines)

## Owns (added lines only)

- `docs/RUNBOOK.md`: sections "Set up the standby", "When the standby falls behind", "Switch to the
  standby (lost region)", "Switch back to the first region", "Timed rehearsal of the switch-over"
- `docs/ARCHITECTURE.md`: section 15 (the standby engine, `standby:migrate` before the primaries, the
  rehearsal, that the change feed and the job queue are not copied), section 18 (`STANDBY_*` and `SWITCH_*`,
  marked "none" for the hosting projects), section 10 (one line: `SERVICE_UNAVAILABLE`, 503,
  `retryAfterSeconds`, connection failures only, in the client, staff and portal API)
- `docs/RUNBOOK.md`, one or two added lines each in "Run migrations and online steps", "Come back at another host from
  the nightly copy", "Live updates: after a restore or failover" and "The portal project (track T20A)"
- `docs/HOWTO.md`: lines in "Add a migration" and "Add a dated table"; section "Commands" (line 473) and
  `docs/ARCHITECTURE.md` section 16 "Commands": one row per new command in each
- `.env.example`: the standby variables it does not have yet, commented, with a line each (no value; never
  a real address). `STANDBY_HEARTBEAT_URL`, `STANDBY_LAG_LIMIT_SECONDS`, `STANDBY_HOSTING_REGION`,
  `STANDBY_AFTER_SWITCH` and the `SWITCH_` text are there (TS7AS05, TS7AS07); missing are `STANDBY_URLS`,
  `STANDBY_REPLICATOR_URLS`, `STANDBY_SOURCE_URLS` and `STANDBY_SEQUENCE_MARGIN`
- `docs/HUMAN_TODO.md`, next to `9.TS7A-1` and `9.TS7A-2` (both there: do not repeat them), from `9.TS7A-3` on, each once:
  the TS7A lines of design section 8 (where the standby lives, logical replication on the primary's host,
  `erp_replicator` and `pg_signal_backend`, the watcher's container and the `standby-lag` heartbeat, the privacy
  notice for a London standby), and two more:
  - with the roles: `ALTER DATABASE <name> OWNER TO erp_migrator` on the primary and on the standby, as the host's admin
    role, because the fence of a switch revokes `CONNECT` and that does nothing on a database `erp_migrator` does not
    own (item 3.1 says that at Neon another role owns it). Whether Neon allows it is **not checked**. Confirm:
    `pnpm standby:check` no longer names `owner of the database`;
  - when the owner creates the hosting project `portal` ("Portals", item 1): tell Claude Code, which adds the target
    `portal` to the switch-over; until then a switch leaves the portal at the old database.
  A finding is `TS7A-F<n>`: ids without the track id can collide with another track's
- `docs/BUILD_REPORT.md`: a section "Final build, track TS7A"
- `docs/DECISIONS.md`: new lines at its end

## Do not change

- Code, tests, checks, tools, `package.json`; `docs/plan/**` (the pause of a planned switch goes into
  the BUILD_REPORT section, not into `docs/plan/BUILD_ORDER.md`), `docs/design/**`, `docs/contracts/**`,
  `docs/THREAT_MODEL.md` (TS7AS11b wrote it), `docs/KPI_LOG.md`, `autobuild/**` except your report.

## Content that must be there

- Runbook sections in the order an operator needs them, each with the exact commands and variables:
  `standby:check`, `standby:init`, `standby:migrate` (and that `pnpm db:migrate` refuses while
  `STANDBY_URLS` is set), `standby:status`, `standby:watch`, `standby:resume`, `standby:switch`
  (`--disaster`/`--planned`, `--confirm`, `--resume`, the state file), `standby:cleanup`, the switch
  back (cleanup, swapped variables, `standby:init --rebuild`, planned switch at a quiet hour, announced in
  advance), lost data after `dataUpTo` and the comparison of numbered documents, `rehearse:standby` and the staging rehearsal twice a year. The
  migration section keeps saying "direct" URL and "pooler" (`tools/checks/runbook.mjs`).
- Runbook lines the build found necessary, each in the section where the operator needs it:
  - Set up: `pnpm standby:migrate` runs before the first `pnpm standby:init` (it migrates the new standby
    and ends "not set up yet: <pair>, run pnpm standby:init"; init refuses a standby that is not migrated).
    `standby:check` names what a role lacks and a database `erp_migrator` does not own.
  - Set up: the GitHub secrets `STANDBY_URLS`, `STANDBY_REPLICATOR_URLS` and `STANDBY_SOURCE_URLS` are set
    together, and what `standby:migrate` says when it stopped half-way: run it again (TS7AS04b).
  - Set up: the credential of `erp_backup` never goes into a hosting project: that role can read the replicator's
    password, which PostgreSQL stores in the standby's subscription. After a failed `standby:init` the log of the
    standby's host may hold that password too (what to do: `docs/THREAT_MODEL.md`).
  - Set up: after an init that stopped, or a wrong `STANDBY_SOURCE_URLS` (a refusal that names a slot the primary still
    holds means that entry reaches another server): correct it and run `standby:init --rebuild`, never `standby:resume`.
  - Migrations: a new column with `default now()`, `gen_random_uuid()` or an identity on a table with rows gets other
    values on each side and nothing copies them. The form that works: add the column without a default, `update` every
    row, then set the default. `pnpm check:migrations` refuses the other form (TS7AS11c), and
    `standby:init --rebuild` makes a pair equal again. The same in HOWTO "Add a migration", with a short SQL example.
  - Migrations: `pnpm db:parts` on the primary is safe while a standby copies; the next sync makes the parts there.
    HOWTO "Add a dated table": the standby needs nothing more for its parts.
  - Nightly copy: the role of a restored database is set to `none` before the application is pointed at it: the
    statement of the DECISIONS line "TS7AS11b (item 5, restored copy)", run as `erp_migrator`.
  - Switch: no migration and no online step runs during a planned switch; a refusal that names tables or migrations is
    mended with `pnpm standby:migrate`. A switch that was given up: delete its state file, then `standby:init --rebuild`.
  - Switch: the switch itself runs `jobs:rebuild` and `feed:reset -- --all`; a `STANDBY_AFTER_SWITCH` of your own must name
    them too. Say the same in "Live updates: after a restore or failover" (after a switch nothing is left to run by hand).
  - Switch: a portal project is no target yet and stays at the old database until its variables are changed by hand.
  - Switch: pause the deployment of `main` while switched over, because the committed `vercel.json` files (client,
    admin, portal) still say `fra1` and a deployment would move the functions away from the database.
  - Switch: what to do when the report says the old primary was `failed`, not `unreachable` (it may still take
    writes), or was lost after `detach`; that rows a migration seeds are missing (TS7AS11a).
  - After any switch: give the watcher the swapped variables; an old one logs `standby.beat_failed`.
  - Switch back: `STANDBY_HOSTING_REGION` is the first region again (`fra1`); then the deployment of `main` is
    switched on again.
  - Timed rehearsal: `pnpm seed --urls-from-env` seeds a database named by the environment, on this machine only.
- BUILD_REPORT section: what the track adds; what people notice (nothing until switched on; a planned
  switch pauses the app for about two minutes with the message of Q31.11, announced in advance); a row
  per requirement Q31.1 to Q31.13 and per KPI (KSB1 to KSB5, K1 to K7) with target, reading and
  verdict from TS7AS12's report; `pnpm verify` as that report gives it (exit code, counts, its time and that the
  1,000 s were missed, main's own, track TVSP2), never as a suite that passed; the reviews owed to Fable (the TS7A lines of `autobuild/FABLE_OWED.md`);
  what the owner must do (the HUMAN_TODO lines); UI deferred: none.

## Track rules (every TS7A step)

- No code changes, so no `pnpm verify` run is needed (the step skips it); run `pnpm check` and the greps.
- Reuse before port: describe the reuse decisions as they are in DECISIONS; invent no command, flag or
  variable: every name comes from the code (check each with `grep`).
- No credential value or real connection string anywhere in the documents or `.env.example`.
- A duplicate of existing text or code is a MUST finding for the reviewer: add to existing sections'
  neighbours, never a second copy of a procedure the runbook already has (link to it instead).

## Done when

- `pnpm check` exits 0 (runbook, env example); the gate skips verify for this docs-only step.
- `git diff --numstat HEAD -- docs .env.example` shows no removed line.
- The five runbook headings, the BUILD_REPORT heading "Final build, track TS7A" and the ARCHITECTURE
  lines exist; every `standby:*` command and `rehearse:standby` is named in `docs/RUNBOOK.md`.
- The BUILD_REPORT section names Q31.1 to Q31.13 and KSB1 to KSB5.
- The runbook has every line listed above, and "Set up the standby" names `standby:migrate` before `standby:init`; every item added to `docs/HUMAN_TODO.md` has an id `9.TS7A-<n>`.
- The report has the line `UI_DEFERRED: none`; no code, test or tool changed.

## Out of scope

Everything that is not a document.
