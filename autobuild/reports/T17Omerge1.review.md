Verdict: approved

Independent review of the merge commit 8645b99257 (parents 821a6b1bd, track T17O, and 4117a9995, main).
The reviewer did not see the work. Method: git, reading, and psql in a scratch database of its own (all tenant
migrations of the commit, dropped afterwards). Vitest and `pnpm verify` were not run (a full verify ran beside it).

# (a) The merge
- Outside `autobuild` it differs from main in 20 files. The lines of main that are gone are two comments reworded
  (`.dependency-cruiser.cjs`, `not-compared.test.ts`), the end of two feature-key filters (one key more), the title of
  the feature-key test (one key more) and the list of functions with run-time statements (one name more).
- `docs/DECISIONS.md` and `autobuild/FABLE_OWED.md` only gained lines. `.claude`, `ab.mjs`, `RULES.md` and `kpi.json` equal main.
- No conflict marker is left. Every file the track changed since the merge base is still changed in the merge; the
  track's rules, hooks, schemas and their tests are byte for byte those of 821a6b1bd.
- `tools/test/count-baseline.json`: every file entry of main is there with every title but the renamed one; no count is
  lower; `skipped` is still 86; the sum of the files is the total (145,916). The counts of the new files were not run here.

# (b) The line guard 1700

Compared with `document_line_guard` of 1515 on two equal tables, 41 statements each, under a draft, posted and reversed
parent, `erp.document_write` off and on, as `erp_client` and `erp_admin` (no difference between the two roles).

- **Move to another tenant:** 8 forms (update, upsert, upsert in the condition, plain, MERGE, CTE, RETURNING that sets the
  tenant back, with a new line id), the other tenant holding a draft with the parent's id: 42501 in every state.
- **Own attack, the early return:** a statement that changes `app.tenant_id` but not the row's tenant makes the guard
  return early. Six forms, also an empty setting and a RETURNING that sets it back: row security refuses all with 42501,
  because its check runs after the trigger with the same setting. The same for an insert.
- **Roles:** only `erp_migrator` passes. The app roles cannot take that role, disable or add a trigger, set
  `session_replication_role`, truncate, make temporary objects or replace the function. `erp_client` can run no
  `security definer` function of the tenant schemas.
- **Fixed rows:** with `extra_float_digits = -10` and another `IntervalStyle`, a change of a double, a real, a numeric scale
  (1 to 1.00), a number in jsonb, one microsecond, `1 mon` to `30 days`, bytea or the source of a generated column is refused.
- **Parent:** read as the caller under row security and with the tenant in the condition; a parent that only B has is
  `DOCUMENT_PARENT`. A posting that commits in between gives 40001 (repeatable read); an open one is waited for, then
  `DOCUMENT_POSTED` (read committed).
- **Operational columns:** the list comes from the trigger's arguments, which only the owner sets. On a posted order they
  change only with `erp.document_write`; with any other column in the same statement: `DOCUMENT_POSTED`; on a reversed
  order never. SQL run as the app role can set that setting itself: known and written down (part 15, D5).
- Differences from 1515, all wanted: the operational exception, and no move between two drafts (stricter, part 17, 3.1).

Note, no defect: other white space in a `json` column and other bounds of an array count as unchanged (`to_jsonb`). The
guards of 1515 compare in the same way, and the order line of the design has neither type.

# (c) The new test cases

- `purchasing-guards.test.ts`: with the 1700 of 821a6b1bd in the scratch database, the three statements of the tenant-move
  case pass (1 row) in every state and setting tried, for both roles; the three near values of the floating-point case pass
  too; the function has no `extra_float_digits`. So these cases and the one on the settings are red without the repair, and
  the merged function gives what they expect. Tried with the setting off and on; "absent" takes the same branch as off.
- `not-compared.test.ts`: the list is red without the new name (main's list has four, the catalog now one more). The new
  case holds the text of the two statements, not the tenant rule: it is green with the old 1700 as well, which is right,
  since the statements did not change. Its readings are red for each of five changes tried: the table name from a setting,
  one more `execute`, no tenant in the condition, the defaults of another table, no lock.

# (d) The feature key
`purchasing.orders` is in `feature-keys.ts` and `features.ts`, last in both, "off unless granted". It is in neither seeded plan
(`standard`, `basic`), no migration names it, and both test-plan helpers leave it out. No procedure or block uses it yet.

Open: none
