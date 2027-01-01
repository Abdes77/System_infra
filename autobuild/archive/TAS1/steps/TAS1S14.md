# TAS1S14 · after TAS8: acceptance

Covers Q46.20, Q46.21, Q46.37, Q46.38, Q46.39. Build: sonnet, medium. Needs: TAS1S13.

**Precondition: TAS8 is merged into this branch (its reviewed head is cac16ad20). If it is not, report STATUS: BLOCKED at once and change nothing.**
Test: `cd packages/server/src/assistant && ls decide.ts run.ts card.ts permit-forms.ts && grep -q takeCovered index.ts`. Where the merged code differs from what is said here, the code is right: follow it and name it under `Deviations:`.

## Outcome

The finished track is measured once, on its final code. **The gate of this step is that one real run** (about 3 hours): the full `pnpm verify`, the browser suite, the frozen-file checks and every KPI with `--gate`. You do **not** run them. You prepare what the gate and the merge need, and read K3, which has no gate.

`pnpm accept:run --only verify` is not used: that suite stops at 1,000 seconds, the full run takes 1,000 to 1,600 on this machine, and a limit is never raised. This differs from the spec's acceptance command: one DECISIONS line.

**Chain F, 31 December:** the local full `pnpm verify` did not end within its 3,600 s on the session's machine (no test red until then). In its place the gate asks for GitHub's complete green run on a commit with this very code (order 1031, point 1; `autobuild/archive/TAS1/steps/TAS1S14-github.mjs`) and runs the phase `check` here.

**Report** (`autobuild/archive/TAS1/reports/TAS1S14.md`), these lines from the first character:

- `Before (branch start): K3 <n>, K5 <n>, K6 <n>, K7 <n>`: the last readings in `docs/KPI_LOG.md` before this track's first commit, each with its number and date. Below it, K3 of now beside it: "not worse" means within the spread of the last three readings; worse is `STATUS: BLOCKED`.
- `Deploy:` what the merge needs, in order: migrations `4610`, `4611`, `4612` (the unique index, built without blocking, in its own file), `4613` (validates the checks without blocking, in its own file); no new variable; feature keys stay off; the worker has a new job. Whether an old server works with the new tables (the K4 reading of TAS1S01b).
- `Deleted files:` from `git diff --diff-filter=D --name-only $(git merge-base origin/main HEAD)`, or `none`.
- `For the closing merge:` what the session must still do: the text for `docs/plan/COSTS.md` (from TAS1S15), the five extra columns that `docs/design/part-46.md` section 3 does not show, the questions about acceptance suites from S10b and S12b, a line in `autobuild/FABLE_OWED.md` if there is one.

**A red gate is not repaired by trying again.** You may not change product code, and a second attempt costs three hours. The session reads the gate's log, plans a repair step before this one, and runs this step again after it.
- **KAS8** (ruling of chain A, `docs/DECISIONS.md`, "TAS1S10b and TAS1S14, the gates"): its 50 ms are missed after one repair and stay recorded as missed. Look first whether main has the keeper's change (`prepare: true` in `packages/db/src/tenant-db.ts`): if so, KAS8 has to be met. If not, read it, and say it is missed in the report.

## Read

- This brief; `docs/KPI_LOG.md`; of the reports only `Question for the chain session:` in TAS1S10b and TAS1S12b, and the verdict in `TAS1S13.review.md`

## Owns

- `autobuild/archive/TAS1/reports/TAS1S14.md`, one line in `docs/DECISIONS.md`; what the commands themselves write: rows in `docs/KPI_LOG.md`, `autobuild/kpi.json`, `docs/acceptance/suites.json`

## Do not change

- Everything else.

## Commands

```sh
pg_ctlcluster 16 main start
mkdir -p .tmp/tas1; nohup setsid sh -c 'K3_STEP=TAS1S14 pnpm kpi:k3 > .tmp/tas1/k3.log 2>&1; echo "END exit $?" >> .tmp/tas1/k3.log' > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^END" .tmp/tas1/k3.log 2>/dev/null; do sleep 10; done'; tail -n 5 .tmp/tas1/k3.log
```

Repeat the last line until `END` shows. Nothing else runs beside it.

## Done when

- `docs/KPI_LOG.md` has a K3 row with step TAS1S14
- The report has the four lines above, with numbers and not words
- `docs/DECISIONS.md` has the line of TAS1S14

## Out of scope

Repairs, documents (S15; it also writes the KPI table from the gate), the merge.

## Rules for this step

- **Rule 14 and 15:** nothing is built here. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S14: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
