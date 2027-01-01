# Review of TS6BS14b

Verify: exit 0 in 3539 s

One full `pnpm verify` on the final code (2730 test files and 116442 tests passed, 35 files and 64 tests skipped, as in the builder's run). No critical or high problem was found. One medium problem was repaired, two required behaviours got the test they lacked, and one comment was corrected.

## Found and changed

1. **Medium, correctness (F23): a migrated database could still end as "removed" for a key of another account.** `requireGone` believed the note `deletionAsked` alone whenever no migrator URL was at hand. The first run can have had that URL from its environment (`MIGRATOR_TENANT_DATABASE_URL_<ID>`). Run again from another shell, without that variable and with another account's key, the removal said "removed" while the project and its data stood. Now a database with a row in `platform.database_versions` is refused there; the sentence names the cause and `--project-gone`.
   - packages/db/src/create.ts, `requireGone`; a line in docs/DECISIONS.md.
   - Case in packages/db/test/hosts/remove.slow.test.ts: "a note alone ends no removal of a migrated database whose credential is not at hand". Before the repair: `not refused with a fixed sentence: undefined`.
2. **Missing test (F1, C9): that a refused removal takes `deletionAsked` out together with `removing`.** The code did it, but every case of a refused marked run stopped before that note was written. Leaving the note in turned no case red.
3. **Missing test (F23, C11): that the note holds only for the project it was written with.** Ignoring the project id turned no case red.
   - Both are now in "a refused removal takes the note of the deletion out too, and the note holds for its project only" (same file), which is red with either change.
4. **Comment:** packages/server-admin/src/procedures/databases.ts still said that a marked row "is dropped without another look inside it". Corrected, no behaviour.

## Checked

- Every way a removal can stop, by reading: before the mark, after it, after the note, after the drop, before the last transaction. What is dropped was looked at in the same run; a lost answer still finishes; a refused one can be ended by a certain look, a new credential or `--project-gone`.
- Repairs taken out one at a time, with create.slow and remove.slow run each time: F1, F6, F9, F21, F22, F29, the password of an existing `dispatch` role, `stands` for the left-out credential, and the look for another database in the project. Each turned at least the case named for it red. F14, F19, F20 and the refusal of `set-credential` were checked by reading, against the failing lines in the builder's report.
- `erp_admin` can write neither the marks nor `removed_ref`: 3013 grants named columns only, and placement.test.ts shows `42501`. The body of `databases_state_guard` in 3016 is that of 3012 with one rule more; no later migration replaces it.
- F9 and F21: a creation on an empty server of its own, and one that goes on after a stop, still pass.
- `F12: left` is right: TS6BS16 writes the section. No finding of this step is answered `wrong` or `not reproduced`.
- `findings TS6BS14b` and `frozen`: ok. The 18 gate files: 397 tests passed, none skipped. `pnpm check` and `pnpm typecheck`: exit 0.
- No frozen contract file was changed by the step or by this review. No file was copied from elsewhere, so THIRD_PARTY.md needs no row.

## Left as it is

- A creation that broke off without a stored credential, after `deletionAsked`, still ends as removed with a key of another account. The brief accepts it: no tenant's data is in it, and `removed_ref` keeps the project's id.
- For TS6BS16: when a project was deleted by hand before the first removal and a credential is stored, the refusal is "could not be looked at, so nothing was dropped" with the login's code. It does not name `--project-gone`, which is the way on; the runbook should say so.
