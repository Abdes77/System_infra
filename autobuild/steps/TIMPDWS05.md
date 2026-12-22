# TIMPDWS05 · Acceptance and documents

## Outcome

The acceptance commands have run on the finished tree, the documents say what was built, and the report holds the "ready" message with the exact list of what is left until T09F is in `main`. No code changes.

## Read

- `autobuild/SPEC.md`; the reports of S01, S02a, S03 and S04 and their reviews (`TIMPDWS02.md` is the first attempt of S02a)
- the changed code: `git diff "$(git merge-base origin/main HEAD)" -- packages/server/src`
- whether T09F is in `main`: `git fetch origin main claude/final-build-t09f; git merge-base --is-ancestor origin/claude/final-build-t09f origin/main && echo "in main"`, and the head commit of its branch (never push to or merge it)
- `docs/ARCHITECTURE.md`: section 10 (the row of `importStart`), "**The import.**", "### Connections and call records"; `docs/HOWTO.md`: "Add a connector", "Add a tenant table"; the last section of `docs/BUILD_REPORT.md` as a model

## Owns

- `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md` (added lines only); `docs/acceptance/**`, `docs/KPI_LOG.md` and `autobuild/kpi.json` only through the commands

## Do not change

- `packages/**`, tests, `tools/**`, every other document

## Interfaces

- **ARCHITECTURE**, one sentence each: a stored import line may carry `version`, what it does, and that `importStart` never writes it; `connectionUses` in `packages/server/src/connectors/uses.ts`, what it answers and that `connections.remove` does not ask it. Put them in section 10 beside the procedures; if the table there has no room for them, at "The import" and "Connections and call records", with a pointer from section 10.
- **HOWTO**, new section `## Say that your module uses a connection` after "Add a connector with OAuth": one line in `packages/server/src/connectors/uses.ts` with `tableUse` for a table with a `connection_id` (show the line), `defineConnectionUse` with an own `count` otherwise; count only this workspace, answer no names; the catalog test in `uses.test.ts` fails until it is done and needs no change itself; when a table is an exception instead; a configuration object goes through `configUse`; the test does not see uses held by key, inside JSON or in schema `platform`: those need their own `count`.
- **BUILD_REPORT**, `## Final build, track TIMPDW` at the end: what was built, the readings (No lost edit, K1, K2, K3 with their commands), what changes for people (nothing), that `connections.remove` still removes a connection in use (the owner's choice), that `connectionUses` also counts a workflow with an open run and why, what it does not count (`data_source` of T09F until its line is added, `script_versions`), T09F and the order of landing, `Not verified`.
- **DECISIONS**: one `- TIMPDWS05:` line per choice, at the end.

The report's section `## Ready` is what the orchestrator closes with. Its first line is `ready, waits for T09F in main` or, if it is there by then, `ready, T09F is in main`. The closing suites run now on the newest `main`, and once more after T09F has merged. Then it lists exactly what is left after T09F merged:

1. merge `origin/main`, `pnpm install`; T09F's lines in the two import files stay unchanged, ours beside them (name ours)
2. **a line with `version` in an import with `match_field_id` is refused**: `invalid_row` in the loop, and `writeRow` given both a match and a version refuses. Otherwise the version is compared with the record the match found, not the one it was decided on. Our own lines beside T09F's, with a new case in `import-version.test.ts`
3. register its two kinds in `uses.ts`: `defineConnectionUse(tableUse('import_schedule', 'import_schedules'));` (the catalog test fails until then and is not edited; check the table's name in its migration) and `defineConnectionUse(configUse('data_source', …));` by `connectionKey` (design D17 counts both; check how a stored patch names the key), with a case for each
4. an independent review of the merged writer and of the two registrations, by an agent that did not see the work, before landing
5. correct the sentences of HOWTO and BUILD_REPORT that say T09F is awaited or not counted
6. T09F's tests, unedited: `packages/config/test/data-source-kind.test.ts`, `packages/server/test/procedures/builder-data-sources.test.ts`, `packages/server/test/connectors/body-option.test.ts`, `packages/server/test/datasources`, `packages/runtime/test/data/data-sources.test.tsx`, `packages/db/test/import-schedules-tables.test.ts`, `packages/server/test/import-schedules`, `packages/server/test/procedures/import-schedules-preview.test.ts`, `packages/server/test/procedures/import-schedules.test.ts`, `packages/server/test/isolation/data-sources.test.ts`. Compare with `CASES` in `git show origin/claude/final-build-t09f:autobuild/steps/t09f-checks.mjs` and add what is new
7. our four test files, `pnpm test packages/server/test/limits packages/server/test/csv packages/server/test/connectors`, the slow import test; `pnpm verify`, `pnpm test:e2e`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k3 --gate`; `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`
8. after the archive move: `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints nothing

## Speed

Rebuild the local test database first, then run the acceptance with nothing beside it but writing the documents. The KPIs run after it, one at a time, K3 alone.

```sh
runuser -u postgres -- dropdb erp_test; pnpm db:setup && pnpm db:migrate --target test && pnpm db:migrate --target split
mkdir -p .tmp; (pnpm accept:run --only verify,check:selftest --strict; echo "Accept: exit $?") > .tmp/accept.log 2>&1 &
timeout 590 bash -c 'until grep -q "^Accept: exit" .tmp/accept.log; do sleep 10; done'; tail -1 .tmp/accept.log   # its own call; repeat until the line is there
```

## Reviewer

This step changes documents only. Do not run `pnpm verify`, `accept:run` or a KPI: compare the text with the code, and the readings with the files the commands wrote.

## Done when

- `pnpm accept:run --only verify,check:selftest --strict` exits 0, or its `verify` ends at its limit of 1,000 s alone (it takes 1,150 to 1,650 s here). Then do not repeat it: run one full `pnpm verify` to its end, in the background and with the wait line of the same form. It is the second run of `autobuild/CHAIN_C.md`, difference 5, and must exit 0. Write `Time only: <the acceptance run and its seconds>` and `Verify: exit 0 in <s> s` into the report and a line `- TIMPDWS05: … 1,000 s …` into `docs/DECISIONS.md`. A failing test is never closed this way and no limit is raised; for the known flake (`isolation/oauth.test.ts`, "TOAU attack 10") run again, at most three runs, name each
- `pnpm test packages/server/test/csv/import-version.test.ts`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` and `K3_STEP=TIMPDWS05 pnpm kpi:k3 --gate` pass; the readings stand in the report beside those of the start (K1 2,375 cases, K2 12,974, K3 47.7 ms and 553.3 ms). K3 passes at target with a ready index; no `kpi:k3:compare`, no repeat of a passing run
- `node tools/checks/frozen.mjs --reviewed` exits 0. This clone is shallow, and then the check fails with "no merge commit holds …": run `git fetch --unshallow origin` first
- `node tools/checks/findings.mjs --report` and `node tools/verify.mjs --only check` exit 0
- `node autobuild/steps/timpdw-checks.mjs docs` and `accepted` say ok
- the report has `## Ready`, the line `Deploy: nothing but code (no migration, no variable, no start-up check)`, and `Deleted files: none` after `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` printed nothing
- the report is written as a draft, `node autobuild/steps/timpdw-checks.mjs report TIMPDWS05` says ok, and only then you write it a last time as your last action

## Out of scope

- The merge of `main`, the registration of T09F's table and `pnpm test:e2e`: the orchestrator does them at closing. Any deployment.
