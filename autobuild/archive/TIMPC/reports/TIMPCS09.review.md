# Review of TIMPCS09 · Acceptance and documents

One medium and six low errors in the documents, all corrected. No code, test, template or tool was changed, and no frozen contract file or path under "protect".

Verify: documents only, check exit 0

## Found and corrected

1. **Medium: what personal data the table holds** (`docs/ARCHITECTURE.md`, "The table"). It said that no cell of the staged data is in `tenant.intake_setup`. The values of choice columns are: as options in `wishes` and `items`, and in the maps of `plan_before`. The comments in `4010_intake_setup.sql` say so too.
2. **Low: a restore** (same section, "After a restore"). Two things were missing:
   - The staged tables are `stale` after a restore, so `settle` is refused until the source was read again. Tried: a copy of `packages/server-admin/test/restore/intake-setup.test.ts` without the line that sets them `ready` got `VALIDATION` `unknown_source` in two of its three tests. The copy is deleted. That `revert` refuses in the same way I read in the code.
   - The way back is closed for two different reasons in the two cases. The text gave one for both.
3. **Low: the way of a client was not complete** (same section).
   - `builder.publish` also needs the last `rev` as `expectedRev`.
   - `save` was "refused as above", which wrongly took in `no_plan`; `required` and `too_many` of the look were missing.
   - Nothing was said on what to do at `names_open`, `no_plan`, `nothing_settled`, `draft_rev`, a `stale_base` of a publish, or a `VALIDATION` of `settle` and `revert`.
4. **Low: `made` and `undo`** (same section). `made` also holds every object with an item's own id. A `rollback` also needs a `base_version`.
5. **Low: "Left to TIMPC and the builder"** (TIMPCB's section) still told the load to pick or join the values of two columns in one field, and to match a mapped stage by label. TIMPC made both unnecessary: no two columns of a table fill one field (`takenIn`), and settling finds the options itself (`optionFinder`).
6. **Low: the whole local run** (`docs/BUILD_REPORT.md`). Corrected from `/tmp/TIMPCS08-verify.log`, which I read: `exit 0`, static and 8 shards, no browser suite. Shard 2 was run again after the restart. Shard 5 was red once, with 3 tests of `swap.test.ts`, and green when repeated. It ran before the last merge of `main` and before this step, and the section says so. Also added: `main` has repaired `archive.test.ts` since (74eb590de0).
7. **Low: the reason for P24** (`docs/DECISIONS.md`) said that `main` has no other place for workspace settings. It has `money.entities` by now (D20). The reason is now that of the design.

The report of the builder still says that no green whole run was known when it was written. That was true then, so I left it.

## Checked

- Both new sections, statement by statement, against `setup.ts`, `setup-wishes.ts`, `setup-settle.ts`, `template-setup.ts`, the contract, the migration, `store.ts`, `intake-sweep.ts`, the restore test and the test client.
- The new lines in DECISIONS against `DIFFERENCES.md` and P1 to P25 of the design. D1, D3, D6, D8, D9, D20 and D30 have no line of their own: they changed nothing against the design, or an earlier line says it. D25 is under TIMPCS04a.
- The numbers:
  - KIMP44 run anew: `3 types, 10 fields, 13 options, 17 cuts, 0 open, 0 doubled`, 44 tests passed.
  - K1 and K2 compared with `autobuild/kpi.json`, which the commands write. I did not run them again; the gate does.
  - Deleted files: none. `.env.example` is as in `main`. One migration.
- Commands after my changes: `pnpm check` exit 0; `kpi-log.mjs KIMP44`, `findings.mjs --report`, `report.mjs` and the step's path and report checks exit 0.
- **Not green yet when I looked:** GitHub's run on `43f2e27ca7` was still under way, so `timpc-checks.mjs verify TIMPCS09` fails until it ends. The gate reads it.
