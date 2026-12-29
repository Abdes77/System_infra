No changes needed.

Review of TWS5S09, a tenant restore never widens who may know a fact (1125185c5..1347206e1).

## What I checked

- **Tenant.** Each of the four statements of `packages/server/src/knowledge/restore.ts` names `tenant_id = $1` with `tx.tenantId`, the audit source
  included, beside the row-level policy. The hook passes only the swap's transaction and `ctx.at`.
- **A throw.** Neither the hook nor the repair catches anything, and the swap awaits the hooks inside its one change, so a throw rolls it back. This is
  from reading, and from the existing case "a replay hook that throws rolls the whole swap back"; no case makes this hook itself throw.
- **Facts.** Both audit log tables are read; the last entry that names an audience decides; only `public` to `internal` is written, one version up. In
  `packages/server/src` only `items.ts` lets a person choose an audience, and it always names it in the entry. The crawl only adds public facts.
- **Setting.** Set, reset, no row, a reset row and a value that is not one of the three are each handled. The version is above both. The insert meets the
  table's checks, and `updated_by` has no foreign key.
- **Who has the hook.** `engine.ts` loads it; the worker's job, the staff procedures and the command line all import that file. The new subpath
  `@erp/server/knowledge/restore` is one export line and a sound reason for the deviation.
- **Honest tests.** I changed `restore.ts` in four ways, one at a time, and restored it after each: no limit at the restore point, the oldest entry
  instead of the last, entries without an audience counted, a reset ignored. `knowledge-replay.test.ts` failed each time.
- The three changed assertions have the brief's values. No frozen file changed, nothing was copied, no stub, no secret, no text of a fact in a log.

## Known limits, left as they are

Both follow from the brief's rule "entries after `ctx.at`", and the builder's report names them. I read them in the code and did not reproduce them.

- **Low: a second restore after a first.** When the stricter value came from the first snapshot and the last entry is looser, a later restore to a point
  after that entry (an undo, for example) brings the looser value back. That value is the last one a person chose; no strict choice of a person is lost.
- **Low: a change in progress at the restore point.** An entry's time is the start of its transaction. A change begun before the point and committed after it is
  in neither the snapshot nor the entries read. The window is the length of that one transaction. Reading entries from a little before the point would
  close it; that differs from the brief's words, so it is for the chain session to decide.

## Commands

- `pnpm test packages/server-admin/test/restore tools/tenant-restore/test`: 14 files, 166 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run again, since no code changed (`TWS5-common.md`). The builder's log ends with `exit 0 in 1844 s`.
