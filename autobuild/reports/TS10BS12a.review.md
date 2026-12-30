No changes needed.

The hole of board order 240 is closed for the four website tables. Changed frozen file: `docs/contracts/tenancy.md`
(§2.5); its text matches migration 3814, and its sha256 is the one in `tools/contract-frozen.json` and in the record line
of `docs/DECISIONS.md`.

## What I checked

**3814 against 3813, by `diff`.** Only the comment at the head and the four names in point 1 differ. Signature, `stable`,
search path, owner and grants are unchanged.

**The hole, on the real tables of TWS1.** I fetched `claude/final-build-tws1` (6843bec7d) and applied its migrations 4502,
4503, 4504 and 4508 to `erp_test` in one transaction that was rolled back. The calls were made with the role set to
`erp_admin`, on a site with a flagged version:

| Attempt | Rule of 3813 | Rule of 3814 |
| --- | --- | --- |
| a yes for go-live planted with `restore_stage_put` and `restore_swap` | written | `invalid_table` twice, no yes there |
| the flag removed with an empty page and `restore_swap` | removed | `invalid_table` twice, the flag stays |

**Another way for `erp_admin`.**
- Directly, on the same tables: a yes is `SITE_NO_YES`; deleting a flag or changing a version is `SITE_ROW_FIXED`;
  `truncate`, disabling the trigger and `session_replication_role` are refused for lack of rights.
- The functions of `tenant_fn` it may run as their owner are `restore_stage_put`, `restore_stage_clear`, `restore_swap`,
  `purge_tenant` and `dated_parts_status`. Outside it, besides `platform_api` (not looked at), there are `feed.expire` and
  `hosting.enter`. By their names and the parts I read, none but the two closed here writes a single row of these tables.
  `purge_tenant` removes a whole tenant, as intended.
- It is no member of `erp_migrator` and may create nothing in `tenant` or `tenant_fn`.
- I did not look at what server code running as `erp_client` can write; that belongs to TWS1.

**The new case fails without the names.** In a temporary copy of `tenant-restore.test.ts` that puts the function of 3813
back inside its own transaction, the case failed for all four names (`accepted`, `accepted`, `stage_missing`, one row
added). The copy is deleted.

**A restore brings back what it did before.** The four names are no table on this branch, and nothing else in the rule
changed; the suites of `packages/server-admin/test/restore` pass.

**The two decisions.** Both are right for this branch. The tables with a trigger of their own here are `records`,
`record_index`, `record_type_placements`, `record_type_columns` and `records_v2`. The first four are in `NARROWED`;
`records_v2` must come back in a restore, so a general rule about triggers would have broken it.

**The tests.** Moving the questions into `askedOf` kept every older one, in the same order, and added one line. No
expectation of an older case was changed.

## Commands run

- `ERP_CONTRACT=1 pnpm test packages/db/test/restore packages/db/test/contract packages/server-admin/test/restore
  packages/server/test/isolation/tenant-restore.test.ts`: 25 files, 1,699 tests passed.
- `pnpm db:migrate`, `--target test`, `--target moved --no-generated`: 0 files left to apply; `pnpm check:migrations`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (typecheck took 0.4 s, so it
  probably came from its cache).
- No table named `site...` or with `k1` in its name is left in schema `tenant` of the seven tenant databases queried.
- The full `pnpm verify` was not run again, as nothing was changed; the builder's report has `Verify: exit 0`.

## Noted, not changed

- `docs/ARCHITECTURE.md` (part 38) and `docs/THREAT_MODEL.md` list the refused tables without the four names. The brief
  names only the contract, which is right. A later step that owns these documents can add them.
- `docs/HOWTO.md`, "restore kind" of a new tenant table, does not say that a `keep` table with a trigger must be named in
  the rule. Whoever adds one learns it from the failing `rule.test.ts`, whose message gives the steps.
