STATUS: DONE

# Review of migration 6005 and of the contract rows of TUI26S08

Independent reading; I did not see the work being made. SQL was tried in a database of my own
(`tui26_read6005`, created as postgres, every migration applied with `pnpm db:migrate`, dropped at the end).
No suite was run and no shared database was touched.

## Verdict

Migration `packages/db/migrations/platform/6005_names_begun.sql` is right and I did not change it. The contract
`docs/contracts/tenancy.md` had three rows that were not true of the bodies; I corrected them, set the new hash and
extended the clause of the CONTRACT record. One test was too weak to hold what 6005's header says it holds; I
strengthened it.

Frozen file changed: `docs/contracts/tenancy.md` (new sha256
`5e6fc3f089d913061da7a71b771f67bab1614a5d7ee3bc1cda41c37315c50327`, in `tools/contract-frozen.json` and in the
CONTRACT record of `docs/DECISIONS.md`, line 22679).

## 1. Migration 6005

- **Newest bodies: yes.** `tenant_settles` and `settling_tenants` are defined in 4534 only, `billing_deletion_begun`
  in 5991 only; 5997 and 6002 call the third and do not define it. Apart from the list of phases each body is that
  file's, character for character.
- **Nothing else lost.** Read from the catalog after all migrations: owner `erp_migrator`, `stable`, `security
  definer` for the two of `platform_api` and not for `platform.billing_deletion_begun`, the same `search_path`,
  `EXECUTE` for `erp_client` and `erp_admin` on the two and for nobody on the third. Applying 6005 a second time
  leaves all of it.
- **Null handling.** 21 shapes of a cursor (no phase, JSON null, an array, a number as phase, an empty phase, null
  marks) by 2 kinds by 5 states: the three answer what `removalBegunSql` answers, but for the mark alone, which
  counts only for the mails. No phase says nothing; an unknown id and null give false, never null.
- **The list** is `PHASES_BEFORE_REMOVAL` (`check`, `retain`, `documents`, `objects`). The phases `delete.ts` has are
  these four and `purge`, `names`, `platform`; its history has no other name.
- **No payment is lost today.** The deletion gives its mark back only in `objects` before `filesRemoved` is saved,
  so inside the four; `names` is entered from `platform` only, after the purge. In practice a deletion in `names`
  counted already by `filesRemoved`; 6005 makes the phase alone say so.
- **What did change is the direction of a mistake.** Before, a phase the SQL did not know counted as not begun (an
  event is then stored or refused and sent again). Now it counts as begun: a later release that adds a phase
  *before* the removal and no migration with it would have events ignored while the deletion may still be given
  back. See finding 4.
- **No other code or SQL** names `purge` and `platform` as the only begun phases (searched `packages`, `apps`,
  `tools`, `templates` and the function sources in the catalog).
- **Order of migrations.** 6005 needs 4534 and 5991 and nothing of 6001 or 6002. 6003 and 6004 are on no branch I
  can see. The runner applies a lower number that arrives later after 6005, so if one of them replaces one of the
  three functions, a database that has 6005 already ends with another body than a new one. To look at when they
  come: search them for the three names.

## 2. Findings

1. **MEDIUM, corrected (contract, row `billing_end_wishes_dropped`).** The row said that each wish that stands no
   more is deleted. The body (5995) keeps, while the workspace goes on, an end of staff that is on record and a
   request whose outcome is not known, and deletes nothing while a closing waits (5997). With a null id it acts on
   the wishes of every tenant, which the row did not say (`erp_client` may call it). All tried in SQL. Row
   rewritten.
2. **LOW, corrected (row `billing_end_wishes_take`).** With `lim` 0 nothing is closed, though the row said "first
   closes"; and none is handed out while the workspace is closed or the end of a closing is not settled. Added.
3. **LOW, corrected (row `billing_end_wish_failed`).** "False when nothing is to be asked any more" was not the
   rule: it is also false while a closing waits (the wish is written all the same) and for what is only to be
   looked at or kept. The reason `ends_too_early` of the same alert, opened by the other four functions, was
   nowhere in the contract. Added.
4. **LOW, corrected (test `packages/server-admin/test/lifecycle/settles.test.ts`).** It had no cursor with the
   phase `documents` alone and named the phases by hand, so an SQL list that lacks a phase of
   `PHASES_BEFORE_REMOVAL` stayed green. The cursors now come from `PHASES_BEFORE_REMOVAL` (counts 20 and 100).
   Not run as a suite. Its loop, run word for word against my database: green with 6005, red at
   `delete queued {"phase":"documents"}` with a body that leaves `documents` out. `tsc --noEmit` of the package
   and biome on the file pass.

The other rows are true of the bodies: `tenant_settles` (6005), `workspace_end` (the sentence of 6002: tried with
the notice, without it and with a debt), `billing_notices_claim` (`ended` once while stored `shut`, again after a
later `state_since`; `closed` not claimed in `names`, claimed in `retain`), `billing_end_wish` (wrong tenant, null
day, not `unpaid`, closed, closing not settled: false and nothing written) and `billing_end_wish_settled`.

## 3. The CONTRACT record

Clause and reason are right. I set the new hash, added `5997` and what this review corrected, and wrote the phases
of `tenant_settles` as the row has them.

## Seen, not changed (for whoever reviews 6002 and the documents)

- `workspace_end.cancelled` turns from true to false when the subscription left behind ends late and no end was
  asked for on it: the one that was over last decides, as the contract says. No day moves, but the billing page
  reads that column.
- The rule of 6002 reads `claimed_at` of the notice `ended`. A second claim of a mail that failed moves it, so an
  end within that hour counts as a new end.
- `docs/RUNBOOK.md` lines 5073 and 5108 (older than this step) still say "`purge` or `platform`" for "do not
  reopen"; `names` is missing there. The code refuses the reopening whatever the text says.

## Not checked

- No vitest suite and no `pnpm verify`: the test databases were in use. `ended-sweep.test.ts` was only read.
- The TypeScript callers of the five functions, and the four that have no row (`billing_end_next`,
  `billing_end_asking`, `billing_end_at_once`, `billing_end_pressed`).
- `workspace_end` beyond the sentence of 6002; two callers at once (`skip locked`); 6003 and 6004.
- The other documents of the step.
