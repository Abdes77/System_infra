# TS10BS12a · migration 3814, the restore functions refuse the websites, their versions, approvals and flags

**When: after TS10A is merged into this branch** (the merge is the orchestrator's, not a step). If
`autobuild/archive/TS10A` is missing, the step was started too early: change nothing and report `STATUS: BLOCKED`.
Migrations 3300 and 3301 never change. TS10S (the staff procedures) may still be missing: nothing here needs it.

## Outcome

The restore functions, which run as `erp_migrator`, can no longer write `tenant.sites`, `site_versions`,
`site_approvals` or `site_flags` for `erp_admin` (board order 240), and a test finds the next table of that kind. A
restore works as before.

**Why now.** The four tables come with track TWS1 (branch `claude/final-build-tws1`, migrations 4502 to 4508), not yet
in `main` nor here. There a trigger lets a website go online only with a person's yes for exactly its content, and
refuses a yes written by `erp_admin`; the same trigger lets `erp_migrator` pass, for the purge. No right is revoked,
so point 4 of the rule answers `replace`, and `erp_admin` could plant a yes nobody gave. They are of kind `keep`: no
restore ever stages them.

## Gate note (CHAIN_C.md, difference 8)

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `lint` and `check`, not the full
`pnpm verify` (longer than its 1,000 s limit here); it asks for proof that you ran it. Last, when all else under "Done
when" passes, run `pnpm verify` once to its end (in the background, then wait; 15 to 30 minutes). Only when it exits
0, write a line of its own in the report, exactly:

    Verify: exit 0

A failing test is not `exit 0`: fix the cause when it is yours; run one you did not touch alone, and when it passes
alone, name it in the report and run `pnpm verify` again. Change nothing after the green run. `pg_ctlcluster 16 main
start` before any database command; leave no process of yours running. **A reviewer** who changed something runs this
step's tests and the three `--only` commands instead.

## Read

- `packages/db/migrations/tenant/3813_restore_rule_country_packs.sql` (the rule as it stands, whole) and the comments
  of `3811_restore_rule.sql` and `3812_restore_rule_placements.sql`
- `packages/db/test/restore/rule.test.ts` (whole); `packages/db/test/restore/functions.test.ts` lines 28 to 100 and
  the cases "replaces every table of A" and "refuses a real table whose name starts with audit_ or outbox_, and takes
  any other"
- `packages/server/test/isolation/tenant-restore.test.ts` lines 1 to 215 and the case "restore_stage_put and
  restore_swap refuse audit_log, outbox, ..."
- `packages/server-admin/src/restore/stage.ts` (`STAGED`: a table of kind `keep` is never staged);
  `packages/db/src/tenant-tables.ts` (the kinds)
- `git show origin/main:docs/design/part-45.md`, section 4
- `docs/contracts/tenancy.md` §2.5; `docs/HOWTO.md`, "How to change a frozen contract"

## Owns

- `packages/db/migrations/tenant/3814_restore_rule_sites.sql` (new)
- `packages/db/test/restore/rule.test.ts`, `packages/db/test/restore/functions.test.ts`,
  `packages/server/test/isolation/tenant-restore.test.ts`: only what is named below
- `docs/contracts/tenancy.md` §2.5; `tools/contract-frozen.json` (written by `pnpm contract:record`) and the record
  line it prints, filled in, at the end of `docs/DECISIONS.md`
- `docs/DECISIONS.md`: lines `- TS10BSnn: ...` at the end of the section of track TS10B

## Do not change

- Every other migration, 3810 to 3813 among them; `packages/*/src/**`, `TENANT_TABLES` too (the four are entered by
  TWS1); the folders `test/contract`; an expectation of an existing case for a table there is today

## Interfaces

No package search (platform-specific).

**3814** re-creates `tenant_fn.rule_of_restore` with `create or replace` and the whole body of 3813 (same signature,
`stable`, search path, no grants) and one change: point 1 also refuses `sites`, `site_versions`, `site_approvals` and
`site_flags`. The name is refused whether or not the table exists. The comment at the head says what stands under "Why
now". If a merge brought another 3814, take the next free number and say so.

**Decided, do not widen it:**

- *No general rule "a table with a trigger is refused" in the function.* It was considered. The function does not know
  the kind of a table, and part 50 brings tables of kind `restore` with such a trigger (finished checklists): they
  would be refused, and with them every restore. The test below knows the kinds.
- *The other `keep` tables stay as they are.* Checked on 24 December 2026: on this branch the rule answers `replace`
  for 26 of them (mail, inbox, portal, webhooks and the like); none has a trigger, a revoked right or a policy of its
  own, so `erp_admin` may do directly all the functions would do for it. On TWS9's branch `payments`, `payment_events`
  and `payment_refunds` lose `DELETE` by a revoke: point 4 refuses them. TWS1's `site_images` and `site_outcomes` have
  neither trigger nor revoke. For the `keep` tables of part 45 that nobody built yet the test speaks up.

**Tests first**: write them before 3814, run them on the rule of 3813 and put the failures into the report after the
words `Failed first:`. A name without a table is refused today too, so putting the four names into a list proves
nothing. Therefore:

1. `tenant-restore.test.ts`: `NEVER` gains the four names, and a new case beside the one that walks it, title as
   written: "tenant restore: restore_stage_put and restore_swap write no website, version, approval or flag". Per
   place, in one transaction as `migrator` that is **rolled back** (the functions run as their owner, so they do the
   same whoever calls them; no other session sees the tables) with `app.tenant_id` set to A: for each of the four
   names, when `to_regclass('tenant.<name>')` is null, `create table` with `tenant_id` and `id` as its primary key and
   `tenant_fn.protect`; likewise a control table `k1siteprobe`. Then for each, every call in a savepoint:
   `restore_stage_put` of a page with one row of A, `restore_swap` with the name to replace, `restore_swap` with the
   name in the merge argument. The four answer `invalid_table` three times and hold as many rows of A as before; the
   control is `accepted`, `accepted` and holds the row. Always in the order of the list, so that two runs at once wait
   for each other and never lock crosswise. Once TWS1 is merged the case runs on the real tables: use only `tenant_id`
   and `id`, and compare codes and row counts.
2. `rule.test.ts`: `catalogOf` also reads whether a table has a trigger of its own (`pg_trigger`, not `tgisinternal`).
   What the walk of the manifest asks for moves out of its loop into one function of the file (kind, whether
   `erp_admin` may write, whether a trigger is there, whether it is on the list of those left alone) with one line
   more: **a table of kind `keep` or `transient` with a trigger must be refused**. No table of today shows that line,
   so a case of its own calls the function: "a kept table that a trigger guards must be refused" (kept and transient
   with and without a trigger, `restore` with one still "replaced", the five of `NARROWED` still "left alone").
   `WHAT_TO_DO` names 3814 as the last file and gives the three answers for a table with a trigger that lets
   `erp_migrator` pass: `keep` or `transient`: its name in point 1; `restore` or `counter`: `replace`, because a
   restore needs it; the notes and rows of a move: `leave` and a line in `NARROWED`. Today's text says `leave`
   "whatever its kind", which would keep a `restore` table from coming back.
3. `functions.test.ts`: its `NEVER` gains the four names, with a word in the comment. In all three files "3811 to
   3813" becomes "3811 to 3814".

**The contract.** `tenancy.md` §2.5: after `staff_access` and `restore_stage` in the list of refused tables also "and
the websites' `sites`, `site_versions`, `site_approvals` and `site_flags`". One line in `docs/DECISIONS.md` with the
two decisions above.

## Done when

- the report has `Failed first:` with the new case failing on 3813 (`accepted` where `invalid_table` is asked)
- `pnpm db:migrate`, `pnpm db:migrate --target test`, `--target moved --no-generated` and `pnpm check:migrations` exit
  0
- `ERP_CONTRACT=1 pnpm test packages/db/test/restore packages/db/test/contract packages/server-admin/test/restore
  packages/server/test/isolation/tenant-restore.test.ts` passes, with both titles above and every older case
- the record line of `docs/contracts/tenancy.md` names `autobuild/reports/TS10BS12a.review.md`
- no test leaves a table behind
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0, and the report has the line `Verify:
  exit 0`

## Out of scope

- The tables themselves and their triggers (TWS1); payments (TWS9).
- No screen, no new browser test, no change under `apps/` or `e2e/` (builder rule 16); no limit raised, no test or
  check made weaker or skipped.

## For the reviewer

You are the independent review (docs/REQUIREMENTS.md section 12): say in the report whether the hole of board order
240 is closed. Compare 3814 with 3813 line by line. Take the four names out of a copy of the function in a transaction
you roll back and see the new case fail. If the branch of TWS1 can be fetched, read its migrations 4502 to 4508: can
`erp_admin` plant or remove a yes, a flag or a version by another way, through any function of `tenant_fn` it may run?
Does a restore of a tenant still bring back every table it did before? Is one of the two decisions wrong for a table
on this branch? **Frozen files.** The review report must name each changed frozen file by its full path:
`docs/contracts/tenancy.md`.
