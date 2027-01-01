STATUS: DONE

Review of TWS8S03, the lead. Nothing outside `autobuild/` and `docs/` was changed, and `docs/contracts` is untouched, so the whole verify of the built state stays valid: `verify-check.sh S03` answers `verify-check ok`.

## Found and repaired

1. **Minor: the record of what the index cannot find was not complete.** `docs/DECISIONS.md` named 16,383 words and 100,000 characters. PostgreSQL also keeps at most 255 positions of one word: a phrase is found behind 254 occurrences of one of its words and not behind 255 (tried in SQL). Added as a line at the end of `docs/DECISIONS.md`, with why the search stays as it is. No change of code: in the type of the CRM template only the name stands before the e-mail, and an entry's name has at most 200 characters.

No fault in the code was found that needed a repair.

## The frozen contract

Changed frozen files, by full path:
- `docs/contracts/permissions.md` (6.1, 6.2)
- `packages/permissions/test/contract/system-importers.allow.json`
- `packages/permissions/test/contract/system-importers.test.ts`

Their hashes in `tools/contract-frozen.json` match (`frozen ok: 54 frozen files`), and the hash of `permissions.md` is the one of its `- CONTRACT` line.

**Verdict: accepted as written; it need not be narrower.**
- The clause adds one file by its exact path, no pattern, and says what that file hands on. The code gives those four functions in a frozen object. `systemPolicy()` and the store stay inside it, and no `update`, `remove`, `list` or value of a record leaves it.
- `findLeads` and `makeLead` serve the bound type alone. `hasLead` and `holdLead` also serve the type the entry names, which is needed to finish an entry after the binding changed. Any other type throws before the store is asked.
- What comes back is ids, yes or no, and `made`, `gone` or `refused`. The errors of this file carry no value.
- Another tenant: every read and write runs in the tenant of the job's own database handle, or in a transaction of that handle, under row security. An entry that was made to name another workspace's lead does not reach it (`site-entry-leads.test.ts`).

## Judged, no change

- **Lock order.** Person, visitor, lead, entry, outcome holds in parts b and d and in letting go. `makeLead` holds the entry before its record. I followed `create`, `withCommand`, `claimKey` and the lock of a type's unique fields: the record is new, and whoever holds a unique key or a number's counter never waits for an entry. Two creations claim their keys in the same order, that of the fields. The argument holds, as long as S05 takes the entries before it empties its record. This is read, and tested for the cases in `taken.test.ts`, not proven for every setting of a type.
- **Part b over 500 ms.** Acceptable. It is one extreme case, in a worker and not in front of a person; the limit of 4 s is under that of a transaction; and a search that is not finished is tried again and never read as "nobody has it". Every other case is at 55 ms or less. These are the builder's figures; I did not measure again.
- **A lead that exists and is missed.** The makers are read before the leads, and each statement sees what is committed when it starts, so a lead that is made between the two is found. 40,000 made-up addresses and numbers with unusual letters, digits and signs, indexed and searched by the same words: none missed. What is left are the limits named in `docs/DECISIONS.md`.
- **Each `ctx.commit`.** `done`, `lead_gone`, and the change that hands the walk of `sites.entries.resume` on: each ends its work. All others use `commitChange`.
- **`settings-module.test.ts`.** No assertion got weaker. The old case stands in full on the module that has only a staff setting. For `sites`, which now has a setting of the workspace, it is checked that only `binding` is shown and counted, that the staff's setting is answered exactly as a key that does not exist, and that no row and no audit row is written.
- **Waiting up to a day.** Two rare moments leave an entry waiting for the daily walk: the binding is set just while a run that read the old one writes `no_binding`, and a lead with the same unique value is made by hand between b and c. Nothing is lost and no second lead is made.
- **`lead_gone` for the second entry of a person** whose shared lead was made and deleted before both were done: its answers are emptied too. That is the builder's recorded reading of the brief, and I kept it.

## Ran

- `packages/server/test/sites/entries`, `isolation/site-entry-leads.test.ts`, `packages/permissions/test/contract`, `procedures/settings-module.test.ts`: 18 files, 966 tests, all passed.
- `packages/server/test/isolation/jobs.test.ts`, `packages/server/test/settings-module`: 6 files, 122 tests, all passed.
- `node tools/verify.mjs --only check`: ok. `node tools/checks/frozen.mjs`: ok. `verify-check.sh S03`: ok.
- Two experiments in SQL on `erp_test`, in temporary tables.

Only read, not run: the slow measurement, the builder's mutations, K1 and K2, typecheck and lint (no code changed), and the whole verify.

One point for the track session, told in the final message.
