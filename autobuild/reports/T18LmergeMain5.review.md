# Review of T18LmergeMain5: main at 2f26226093 into track T18L

Verdict: the merge is right. One small gap that no conflict showed is repaired (uncommitted). Nothing blocks.

Read: HEAD f1548709a8, parents 6b88b7f83b (track) and 2f26226093 (main), base 37dc321c4c.

## Changed frozen files

- `docs/contracts/permissions.md`, 06babf68 (the change line in `docs/DECISIONS.md` that names this report).
  Rebuilt from git: the merge commit 74f0961c03 has the parents 55521e7921 (text 49753e65) and 5656e4d24a
  (text 60e3fab8); their base holds 41d8bd72. A three-way merge of the three texts has no conflict and gives
  exactly 06babf68. So it really is only 49753e65 joined with main's 60e3fab8: nothing added, nothing lost.
  Turning the merge line into a change line is right, because main's line for e9b143bd names 60e3fab8 as a parent.
- `docs/contracts/permissions.md`, eee2e178 (this merge). The three-way merge of e2025761 (track), e9b143bd (main)
  and the base text gives exactly eee2e178. Against the track it adds main's clause 5.10; against main it adds the
  track's words in 5.2, 6.1 and 6.2.
- `docs/contracts/configuration.md` is main's 051b78b8 (the track never changed it). `docs/contracts/records.md` and
  `docs/contracts/tenancy.md` are the track's (main never changed them).

## Findings

1. **Low, repaired.** The check `personal-tables`, new from main, lists every server folder that decides what a caller
   gets, and forbids personal code there. It did not know `packages/server/src/ledger`, whose `reader.ts` decides who
   gets the ledger's sums. Added to `tools/checks/personal-tables.mjs`, with its case in
   `tools/checks/test/personal-tables.test.ts`. The ledger imports no personal code today.
2. **For T18LS25, not of this merge.** The start reading of K6 (T18LS01) is a shell of 320.03 kB; the newest reading in
   main's log is 348.3 kB. `t18l-checks.mjs k6 compare` allows the start plus 1.0 kB, or a ceiling line
   `- T18LS25: K6 at most <X> kB: <why>` in `docs/DECISIONS.md`, never above 350. No such line stands there yet, so
   the comparison fails until the step writes one.

## What was checked

1. **Files both sides changed (21).** Compared line by line in both directions: nothing of either side is lost, apart
   from the counts and titles that were joined on purpose. Every file that one side changed is that side's in HEAD.
   Counts: 69 restore, 75 keep, 2 counters, 9 transient, 9 guard. Client role extras: 312 entries, the union, none
   twice. The catalogs `en`, `ar-XB`, the assistant's and print's: no key lost. `audit.ts` and the isolation world
   are main's, which the track never changed. `ledger.core` stays out of both helper plans.
2. **Personal layer and ledger.** TUP5 builds no record store and no access policy, and writes no record: its writes
   go to `personal_users` only. The sweep reads a member's access through the existing `recipientAccess`.
   - `packs.test.ts` and the hook `accountPackValues` are not in this tree; they come with T18LS08b. Its list as it
     stands in c92adff4c3 already names `portal/link.ts` and `procedures/portal-links.ts`. Compared by script with
     this tree: 13 files that build a store, 13 in the list, no difference. TUP5 adds none.
     `portal/link.ts` and `procedures/portal-links.ts` only read, so neither may write accounts.
   - Refusals on posted entries, hidden fields and the full-reader rule for balances are untouched by main.
   - `personal_users`: restored like other rows; no version column, so no empty form is needed; not kept after a
     deletion; purged with the rest; left out of the export by name; in the K1 rows and the isolation world.
3. **Migrations.** Three scratch databases: all of HEAD on an empty one, main's migrations then HEAD's, the track's
   then HEAD's. The schema dumps of `tenant`, `platform`, `platform_api` and `tenant_fn` are the same lines.
   4174 still runs after 4172 in each order.
4. **Tools.** `autobuild/ab.mjs`, the K1, K4 and K6 tools and `ci.yml` are the same on both parents. The keeper's
   repairs since the base are in tests, `packages/jobs/src/testing.ts`, `tools/test/work.ts` and
   `tools/rehearse/restore.mjs`. The job names, files and commands `t18l-checks.mjs` uses exist and mean the same.
   Its commands were read, not run, apart from its usage line.

## What ran

On a PostgreSQL of its own, all passed:
- db: tenant-tables, personal-users-table, ledger-tables, retained-kinds, ledger guards, write-path exports
- records: owner callers, ledger refusals; api-contract: contract, ledger; jobs: delivery
- server ledger: reader, sums, template, post, accounts; publish-unique
- server personal: attacks, load, matrix, sweep, forget, audit-quiet
- server isolation: client-functions, tables, part-14, client-role, jobs, whole, tenant-restore
- server other: plan-keys, billing webhooks, shell entries, setting-card
- server-admin: lifecycle export, ledger-accounts, kept-kinds, delete-all (slow), personal-layer, export-delete, swap,
  other-tenants, outside, record-version, gate, logs quiet
- tools and config: personal-tables, crm-seed, crm-ledger-upgrade

The migration-order comparison was a temporary test, removed afterwards; its databases are dropped.
Typecheck of db, api-contract, server and server-admin; biome on the changed files; 13 single checks (frozen, contract,
personal-tables, record-tables, log-tables, feature-keys, settings-docs, migrations, db-access, job-account, staff-jobs,
layout, quota-sites): all exit 0. `frozen --reviewed` had one complaint, that this report did not exist yet; it was not
run again after writing it.

## Open

- Not run here, as asked: `pnpm verify`, whole lint and check, the browser suites, the KPIs. The whole run is due.
- The repair of finding 1 is in the working tree, not committed.

Joined later: the repair of `tools/checks/personal-tables.mjs` is a commit of its own. The folder is protected for the step
that is open now, so it comes into the track at the pause after T18LS20, not with this merge.
