# TADV: what every step shares

Every brief lists this file under "Read". When texts disagree: the code in this checkout, then your brief, then
`autobuild/SPEC.md`, then `docs/design/part-41.md`. A line "differs from the spec" is settled: follow the brief. `C` below is
`node autobuild/steps/tadv-checks.mjs`. `C req Q41.2005 …` prints requirements from the spec: read the ones your brief names, not
the whole file.

## 1. The gate, and what you run

A full `pnpm verify` takes 1,150 to 1,900 s here, longer than a gate may (`autobuild/CHAIN_C.md`, difference 8). The gate of a
step runs its own checks, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the record of
one full run made by the **builder**:

- First of all `pg_ctlcluster 16 main start`. **Last of all**, once, when every other "Done when" item holds:

```sh
mkdir -p .tmp; nohup node autobuild/steps/tadv-checks.mjs save <step id> > .tmp/save.log 2>&1 &
```

  Wait for it in calls of under ten minutes; never end your turn while it runs. It prints `Verify: exit 0 in <s> s (…)`: copy that
  line to the start of a line of your report. It writes `autobuild/reports/<step id>.verify.json`; never edit it. A change of code
  after it makes it void, a change of a document does not.
- **A full run has the container to itself** (`autobuild/CHAIN_E.md`, difference 12): no second test run, server or measurement
  beside it. A run with a failing test is not `exit 0`. A failing test of this track is mended at its cause. A test the track does
  not touch: run that file alone; when it passes alone, write it at the end of `autobuild/FINDINGS.md` (id `TADV-F<n>`, file,
  test, how many runs) and in the report, and run `save` again. A step never closes on a red run.
- A long measurement (KAD20, KAD21) runs in the background through `C proof <name> <step id>`, which records it with a hash of the
  product source (`packages/*/src`), the migrations and `tools/kpi/ads-reach*`. The gate takes the record while these are the
  same; a changed test or document does not void it.
- **Time targets are measured, never a gate.** `--gate` of the KPI tool fails on correctness and on an invalid measurement only. A
  time target stays exactly as the spec has it and is written as `met` or `MISSED`, with the reading and the cause, into
  autobuild/kpi.json, docs/KPI_LOG.md, the step report (line `Targets:`) and the text for the "ready" message. **Nobody lowers a
  target, and a miss is never called a pass.** When the cause of a miss is this track's code, it gets one repair at the cause and
  one new measurement; then the step goes on with what was measured.
- Never raise a limit, loosen, skip or remove a test, or add a retry or a timeout. A test ends in under 5 s.

**A reviewer never runs the full `pnpm verify`.** This replaces, for this track, rule 4 of the reviewers' rules and point 4 of the
printed prompt. It runs the step's own checks and the three `--only` phases. When it changed code, its report has the line
`Changed after the full run:` followed by every changed file with its full path; the gate then accepts the older record and the
next step's full run covers the change.

## 2. Free steps and steps that need TADS

- The title and the line `Mark:` say which. **A free step** uses only what `main` has: no table `ads_*`, no `adsReport`, no
  feature key `advertising.*` but this track's own `advertising.workflows`, no folder of another track, and **no comment, text or
  document that says a sender of these events exists**. The names of the events are data of this track. `C free` looks for this.
- **A step that needs TADS** starts only when TADS is in `origin/main` and `main` is merged into this branch (`C needs`). Read the
  lines "TADV: names that differ from the spec" in `docs/DECISIONS.md` first (TADVS01B writes them): the merged code wins over a
  brief.
- Nothing is ever taken from an unmerged branch, and no stand-in is written for a piece another track brings.

## 3. Rules of the track

- **No call to a platform, no real key, nothing that spends money, no screen, no browser test, no feature key switched on, no
  deploy.** A screen that would be needed is one line `Screen:` in the report.
- Never edited: `packages/ads*/**`, `packages/workflow/src/editor/**`, `packages/server/src/connectors/**`,
  `packages/server/src/jobs/workflows-trigger.ts`, `packages/server/src/usage.ts`, everything under
  `packages/server/src/advertising/` but `reach/` (and one line in `jobs.ts` or `index.ts` where a brief names it),
  `tools/checks/**`, `templates/**`, `docs/design/**`, `docs/plan/**`, `autobuild/specs/**`, a migration of another track. A need
  there: `STATUS: BLOCKED` with the exact need. `C scope` checks it.
- **Shared lists** (feature keys, exact lists in tests, `docs/DECISIONS.md`, `packages/db/src/platform-api.ts`,
  `packages/server/test/isolation-inputs/platform-api.ts`): add yours at the end of the list it belongs to and change nothing
  else; other tracks add lines there too.
- Writes only through `commitChange` (in a job `ctx.commit`), with ids and codes only in audit rows and events. Ids from
  `newId()`.
- Migrations: ours are `tenant/4190`, `tenant/4191`, `platform/4192`. An applied file cannot change (`MigrationChangedError`):
  until the track is merged a mistake is corrected in the file itself and the local databases are rebuilt (drop the databases
  listed in `tools/db/lib.mjs`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test`).
- **Use what exists** (builder rules 14 and 15); the brief names it. No new package is expected. The report has the line
  `Rule 14:`.
- **Size**: about 770 changed lines without tests. More is no failure: finish and write `Size: <code> + <tests>`. A step that
  would pass about 1,500 lines with tests and has a clean cut is `STATUS: BLOCKED` with the cut.
- Tests share the database `erp_test`: a file makes its own tenants (`seedTenant`, `crmWorkspace`, `createTestTenant`), counts
  only their rows, and passes `tenantIds` to `runJobsUntilIdle` (`docs/HOWTO.md`, "Write a test that runs beside the whole
  suite"). **No test commits a change to `platform.ads_platforms` in `erp_test`:** its row `all` counts for every tenant and every
  file that runs beside. Use the seam of `reach/off.ts`, or a scratch database (`createFromScratchTemplate` of `@erp/db/testing`).
- A choice of yours is one line `- <step id>: …` at the end of `docs/DECISIONS.md`, under `## Final build, track TADV` (add the
  heading once). In `autobuild/` you write only your report, what `C` records, `kpi.json` through a measurement, and
  `FINDINGS.md`.

## 4. The names of the events and their inputs (settled; differs from the spec)

The formula language reads only lower-case names: `input.accountId` is a syntax error, `input.account_id` is not
(`packages/formula/src/parse/lexer.ts`; names of the format match `^[a-z][a-z0-9_]{0,39}$`). So an input has a **name** for the
workflow and a **member** of the event's payload:

| Topic | Inputs (`name` ← `member`; the same word where only one is given) |
| --- | --- |
| `advertising.started` | `only` |
| `advertising.stopped` | `level`, `cause` |
| `advertising.change.applied` | `account_id` ← `accountId`, `change_id` ← `changeId`, `kind` |
| `advertising.limit.near` | `account_id` ← `accountId` |
| `advertising.funds.received` | `charge_id` ← `chargeId`, `purpose` |
| `advertising.funds.failed` | `charge_id` ← `chargeId`, `code` |
| `advertising.lead.received` | `receipt_id` ← `receiptId`, `account_id` ← `accountId`, `platform`, `type_id` ← `typeId`, `record_id` ← `recordId` |

`where` uses the names of the left side. All inputs are `text`; all topics have the feature `advertising.workflows`.

## 5. The report

Line 1 `STATUS: DONE` or `STATUS: BLOCKED`; then each "Done when" item with command and result; `Verify: exit 0 in …`; `Rule 14:`;
`Deviations:`; `Provides:` (exported names with signatures, for the next builders); `Size:`; `Skipped:`.
