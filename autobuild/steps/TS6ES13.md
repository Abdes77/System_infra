# TS6ES13 · Documents of restored copies (added lines only)

Group 2: tracks TS6A, TS6B, TS6D and T11F are in this branch.
The last step.

**Words.** A *restored copy* is one tenant's data as it was at a moment, in a database of its own beside the live one
(this track). A *restore* is track TRST1's: the live tenant itself goes back in place (`tenantRestore.*`, `pnpm
tenant:restore`, `platform.tenant_restore_runs`). Never use one word for the other, in names, texts or comments.

## Outcome

Who runs or extends the product finds what a restored copy is, how to make one and what to do when it goes wrong (Q30.88).
Every statement comes from the code as built. Lines and sections are added; nothing another track wrote is rewritten.

- `docs/ARCHITECTURE.md`, a section "Restored copies of one tenant (track TS6E)": the difference to the in-place restore of
  track TRST1 in the first sentence; both tables; who may do what; the states; the three locks of the copy's database; the
  report; `writeBackRecord` and what a write-back leaves alone (numbers, newer fields, workflows); expiry and the waiting
  deletion; section 15 migration `3040`; the staff permission `databases.restored_copies`.
- `docs/RUNBOOK.md`, next to "Restore one tenant to a past moment", three sections with exact commands. First a short choice:
  the whole tenant back, everything since lost: restore; some records back, or only a look: a restored copy.
  - "Make a restored copy of one tenant": before it (`RESTORE_SOURCE`, the project id, how far back the host goes), `pnpm
    db:restored-copy create`, `run`, `list`; what each error code means and what to do; a stopped run; the steps for a
    `postgres` host (restore the host's backup to a new instance by hand, the empty database, `--urls-stdin`, dropping both), and for `main` `pnpm db:databases set --id main --host neon
    --provider-ref …`; erasing a person while a copy lives: expire it first.
  - "Copy records back": reading the report, `copy-back`, each outcome, what the tenant sees, that no workflow starts,
    how to undo one (the history keeps the replaced version; a second copy of the moment before), and that a copy stays in the
    form of its moment (`online_step_since`: make a new one).
  - "Expire restored copies": `expire` daily; a deletion that waits (`progress.waiting` `restored_copy`); what to drop by hand.
- `docs/HOWTO.md`: the command in "Commands"; under "Add a table that names a tenant outside schema tenant" nothing; under "Add
  a tenant table" one line: a table of erased persons must also be redone in a restored copy (`replay_missing`).
- `docs/HUMAN_TODO.md`, ids `TS6E-<n>`: `TS6E-1` running `pnpm db:restored-copy run`, then `pnpm db:restored-copy expire`, daily and in this
  order from the machine that runs the long commands, with the variables of the `Operator:` line of TS6ES12; `TS6E-2` the restore window for `postgres` hosts (automated backups of 30 days). Nothing
  docs/ACCOUNTS.md already gives; the live check on Neon is item 12.TRST1-1 and is only named.
- `docs/BUILD_REPORT.md`: `## Final build, track TS6E` in the form of the newest track's section: steps, the KPI rows of
  `autobuild/reports/TS6ES12.md`, frozen clauses changed (records §6.10, §6.12, §6.13 History, §6.16;
  permissions §6.1, §6.2 and the frozen test and allow file of the system importers), what
  is not verified (no hosted database, no live branch), what is deferred (the page, the history text).
- `docs/THREAT_MODEL.md` has its lines (TS6ES11a, TS6ES11b): check them against the code, add what is missing.

## Read

- docs/design/part-30.md 2.25 to 2.27, 7 (row TS6E) and 8; autobuild/SPEC.md "Corrections made at planning"
- autobuild/reports/TS6ES11a.md, TS6ES11b.md and TS6ES12.md; of the others only `grep -h 'UI_DEFERRED:\|HUMAN_TODO:\|Findings:'
  autobuild/reports/TS6ES*.md`
- tools/db/restored-copy/cli.ts (usage, codes), and the headers of run.ts, copy-back.ts, expire.ts;
  packages/db/src/restored-copy.ts; docs/RUNBOOK.md "Restore one tenant to a past moment"

## Owns

- the documents named above, added lines only; docs/DECISIONS.md (lines at the end)

## Do not change

- Code, tests, tools, docs/contracts/**, docs/plan/**, docs/design/**, docs/acceptance/**

## Done when

- `node autobuild/steps/ts6e-checks.mjs docs` prints ok
- `node tools/checks/runbook.mjs`, `node tools/checks/owner-docs.mjs` and `node tools/checks/report.mjs` exit 0
- every error code and option the documents name is in the code, and every code the command can print is in the runbook
  (the report gives the two lists)
- the report carries for the orchestrator every `UI_DEFERRED:` line of the track
- `node tools/verify.mjs --only check` exits 0. **No full `pnpm verify`**, by builder or reviewer: this step changes no code (the
  gate checks it), TS6ES12 ran it on the same code and the closing runs it again

## Out of scope

- Any code; `autobuild/UI_DEFERRED.md` and `autobuild/FABLE_OWED.md` (the orchestrator's).

## Rules of this step

- Nothing runs against a hosted service. Every process you started has ended before the report.
- A decision is one line at the end of `docs/DECISIONS.md`, `- TS6ES13: …`, under `## Final build, track TS6E`. Added lines only.
- A reviewer corrects a wrong sentence in place, runs the commands of "Done when", and lists what was changed, or writes `No
  changes needed.`
