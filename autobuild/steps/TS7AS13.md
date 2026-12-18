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
- `docs/DECISIONS.md` lines of TS7AS01 to TS7AS12 (search `TS7AS`)
- `docs/RUNBOOK.md` sections "Run migrations and online steps", "Come back at another host from the
  nightly copy", "Uptime from outside" (style); `tools/checks/runbook.mjs`
- `docs/ARCHITECTURE.md` sections 10, 15, 16, 18; `.env.example`; `docs/HUMAN_TODO.md` (last entries);
  `docs/BUILD_REPORT.md` section "Final build, track TS9M" (shape); `docs/HOWTO.md` "Commands" (line 387)
- `autobuild/reports/TS7AS12.md` (readings), `autobuild/FABLE_OWED.md` (TS7A lines)

## Owns (added lines only)

- `docs/RUNBOOK.md`: sections "Set up the standby", "When the standby falls behind", "Switch to the
  standby (lost region)", "Switch back to the first region", "Timed rehearsal of the switch-over"
- `docs/ARCHITECTURE.md`: section 15 (the standby engine, `standby:migrate` before the primaries, the
  rehearsal), section 18 (`STANDBY_*` and `SWITCH_*`, marked "none" for the hosting projects), section 10
  (one line: `SERVICE_UNAVAILABLE`, 503, `retryAfterSeconds`, connection failures only)
- `docs/HOWTO.md` section "Commands" (line 387) and `docs/ARCHITECTURE.md` section 16 "Commands": one
  row per new command in each
- `.env.example`: the `STANDBY_*`, `SWITCH_*` and `STANDBY_AFTER_SWITCH` variables, commented, with a
  line each (no value; never a real address)
- `docs/HUMAN_TODO.md`: the TS7A lines of design section 8 (where the standby lives, logical replication
  on the primary's host, `erp_replicator` and `pg_signal_backend`, the watcher's container and the
  `standby-lag` heartbeat, the privacy notice for a London standby), each once; the Vercel line exists
  already (TS7AS07): do not repeat it
- `docs/BUILD_REPORT.md`: a section "Final build, track TS7A"
- `docs/DECISIONS.md`: new lines at its end

## Do not change

- Code, tests, checks, tools, `package.json`; `docs/plan/**` (the pause of a planned switch goes into
  the BUILD_REPORT section, not into `docs/plan/BUILD_ORDER.md`), `docs/design/**`, `docs/contracts/**`,
  `docs/THREAT_MODEL.md` (TS7AS11 wrote it), `docs/KPI_LOG.md`, `autobuild/**` except your report.

## Content that must be there

- Runbook sections in the order an operator needs them, each with the exact commands and variables:
  `standby:check`, `standby:init`, `standby:migrate` (and that `pnpm db:migrate` refuses while
  `STANDBY_URLS` is set), `standby:status`, `standby:watch`, `standby:resume`, `standby:switch`
  (`--disaster`/`--planned`, `--confirm`, `--resume`, the state file), `standby:cleanup`, the switch
  back (cleanup, swapped variables, `standby:init --rebuild`, planned switch at a quiet hour, announced in
  advance), what a restored nightly copy needs (TS7AS11's decision), lost data after `dataUpTo` and the
  comparison of numbered documents, `rehearse:standby` and the staging rehearsal twice a year. The
  migration section keeps saying "direct" URL and "pooler" (`tools/checks/runbook.mjs`).
- BUILD_REPORT section: what the track adds; what people notice (nothing until switched on; a planned
  switch pauses the app for about two minutes with the message of Q31.11, announced in advance); a row
  per requirement Q31.1 to Q31.13 and per KPI (KSB1 to KSB5, K1 to K7) with target, reading and
  verdict from TS7AS12's report; the reviews owed to Fable (the TS7A lines of `autobuild/FABLE_OWED.md`);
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
- The report has the line `UI_DEFERRED: none`; no code, test or tool changed.

## Out of scope

Everything that is not a document.
