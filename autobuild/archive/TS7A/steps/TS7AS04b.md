# TS7AS04b · Migrations that write rows: the copy owns the row data

## Outcome

`pnpm standby:migrate` runs every migration on the standby first (design 2.4). A migration that inserts
rows into a published table (28 migration files contain an `insert into`) then writes them on both
sides: the primary's replicated insert collides with the standby's own row and `disable_on_error` stops
the copy; a new seeded table collides at its first copy. After this step every migration in the
repository, and any later additive one, leaves the pair streaming and equal: rows of published tables
come only from the primary. The fix lives in `tools/standby`; migration files stay unchanged. TS7AS05 to
TS7AS10 are built already: this step fits into the code as it is now.

## Read

- `autobuild/reports/TS7AS04.review.md` (problem 2); lines TS7AS04 and TS7AS10 of `docs/DECISIONS.md`
- `docs/design/part-31.md` sections 2.4, 2.5, 2.9
- `tools/standby/migrate.mjs`, `sync.mjs` (`standbySync` with `skipNotSetUp`, `assertSameDatabase`,
  `publishedTables`, `subscriptionExists`), `config.mjs` (`requireSource`), `tables.mjs` (`standbyTables`,
  `tableDigests`), `watch.mjs` (`standbyResume`), `pg-local.mjs` (`waitFor`); tests `migrate.test.ts`,
  `migrate.slow.test.ts`, `support.ts`, the `standby:migrate` cases of `no-leak.test.ts`
- `.github/workflows/ci.yml` job `migrate`; `tools/checks/ci-workflow.mjs`, its fixtures and test

## Owns

- `tools/standby/migrate.mjs`, new `tools/standby/seeds.mjs`; new tests `seeds.test.ts` (fast) and
  `migrate-seeds.slow.test.ts`; additions to `no-leak.test.ts`
- `migrate.test.ts` and the four `standby:migrate` cases of `no-leak.test.ts`: set-up only. Their pairs
  are unreachable and their migrator injected, so replace the new database work there (`vi.mock` of
  `../seeds.mjs`, an injected option). No `expect` line is removed or changed.
- `ci.yml` job `migrate`, the rule `standbySecrets` of `ci-workflow.mjs`, the fixtures, its test: below
- `docs/DECISIONS.md`: new lines at its end

## Do not change

`packages/**` (migrations included) and every other test of TS7AS01 to TS7AS10. `migrate.slow.test.ts`
sees the subscription enabled at every moment of a run: **the copy is never disabled or paused.**

## The mechanism (decided; if the server proves a detail wrong, say so in DECISIONS)

Facts (PostgreSQL 16): a replicated UPDATE carries the whole new row, and an UPDATE or DELETE whose row
is missing on the subscriber is skipped. So the standby's own updates converge when the primary's arrive;
only its own inserts collide. An own insert is a row the migration wrote whose key the primary lacks.

`standbyMigrate` with pairs, `seeds.mjs` doing the new parts:
0. **Look first.** Read `standby.state` and the subscription of each pair (`assertSameDatabase` before).
   - role `standby` of this pair with its subscription: this pair is marked and purged below;
   - role `none` without subscription (before the first `standby:init`): migrated and skipped as today,
     never marked, never purged. A wrong address can name a live database, so no row is ever deleted there;
   - anything else (a primary, another pair, no subscription), or unreachable: refused, nothing changed.
1. **Mark.** `comment on subscription …` as `erp_replicator` (tried: the owner may, `erp_migrator` can read
   it with `obj_description(oid, 'pg_subscription')`) holds JSON `{ phase: 'migrating', boundary }`,
   `boundary` = `pg_current_xact_id()` of the standby. A mark left by an earlier run keeps its boundary: a
   run that stopped or was killed is finished by the next one.
2. **Migrate the standbys**, as now. A failure stops here; the mark and the seed rows stay (a later file
   may need them) and the copy streams on. If no file was applied and there was no earlier mark, clear the
   mark and skip step 3: a run without a migration scans nothing.
3. **Purge.** In every table of `standbyTables` on the standby (a new table included) take the rows whose
   `xmin` is at or after the boundary (safe across wraparound), look up their keys on the primary in pages
   as `erp_replicator` through `requireSource(pair)` (BYPASSRLS; `erp_migrator` would miss tenant rows),
   and delete those the primary lacks; a table the primary lacks counts as all absent. Rows that arrived by
   the copy exist on the primary and are kept. Row security off, children before parents. The deletes and
   the mark `{ phase: 'purged', files }` are one transaction. A failure, a refused delete included
   (`template_versions_published_guard` refuses some), stops before the primaries.
4. **Migrate the primaries**, then `standbySync`, as now. A failure leaves the mark `purged`: the last line
   says to run again and not to switch over before (the standby lacks rows its applied files seed).
5. **Clear the mark** once the standby has applied the primary's position after step 4 (`waitFor`, at most
   60 s; past it the mark stays, the run still succeeds and the next one clears it).

`seeds.mjs` exports `pendingSeeds(sql, pairName)` (`null` or `{ phase, files }`): TS7AS11a makes the switch
read it. `standby:resume` on a mark `migrating` names `pnpm standby:migrate` in its output.
Say in DECISIONS why this is right for: existing-table and new-table seeds, `ON CONFLICT DO NOTHING` and
`DO UPDATE`, updates, `gen_random_uuid()`/`now()`, a unique key besides the primary key, a table without
a primary key, and a kill at any point. Record the limits: an app insert of a seed's key in the same
seconds disables the copy (loud, `standby:resume`); a migration that deletes rows (none does today
outside a function body). Never `alter subscription … skip`.

## The secret in CI

Job `migrate` gets the env line `STANDBY_SOURCE_URLS: ${{ secrets.STANDBY_SOURCE_URLS }}`; `ci-workflow.mjs`
requires it like the other two. It runs only on a push to main; pull requests never run it. An unset
secret is empty and must not fail a run:
- none of the three set: exactly `pnpm db:migrate`, as today (a test);
- `STANDBY_URLS` and `STANDBY_REPLICATOR_URLS` set, the source not: exit 0 for a pair not set up yet and for
  a run that applies no file. Only the purge of a pair that is set up needs it: without it the run stops
  before the primaries naming `STANDBY_SOURCE_URLS` (going on would stop the copy), and the next run with
  it finishes.

The six fixtures whose test demands exactly one error (`push-*`, `pull-request-branch-filter`, `migrate-*`)
get the new line; a new fixture `migrate-without-standby-source` lacks only that line.

## Tests

- `seeds.test.ts`: the decisions without a database: the three kinds of pair, which keys go, delete order,
  mark read, kept, refused when malformed; a missing source as above.
- `migrate-seeds.slow.test.ts`: an initialised pair, a writer on the primary all the time, extra files that
  seed an existing table (one row with `gen_random_uuid()`, a second unique key), seed with both
  `ON CONFLICT` forms, update a row and create a seeded table with a child table. Afterwards: subscription
  never disabled, every table `r`, `tableDigests` equal once caught up, the primary's values on the
  standby, no mark. Then: a file failing half-way, a purge that throws once, primaries that fail once: each
  leaves the copy enabled and the mark, and the next run ends equal without mark. A pair of role `none`
  that holds rows keeps every row.

## Track rules

- Targeted `pnpm test <paths>` and `pnpm typecheck` while working. At the end one full `pnpm verify` to its
  end, in the background with output in `.tmp/verify.log`, waiting in sleeps of at most 9 minutes, after
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`. The report has a line of its own that starts
  `Verify: exit 0 in <n> s`, written only after a run that ended so; the gate does not run it again. A red
  test outside the track: name it in the report as finding `TS7A-F<n>` and run again. The reviewer does the same.
- Waits are `waitFor` conditions, never fixed sleeps. Cluster tests are `*.slow.test.ts`; fast tests reach
  a refused address as `127.0.0.1:1`. Never raise a limit; never skip, drop or loosen a test.
- Reuse before port, with lines `- TS7AS04b: reuse existing <thing> instead of port (<why>)`. A duplicate
  is a MUST finding. Every printed line goes through the cleaner; the mark holds file names, no secret.
- Report the seconds the fast tests add and the slow folder's wall time (before: 23 to 28 s). Stop every
  cluster: `pgrep -fa '[.]tmp/standby/'` prints nothing and `.tmp/standby` is empty.

## Done when

- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0, and the report has the
  line `Verify: exit 0 in <n> s` of one full `pnpm verify`.
- `pnpm test tools/standby/test tools/checks/test/ci-workflow` passes.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test` passes, the new file included, nothing left running.
- No migration file changed; no `expect` line removed from `migrate.test.ts` or `no-leak.test.ts`.
- `docs/DECISIONS.md` has the mechanism, limit and reuse lines, and no line of it is removed.

## Out of scope

What the switch does with the mark (TS7AS11a); documents, the runbook line on the secret (TS7AS13).
