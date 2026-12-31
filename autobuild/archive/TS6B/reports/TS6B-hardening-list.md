# Hardening list of track TS6B (for TS6BS14, the FINDINGS file and the owner's list)

Read at commit 484b13803 in the worktree `read-wt`; nothing in the repository was changed. No test, server or database was run.
One exception: a small scratch script called `commandEnv` and `scrubUrlText` with made-up passwords (point A1 and A6). Every other "still open" below comes from reading the code only; where the defect was not reproduced, the point says so. Severities are my estimate, not the reviewer's.

Sources: every `autobuild/reports/TS6B*.md` and review, the TS6B lines of FINDINGS, `TS6BS14.md`, "Before stop B" in ORCHESTRATOR_NOTES, and beside them `TS6BS15.md`, `TS6BS16.md`, the prompt of the security review and PAUSED.md.

How TS6BS14 can take these: its brief repairs the lines of the security review, and lets a *serious* finding of its own in as `N1: …`. The review's prompt already asks about A1 to A3 (questions 14 to 17). So hand this list to the reviewer; what comes back as an `F<n>` line is repaired as such. The next platform migration is 3011 (3000, 3002 and 3010 exist).

## (a) Still open, worth repairing in TS6BS14

**A1 · medium · a mistyped `--target` is repeated, password included.** Shown by the scratch script.
- Where: `packages/db/src/env.ts:248`, ``throw new DbEnvError(`unknown target "${target}"; …`)``. Source: review of TS6BS12, "Seen, not changed".
- Who types a URL after `--target` sees it again on the screen and in a CI log. `scrubUrlText` removes only `postgres://` and `postgresql://` URLs: `mysql://user:password@…`, `user:password@host/db` and a password with a quote in it stay readable. The pattern of `tools/backup/run.mjs:46` misses the last two as well.
- Commands that print the message as it is: `tools/db/` parts, logs, storage, typemoves, reporting, feed-reset; `tools/isolation/probe.mjs`, `tools/config/storage.ts`, `tools/money/default-entities.ts`, `tools/jobs/rebuild.ts`, `tools/fx/load.ts`, `tools/files/move-logos.ts`, `tools/staff/owner.mjs`, `tools/rehearse/overrides.ts`, `packages/db/src/online.ts`. `db:databases` still repeats the form without a scheme. Closed already in `db:migrate`, `db:create` and `db:versions`, which refuse such a value before `commandEnv`.
- Smallest repair: in `commandEnv`, a target that contains `:` or `@` gets a fixed sentence without the value (the rule `tools/db/create.mjs:91` uses). A plain unknown name stays in the message; existing tests expect that.
- Test: `packages/db/test/migrate/env.test.ts`, `describe('commandEnv')` (line 174): the four forms above, the message lacks the password. One command line, for example `db:storage`, in `packages/db/test/registry/no-leak-commands.slow.test.ts`.

**A2 · medium · the removal does not see rows whose tenant has no row in `hosting.tenants`.** Read, not reproduced.
- Where: `packages/db/src/create.ts:632-685`, `requireNoTenants`. It walks the rows of `hosting.tenants` and looks into schema `tenant` only for those tenants. A row in schema `tenant` of any other tenant is not counted, and the database is dropped. Source: report of TS6BS10a, "What is left", and its review.
- Not known: whether such rows occur. They would be rows not written since migration 3001 whose customer also has no row in `platform.tenants` (one that has is refused earlier, "still serves tenants").
- Smallest repair: in the same rolled-back transaction, lift the force on each table of schema `tenant`, with `row_security = off`, and refuse when a table holds a `tenant_id` that is not in `hosting.tenants`.
- Test: `packages/db/test/hosts/remove.slow.test.ts`, beside line 220 ("an active tenant of a deleted customer with one row left in schema tenant"): the same row without the hosting row is refused and the database is still there.

**A3 · medium · the mark `removing` is not guarded against SQL typed by hand.** Read, not run.
- Where: `packages/db/migrations/platform/3002_database_placement.sql:113-128`, `platform.databases_state_guard`, looks at tenants only. `setDatabase` (`packages/db/src/registry-write.ts:268-293`) and the staff procedure refuse a marked row; a direct `update platform.databases set state = 'active'` does not. A later removal then skips every look (`packages/db/src/create.ts:884-886`).
- Smallest repair: migration 3011, `create or replace` of the function: refuse a state other than `retired` while `old.provider_ref ? 'removing'`. The removal's own last update does not set `state`, so the trigger does not meet it.
- Test: `packages/db/test/registry/placement.test.ts`, `describe('platform.databases_state_guard …')` (line 436): the direct update of a marked row is refused.
- The security review decides whether this is wanted (its question 14).

**A4 · low · an archive run can end `done` without a drop** (this is TS6B-F5 (a)). Read, not reproduced.
- A sharper sequence and test: TS6B-isolation-candidates.md, "A4".
- Where: `packages/db/src/archive-drop.ts:131-165`. The mark `dropping` is written before the connection and stays after a failure. When the credential is then replaced by one of another database that lacks the month, the run answers `not_archive_part`, finds no part, and ends `done`. The month stays in the real database: no data is lost, but nobody is told.
- Smallest repair: for a sealed URL, compare the database's own id (`readDatabaseIdentity`, `packages/db/src/migrate.ts`) with the run's id before the drop; on a difference answer `error` and leave the run `copied`. `packages/db/src/generated/apply.ts` (TS6BS09b) does the same check already.
- Test: `packages/db/test/migrate/owner-lists.slow.test.ts`, after line 516: the mark set, the credential of another database stored, expected an error line and a run still `copied`. The legitimate case in `packages/server-admin/test/lifecycle/archive.slow.test.ts:224` (dropped, then stopped) must still end `done`.

**A5 · low to medium · a credential is not tied to its database when it is checked.** Read, not reproduced.
- Where: `packages/db/src/registry-write.ts:203-228`, `requireSafeRoles`, checks login, rights and user name of `client` and `admin`, not which database they reach. `setCredential` (line 300) stores a credential for a database that is already open without any login. Source: report and review of TS6BS06.
- What stands behind it: tenant transactions pass `hosting.enter`, which answers `DATABASE_MISMATCH`. The purge calls do not pass it (T11F-close-4 (4) in FINDINGS).
- Smallest repair: in `requireSafeRoles`, as that login, call `hosting.enter` with the row's id in a rolled-back transaction; call the check in `set-credential` too when the row is `active` or `draining`.
- Test: `packages/db/test/hosts/registry-write.slow.test.ts`, a new case "a client credential that reaches another database".
- `left` is a fair answer: TS6BS16 already writes the open-database half into the threat model. The reviewer decides (question 3).

**A6 · cosmetic · `pnpm db:create` says "the owner URL must start with <url> or <url>".** Shown by the scratch script.
- Where: the sentence of `packages/db/src/hosts/postgres.ts:50` runs through `DATABASE_URL` in `packages/db/src/url-scrub.ts:16`, which also matches a bare `postgres://`.
- Smallest repair: reword the sentence without the slashes. The scrubber stays as it is.
- Test: the refusal case of the command in `no-leak-commands.slow.test.ts` expects the readable sentence.

**A7 · trivial · a wrong comment.** `packages/server-admin/src/lifecycle/export.ts:9` says `exportSourceFor` decides; the decision is `sourceOf` (`branch.ts:95`), which also asks whether the environment names the database. Comment only, no test. Source: review of TS6BS09a.

**A8 · low, tests only · two standby variables have no mutation row.** The rule "job migrate has…" in `tools/checks/ci-workflow.mjs` covers `STANDBY_REPLICATOR_URLS` and `STANDBY_SOURCE_URLS`, but `tools/checks/test/ci-workflow/ci-workflow.test.ts:618-622` mutates only `STANDBY_URLS`. Add two rows like that one. The reviewer of the final T11F merge tried both in a scratch script; both were refused.

**One question for the reviewer, from my own reading, in no report, not proven.** `setDatabase` runs its gate only for `--state active` and `--accepts-new true` (`registry-write.ts:249`). So `pnpm db:databases set --state draining` on a `preparing` row passes no gate, and `databases.update` seems to check versions only when it opens a `disabled` database, so `draining` to `active` would pass too. It fits question 16 of the prompt. Nobody has tried it. (A9. The staff half with its test: C2 of TS6B-isolation-candidates.md.)

## (b) For autobuild/FINDINGS.md

### New lines, ready to paste

```
- 2026-12-24 (track TS6B) (TS6B-F6, for TS6D): `purgeTenantBatch` (packages/db/src/purge.ts:41) always empties the database that `platform.tenants.database_id` names (cached up to 60 s). autobuild/specs/TS6D/SPEC.md (Q30.57) and docs/design/part-30.md tell a move to empty its source, or the target of an aborted move, with it: that would delete the tenant's live rows. Nothing calls it so today, and the function's comment warns. Repair before Q30.57 is built: a form that names the database and refuses the tenant's current one.
- 2026-12-24 (track TS6B) (TS6B-F7, for TS6D): the phase of the generated tables (packages/db/src/generated/apply.ts) reads each tenant's `database_id` once at its start. A tenant moved while it runs can have `ddl_pending` cleared at its old database, unless the platform row's `updated_at` changed meanwhile. No tenant moves today; read, not reproduced. autobuild/reports/TS6BS09b.review.md.
- 2026-12-24 (track TS6B) (TS6B-F8, for TS6E): a `NEON_PROJECT_ID_<ID>` that names the wrong project is not noticed: neither packages/server-admin/src/lifecycle/branch.ts nor packages/db/src/snapshot.ts compares the own id in `hosting.settings` of the snapshot with the database asked for. Q30.81 changes where the project id comes from, but does not ask for this check.
- 2026-12-24 (track TS6B) (TS6B-F9, for TS6C, low): one bad database silences alert rules for the others. An admin credential that does not open stops `partitions_short` and `default_rows` for every database (`partsDatabasesOf`, packages/server-admin/src/lifecycle/alert-rules.ts:141), and one unreachable database stops `worker_down` (the loop over `queueOf`, packages/server-admin/src/fleet/alert-rules.ts:173). Repair: catch per database and go on. Read, not reproduced; autobuild/reports/TS6BS09a.review.md.
- 2026-12-24 (track TS6B) (TS6B-F10, for the keeper): tools/neon-mock/test/server.slow.test.ts, "drops leftovers older than an hour at the first creation, and no younger one", can fail when another file's stand-in makes its first project between the planting of the old database and the first check. TS6BS05's review made that window smaller, not zero. Not seen to fail since.
```

### Lines that need an added word (the old text stays)

- **TS6B-F3**: closed by 1dfc31f3c (the nested sample run no longer repeats the global setup; `tools/kpi/test/sample.vitest.config.mjs`).
- **TS6B-F5**: (b) is closed at merge 2468564bf by the test "names the copied month of a database that went out of use, and leaves it" (`owner-lists.slow.test.ts:560`); (a) is A4 above; (c), (d) and (e) still hold.
- **TS6A-F1**: closed by TS6BS06 (507818c78): opening a database logs in with the stored `client` and `admin` credentials (`registry-write.slow.test.ts:139` and on).
- **TS6A-F2**: closed by TS6BS08 (72332a4ef): the job `migrate` runs `standby:migrate --all`, then `db:versions --gate`; the workflow test refuses a job without them.
- **TS6B-F1, F2, F4** still hold: the tests they name have not changed in the way that would close them.

## (c) For docs/HUMAN_TODO.md, only a real host or the owner can settle it

Section "Creating databases (track TS6B)", which TS6BS16 writes. Its brief already has the first two and the RDS instance itself; the rest is new to it.

```
- **TS6B-1** (Claude, at go-live, with the stored key) Run `pnpm test:live neon`. First check that the key belongs to the Neon organization (a personal key needs an `org_id`, which is not sent), that the plan keeps 30 days of history, and its project limit. Not known from the stand-in: how the project list ends, and whether a project whose creation answer was lost appears in it.
- **TS6B-2** Give each platform (production, staging) a Neon organization of its own, or never use one database id on both: a project is found by its name `erp-<id>`.
- **TS6B-3** (Claude, with the first database on a real server) Check there what the local server cannot show: the certificate check (`verify-full`; Amazon RDS needs its root file in `NODE_EXTRA_CA_CERTS`); whether the owner may create `erp_backup` with `BYPASSRLS`, and that `pnpm db:create` says so when not; that the host's own roles and extensions do not make the comparison with `main` fail; that TEMP is revoked where the host's role owns the database (as in item 3.1, TSEC1); that a second database on the same server is noticed.
- **TS6B-4** (Claude, at the first release after the merge) Read the first hosted runs of the jobs `migrate` and `generated-migrations`: the changed workflows have never run on GitHub. They need the secret of TS6A-1.
- **TS6B-5** Before the first database that only the registry knows: add `DATABASE_SECRET_KEYS` to the daily `pnpm db:parts` of item 6.T11A-2. Without it the run cannot open that database.
```

Statement logging off during a creation (role passwords would land in the server's log) is an operator rule; TS6BS16 has it for the runbook.

## Owned by a later step already, so in none of the four groups

- **TS6BS15**: browser suites, acceptance and KPI readings on the final tree.
- **TS6BS16**: the runbook for creating, retiring and removing; the threat-model rows; the HOWTO sentence "`--all` comes with TS6B".
- **TS6C**: jobs, the feed's expiry and the nightly copy do not reach a database only the registry knows. **TS7C**: a standby for such a database. **TS7B**: the join (J1, J2 in the notes) is still to come before the security review. The page `/databases` is in `autobuild/UI_DEFERRED.md`.

**Gaps: reports asked for these, and no brief names them.**
1. TS6BS16, RUNBOOK: the daily `pnpm db:parts` (lines 1936 and 1985) and `pnpm db:online` need `DATABASE_SECRET_KEYS` once the registry holds a database the environment does not name (report and review of TS6BS09).
2. TS6BS16, RUNBOOK: when the server no longer accepts a stored credential, every further `db:create` run for that id fails until `pnpm db:databases set-credential` replaces it (report of TS6BS10).
3. TS6BS16: "every database of `platform.databases`" is no longer true for the isolation check and the look at the parts, which now visit only `active` and `draining` ones: RUNBOOK 1822, ARCHITECTURE 6868 and 7331 (TS6BS09a). An added line beside each.
4. TS6BS14 or TS6BS15: `stack.slow.test.ts` and `export-full.slow.test.ts` of `packages/server-admin/test/lifecycle` were not run on the merged tree (review of the final T11F merge). No later gate names them.

## (d) Closed, with the proof

Tests are named from the code; I did not run them. The reports record their passes.

| # | Point | Closed by | Proof |
|---|---|---|---|
| D1 | Full verify owed on merge 2468564bf | run on that commit | PAUSED.md:37: exit 0 in 1,794 s, 76,465 tests |
| D2 | A type move in a registry database is never made (review of main's merge; TS7B-F3) | TS6BS09b, 524390daa | `generated/registry.slow.test.ts:286, 307, 326`; `migrate/all.slow.test.ts:372` |
| D3 | A generated table left uncompared without a word | TS6BS09b review, eeaee7292 | `generated/registry.slow.test.ts:500` |
| D4 | The workflow check lets `continue-on-error` or another `if:` through | 2468564bf | `tools/checks/ci-workflow.mjs` compares byte for byte; both live files equal their copies (`cmp`) |
| D5 | Archive runs finished only for databases of the environment | TS6BS09, 2509700ce | `owner-lists.slow.test.ts:516` |
| D6 | No lock in the host adapter, two runs at once (TS6BS05) | TS6BS10, 740d06f3b | `create.slow.test.ts:189, 330` |
| D7 | A project of another platform is adopted or deleted | TS6BS10 and TS6BS10a | `create.slow.test.ts:519`; `remove.slow.test.ts:654, 689` |
| D8 | The Neon project list cut at 100 pages without a word | TS6BS05, 59f2b1fe3 | `neon.slow.test.ts:189` |
| D9 | The gate does not check that the login is `erp_<role>` | TS6BS06 review, a4b7ef6ba | `registry-write.slow.test.ts:171` |
| D10 | A local removal drops a database whoever owns it | TS6BS10a, 157a4ebf6 | `remove.slow.test.ts:492` |
| D11 | The mark `removing` changed by the command or by staff | TS6BS10a review and TS6BS13 | `remove.slow.test.ts:348, 392, 402`; `server-admin/test/databases.test.ts:323, 337, 344` |
| D12 | A broken creation opened in two steps | TS6BS13 review, 6893f9934 | `server-admin/test/databases.test.ts:306` |
| D13 | An adopted project of another kind | TS6BS10 | `create.ts:414`; `create.slow.test.ts:619` |
| D14 | Passwords repeated by `db:migrate` | TS6BS12 and review | `no-leak-commands.slow.test.ts:620` |
| D15 | Alerts stopped by `preparing` or `retired` rows; an export at the platform's project | TS6BS09a, 2300fe92b | `registry-rows.slow.test.ts`; `lifecycle/branch.test.ts:443, 519` |
| D16 | The host shown in the output of `--all` | TS6BS07 review, 94aaa81f8 | `migrate/all.slow.test.ts:531` |
| D17 | Staff download links not in the tenant's log | review of main's merge, 23d61ae47 | `logged.test.ts` |
| D18 | No review for the frozen contract file of T11F | T11F's archive | `T11FS01.review.md` is there; `frozen --reviewed` exit 0 in the final merge review |

Left on purpose by a decision or a brief, so no action: `databases.list` compares the rows with each other, not with the files of the release (docs/DECISIONS.md); a refused connection ends the generated phase; `--extra platform` beside `--database` is ignored (rehearsal only); an environment database without the placements table is only a log line; a `preparing` database the environment names is still visited.
