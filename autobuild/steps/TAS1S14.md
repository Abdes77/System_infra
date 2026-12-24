# TAS1S14 · after TAS8: acceptance

Covers Q46.20, Q46.21, Q46.37, Q46.38, Q46.39. Build: sonnet, medium. Needs: TAS1S13.

**Precondition: TAS8 is merged into this branch (packages/server/src/assistant/ has decide, runAction, cardOf). If it is not, report STATUS: BLOCKED at once and change nothing.**
Test: `cd packages/server/src/assistant && ls decide.ts run.ts card.ts && grep -q runAction index.ts`. What is said here of TAS8 was read at its commit 826cfceab, before its final
review. Where the merged code differs, the code is right: follow it and name it under `Deviations:`.

## Outcome

The finished track is measured on its final code, and the numbers are written down. You change no product code. What fails is reported, not repaired: `STATUS: BLOCKED` with the command, its last 40 lines, and whether it fails twice.

Run, one after the other and nothing beside them (together about 3 hours):

1. `pnpm verify` to its end. `pnpm accept:run --only verify` is **not** used: that suite stops at 1,000 seconds, the full run takes 1,000 to 1,600 on this machine, and a limit is never raised. This differs from the spec's acceptance command: one DECISIONS line.
2. `pnpm accept:run --only check:selftest --strict`, `pnpm accept:run --only test:e2e --strict`.
3. `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` (first `git fetch -q --unshallow origin`).
4. The KPIs with `--gate`: `kpi:k1`, `kpi:k2`, `kpi:k4`, `kpi:k5`, `kpi:k6`, `kpi:k7`, `kpi:ai`, `kpi:assistant`; `pnpm kpi:k3` is read and compared.

**Report** (`autobuild/reports/TAS1S14.md`), these lines from the first character:

- `Before (branch start):` K3, K5, K6 and K7 as `docs/KPI_LOG.md` has them before this track's first commit, beside today's numbers. "Not worse" means within the spread of the last three readings; say which.
- `KPI:` one line each for KAS3, KAS4 and KAS16 (stand-in), KAS6, KAS7, KAS8, KAS10, K1, K2, K4; KAS5, KAS11 and the live parts: `not live`.
- `Deploy:` what the merge needs, in order: migrations `4610`, `4611`; no new variable; feature keys stay off; the worker has a new job. Whether an old server works with the new tables (K4).
- `Deleted files:` from `git diff --diff-filter=D --name-only $(git merge-base origin/main HEAD)`, or `none`.
- `For the closing merge:` what the session must still do: the text for `docs/plan/COSTS.md` (TAS1S15), the four extra columns that `docs/design/part-46.md` section 3 does not show, open questions about acceptance suites from S10 and S12b, lines in `autobuild/FABLE_OWED.md` if there are any.

Each KPI reading gets its row in `docs/KPI_LOG.md` (the scripts write it; look that the step says TAS1S14: `KAS_STEP`, `K3_STEP`, `K4_STEP`, `KX_STEP`).

## Read

- This brief, `docs/KPI_LOG.md`, `autobuild/state.json`, the reports of the steps

## Owns

- `autobuild/reports/TAS1S14.md`, rows in `docs/KPI_LOG.md`, one line in `docs/DECISIONS.md`
- Can run beside: nothing

## Do not change

- Everything else.

## Done when

- Every command above ended with exit 0 on the final code, or the report is `STATUS: BLOCKED`
- Every earlier step's review is applied (`autobuild/state.json`), TAS1S13's says `Verdict: ships`
- The report has the five lines above, with numbers and not words

## Out of scope

Repairs, documents (S15), the merge.

## Rules for this step

- **Rule 14 and 15:** nothing is built here. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S14: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
