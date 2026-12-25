STATUS: DONE

Verify: exit 0 in 1457.8 s

## Done when

- **The four groups.** `node tools/checks/assistant-actions.mjs . --only-groups=records,comments,workflows,approvals`: exit 0, `assistant-actions ok: 31 procedures have a row (groups records, comments, workflows, approvals)`.
- **All groups.** The same command without `--only-groups`: exit 1. Its 192 findings are all `... the procedure has no row: add it in packages/server/src/assistant/rules/<group>.ts ...` (31 + 192 = 223 procedures); nothing else is listed.
- **Fixtures.** Both cases run by hand with the arguments of the self-test (`--no-build --dist=client-dist`): `rows` and `no-rules` each exit 1 with a report that contains their `expect.txt`. `rows/expect.txt` is the whole sorted report, 25 findings. The check is not in `tools/checks/index.json`, so the self-test does not run them yet.
- **Tests.** `pnpm test packages/server/test/assistant packages/i18n/test/i18n.test.ts`: exit 0, `Test Files 4 passed (4)`, `Tests 56 passed (56)`.
- **HOWTO.** `docs/HOWTO.md` has "Tell the assistant about a new procedure" with the closed list of `write` rows. A test compares that list with `WRITE_ROWS` of the check.
- **The three phases.** `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`: exit 0 each. After these runs I added one test case and three DECISIONS lines; lint and the tests were run again, and the full verify below ran on the final tree.
- **Full `pnpm verify`.** One run, exit 0. Log: `.tmp/verify-TAS8S03.log`.

## Rows

| Group | `read` | `write` | `always` | `never` |
| --- | --- | --- | --- | --- |
| records | 9 | 2 | 3 | 3 |
| comments | 1 | 0 | 3 | 0 |
| workflows | 4 | 0 | 3 | 0 |
| approvals | 2 | 0 | 1 | 0 |

The classes are those of the brief's table. `records.importStatus`, `workflows.check` and `workflows.list` have grounds `none`; I read their handlers for this.

## Choices to check

- **Grounds `overflow` on two more rows.** The brief marks only `records.totals`. `records.computed` takes values from other records that its output does not name. A step output of `workflows.runGet` can hold a record id without its type.
- **`workflows.cancel` repeats `once`.** By workflow it ends whatever runs are open at that moment, so a second call can end runs nobody was asked about.
- **Grounds helpers fail closed.** An output without the shape of its schema throws; it never counts as "no records". `groundsOf<...>` takes its types from the contract, so a changed output fails the typecheck.
- **An extra test beyond the brief** holds `repeat: 'command'` equal to "the input has a `commandId`". It applies to the rows of S04 and S05 too.

## Known limit, for TAS8S07a

The value of a link field in `records.list`, `get`, `search` and `history` is the id of another record. The output does not give that record's type, and `grounds` receives only output and input, so the linked record is not named. TAS8S07a compares every record id in an output with the grounds, so **its test will report these ids if the seeded rows have link values**. It must treat them as a known case or give `grounds` the schema. The choice is in `docs/DECISIONS.md`.

## Existing code (rules 14 and 15)

- No search for outside code: the step has only platform-specific code. No dependency added, no file copied.
- Reused: `catalogText` of `emails/text.ts`, `finish` and `repoRoot` of `tools/checks/lib.mjs`, `contractToJson` in the test, `tsImport` as in `quota-sites.mjs`.
- `isProcedure` is a third copy of the short predicate in `quota-sites.mjs` and `feature-keys.mjs`. Sharing it means editing those two checks, which are outside this step.

Deviations:

- The check also fails for an unknown or empty `--only-groups`, so a typing error cannot pass as "0 procedures checked". No fixture covers this; I tried an unknown name by hand (exit 1), not the empty one.
- `rowsGrounds`, `rowGrounds`, `idsOf` and `mergeGrounds` got two companions: `refGrounds` (a `{ typeId, recordId }` or null) and `groundsOf` (types).
- None of the three `never` rows has a `page`: the brief's list of pages has none for import or export.

Skipped: none. No live check belongs to this step.
