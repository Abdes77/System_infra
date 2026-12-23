# Review of TS6BS05, with the whole of TS6BS04

One problem found and fixed, in a test of TS6BS04. No change to the adapter, the region map, the client or the stand-in.

Verify: exit 0 in 1658 s

(`.tmp/ts6bs05-review-verify.log`, after the change: `Test Files 1811 passed | 28 skipped`, `Tests 72624 passed | 51 skipped`.)

## Found and changed

1. **Medium: a racy test that this step's gate runs beside its cause.** In `tools/neon-mock/test/server.slow.test.ts` the case "makes, reads and deletes a branch on a created project, without a database of its own" compared the number of all `erp_neon_…` databases on the server before and after. Since this step, `packages/db/test/hosts/neon.slow.test.ts` makes and drops such databases in the same vitest run.
   - Evidence: beside a second stand-in that kept creating projects, the case failed in 2 of 3 runs (`expected '91' to be '90'`). In 6 normal runs of the slow files together it did not fail.
   - Changed: the case now checks that `spawnSync`, with which `psql` starts, is not called from the first branch call to the last. This is stricter: no `psql` at all, for the read and the delete too. With a `psql` call put into the branch creation the case fails (tried and undone); beside the busy second stand-in the whole file passed twice.
2. **Low: a second race in the same file, made smaller, not removed.** In "drops leftovers older than an hour" the first creation of another file's stand-in can drop the planted old database before the case looks at it. The old one is now planted last, which leaves only the start of the stand-in between the two.

## The brief's question: two projects for one id, or a project nobody knows?

- **Two runs at once with one id: yes, in the adapter alone.** Both can read a complete list without the project and both `POST`. The brief of TS6BS10 holds the advisory lock `erp:db-create:<id>` for the whole run; its reviewer should check that `create` is called only under it.
- **A `POST` whose answer was lost: the project is found again by its name**, by `create` and by `remove`, provided Neon's list shows it by then. If it does not yet, a second project is possible. Only the real Neon can show this.
- **Otherwise no.** A `POST` follows only a complete list without the name, is sent once, and the reference is saved before anything else can fail. An answer without usable ids is not saved, but the project is adopted by its name at the next run.

## Not changed, to know

- **Neon's empty list is not proven.** If the real Neon answers a search without a match with an empty page and a new, non-empty cursor, the adapter takes the list as cut short and refuses to create. That is the safe side and what the brief asks. `pnpm test:live neon` shows it at once.
- **An adopted project keeps its suspend time and history.** Both are sent only at creation, so an id first tried as `dedicated` and then created as `shared` keeps 300 s.
- The race in `packages/server-admin/test/fleet/alert-rules.test.ts` that the builder reported was not investigated; it did not show in this run.

## Checked

- `neon.ts`, `regions.ts`, `index.ts`, `neon-api.ts`: the order of `create`, the bounds of every wait, which statuses are repeated, adoption, the name check before a delete, the parts of the owner URL against the driver (`postgres` 4.2.0 checks the certificate with `verify-full` and knows `channel_binding`), no secret or `cause` in an error, no option read before the first use, the restore source's answers from `neonPages` unchanged.
- TS6BS04: every row of its table, loopback only, databases dropped by delete, reset and close, no header kept, `psql` loaded at the first creation only, no caller's text in SQL.
- The deviations in the report are sound.
- The `tests` command of the brief with its nine files: `ok, 109 test(s) of 9 file(s) passed, none skipped`. Run before the full verify, with the changed test in place.
- The live file with `NEON_API_KEY=x`: 1 skipped. `HOST_NOT_BUILT`: not found in `packages` and `tools`. `docs/DECISIONS.md`: six `TS6BS05` lines.
- No `erp_neon_…` database and no stand-in was left after the tests.
- Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row. No frozen contract file changed.
