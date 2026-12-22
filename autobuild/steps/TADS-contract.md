# TADS: what every step shares

Written by the planning agent. Every brief lists this file under "Read". Order when texts disagree:
the merged code; then `autobuild/specs/part-41/NOTES.md` section 8, "From the running tracks"; then
`autobuild/SPEC.md`; then `docs/design/part-41.md`. A brief that says "differs from the spec" has settled
the point: follow the brief. `node autobuild/steps/tads-checks.mjs req Q41.1151 …` prints requirements from
the spec; read the ones your brief names in full, not the whole file.

## 1. The gate, and what you run

A full `pnpm verify` takes 1,150 to 1,900 s on this container, longer than a gate may (1,000 s;
`autobuild/CHAIN_C.md`, difference 8). So the gate of a step runs the step's own checks, then
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for proof of one full run
that the **builder** made:

- `pg_ctlcluster 16 main start` first. **Once, last**, when every other "Done when" item holds:
  `mkdir -p .tmp; nohup node autobuild/steps/tads-checks.mjs save <step id> > .tmp/save.log 2>&1 &`. Wait for it in
  calls of under ten minutes; never end your turn while it runs. It writes `autobuild/reports/<step id>.verify.json`
  (never edit it) and prints `Verify: exit 0 in <s> s (…)`: copy that line to the start of a line of your report.
  A code change after it makes it void (`verified` fails); a change of a document does not.
- A run with a failing test is not `exit 0`. A failing test of this track is fixed at its cause. A test the track
  does not touch: run that file alone; when it passes alone, write it at the end of `autobuild/FINDINGS.md` (id
  `TADS-F<n>`, file, test, how many runs) and in the report, and run `save` again. A step never closes on a red run.
- A full run has the container to itself: no second test run, server, browser or other builder beside it.
- Never raise a limit, loosen, skip or remove a test, or add a retry or a timeout. A test ends in under 5 s.

**A reviewer never runs the full `pnpm verify`**: it runs the step's own checks and the three `--only` phases. When it
changed code its report has the line `Changed after the full run:` naming every changed file by full path; the gate then
accepts the older proof and the next step's full run covers the change.

## 2. Reviews owed on Fable

No agent runs on Fable (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). A brief whose "Review" says
**Fable owed** is reviewed on Opus at high effort by an agent that did not see the work. That reviewer, not the builder,
adds one line at the end of `autobuild/FABLE_OWED.md` in the form of the lines there:
`| TADS | <step id> | second look at <what the brief names> (review done on Opus at high) | git log --oneline --grep '^<step id>' |`
The gate (`owed`) asks for it after the review.

## 3. Free steps and steps that need TADK or TADH

- The title and the line `Mark:` of a brief say whether the step is free. **A free step** uses only what `main` had on
  22 December 2026 (`7cdb2546`). It imports nothing from `@erp/ads` or `advertising/transport/`, names no feature key
  `advertising.*`, and never copies, stubs or guesses a piece of them. The gate runs `free`.
- **A step that needs them** starts only when both are in `origin/main` and `main` is merged in here. The gate runs
  `needs`. The first of them, TADSS01, checks every name again and writes the differences to `docs/DECISIONS.md`
  ("TADS: names that differ from the specs"): **read those lines before you use a name of `@erp/ads` or the door**; the
  merged code wins over a brief.
- Never edited by any step: `packages/ads*/**`, `advertising/transport/**` (except `wire-types.ts` in TADSS07b),
  `advertising/funds/**`, `connectors/registry.ts`, `connectors/call.ts`, `inbox/**`, `routes/inbox-*.ts`,
  `templates/crm/**`, `tools/checks/**`, `docs/design/**`, `docs/plan/**`, `autobuild/specs/**`, an applied migration of
  another track. A need there: `STATUS: BLOCKED` with the exact need.

## 4. Rules of the track

- **No call to an advertising platform or to Stripe, no real credential, nothing that spends money, no screen, no browser
  test, no feature key switched on, no deploy.** A screen a step would need: one line in the report for
  `autobuild/UI_DEFERRED.md`.
- **Size.** At most about 770 changed lines, tests included. Table-driven tests. If it will not fit, build the first
  half whole, report `STATUS: BLOCKED` and say how to split; never cut a rule.
- **Folder.** Paths without a folder are below `packages/server/src/advertising/`; tests below
  `packages/server/test/advertising/`. `T` is `pnpm test packages/server/test/advertising`.
- **Money** is whole minor units (`bigint` in the database, a safe integer in code, `BigInt` in the arithmetic) with a
  currency. What limits spending rounds against us: costs and rates up, allowed budgets down. **A day** is `YYYY-MM-DD`
  in the account's zone, **a month** `YYYY-MM`. Every function that decides takes `now`; only `core/clock.ts` reads
  the clock.
- **Writes** only through `commitChange`, one audit row per change of state, never a token, a platform's message or another
  tenant's name in it. `commitChange` wants at least one event: where the spec names none, use
  `advertising.<subject>.changed` with ids and codes only (nothing listens; the dispatcher settles it).
- **Ids** from `newId()`. An id from outside (input, payload, plan) is looked up in this tenant's rows before use; another
  tenant's id reads as "not found".
- **`commitChange`, a claim or a definer function is never called while a request to a platform is open, and no request while
  a transaction is open.**
- **Use what exists** (builder rules 14 and 15): the brief names it. The report has the line `Rule 14:` with what was used
  or looked for. No new package is expected in this track.
- Test tenants: `createTestTenant`, `purgeTenant`, `withConn`, `grantTenantFeature` of `@erp/db/testing`; a file cleans
  what it made and counts only its own rows (`docs/HOWTO.md`, "Write a test that runs beside the whole suite").
- An attack case of `test/advertising/attacks/` that your step can run is run by it: `attackCase('<id>')`.
- `docs/DECISIONS.md`: a choice of yours is one line `- <step id>: …` at the end, under
  `## Final build, track TADS` (add the heading once). `autobuild/`: only your report, `FINDINGS.md`, and what section 2 says.
- A frozen file (`packages/*/test/contract/**`, `docs/contracts/**`) is not expected to change. If one must:
  `docs/HOWTO.md`, "How to change a frozen contract", the clause and reason in `docs/DECISIONS.md`, and the reviewer lists
  the full path.

## 5. The local database, and two builders at once

- `pnpm db:migrate` and `pnpm db:migrate --target test` bring the local databases up. A migration applied once
  refuses a changed file (`MigrationChangedError`). **Until the track is merged, a mistake in one of our own migrations 4110
  to 4119 is corrected in the file itself**, then the local databases are rebuilt: drop every database listed in
  `tools/db/lib.mjs` under `databases`, `pnpm db:setup`, both `db:migrate` commands, then
  `pnpm test tools/seed/platform.test.ts` once before any other test.
- Two builders may work at once only where both briefs say so under `Beside:`, each in a worktree of its own. They share
  one Postgres, so: only one of them adds migrations; only one full run at a time; and a tree that lacks a migration the
  local databases already have rebuilds them before its database tests and before its full run (the catalog tests fail for a
  table without an entry).
- Files that make two steps not independent, whatever else they own: `packages/db/src/{tenant-tables,contract,platform-api}.ts`,
  `packages/db/src/schema/*.ts`, `packages/db/test/{tenant-rows.ts,tenant-tables.test.ts,client-role.extras.json}`,
  `packages/server/test/isolation-inputs/platform-api.ts`, `packages/server/test/isolation/client-functions.test.ts`,
  `packages/server-admin/src/{procedures/delete.ts,restore/outside.ts}`, `packages/i18n/locales/*.json`.
  Other tracks add lines there too: add yours at the end of the list they belong to, change nothing else.

## 6. The report

Line 1 `STATUS: DONE` or `STATUS: BLOCKED`; then each "Done when" item with command and result; `Verify: exit 0 in …`;
`Rule 14:`; `Deviations:`; `Provides:` (exported names with their signatures, for the next builders); `Skipped:`.
