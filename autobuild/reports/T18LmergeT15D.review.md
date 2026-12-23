# T18L · Review of the merge of T15D (4c461e42d)

Read from git objects only. First parent 12b47c9de (T18L), second parent dd8c54001 (T15D with T14F, T14N, main 7e4746361).
Verdict: the merged text is right in every contract, list and test. One fault in meaning (1), one lost result (2), one stale reading (3).

## Problems

**1. Medium. `packages/server/src/money/numbering.ts:112`: option ids with a dot are not known to the counters.**
T18LS04a allowed dots in option ids and changed the pattern in `packages/records/src/model/schema.ts:18`,
`packages/records/src/store/numbering.ts:148` (`SCOPE_ID`) and `packages/builder/src/schema-editor/model.ts:18`.
T14N came with its own copy, `SCOPE_ID = /^[A-Za-z0-9_-]{1,64}$/`. The files differ, so git saw no conflict.
Scenario: a type has a choice field with the option `a.b` and a text field numbered `{YYYY}-{seq}` per that field.
A record with `a.b` gets a number, and the store keeps the counter `2026|a.b`. Then (from reading the code, not run):
- `money.numbering.list` leaves that counter out and `more` does not tell (`optionIds` drops the id);
- `money.numbering.setNext` with the scope `2026|a.b` answers `VALIDATION` `invalid_scope`, so an admin cannot raise it;
- `visibleCounterObjects`, which the audit log uses, would give `{}` for a row of such a counter.
It fails closed: nothing leaks and no number is repeated. Repair: export one pattern from `@erp/records` and use it in both files (best), or copy the new one to line 112.
Add a test with a dotted option to `packages/server/test/money/numbering.test.ts` for list, `setNext` and the audit row.

**2. Medium. `docs/acceptance/suites.json`: the result of the suite `access-delegation` is lost.**
The first parent has it (pass, 22 December, 39.6 s), and so has the merge base 49bf32549. The second parent has none, and the
merge took that side. `tools/accept/suites.json:94` still lists the suite and `docs/BUILD_REPORT.md:4676` still says `pass`.
Scenario: `node tools/accept/run.mjs --check` wants an entry for every listed suite, so the acceptance of T18L fails there.
Repair: `pnpm accept:run --only access-delegation` on the merged tree. Do not copy the old entry: the code under it changed.

**3. Low. `autobuild/kpi.json` and `docs/acceptance/suites.json`: K1 and K4 do not describe the merged tree.**
- K1 says 106 of 106 tables, the second parent's count. The first parent said 107 of 107 with the ledger's tables.
- K4 is the second parent's reading, which held only migration 1420 back. The first parent's reading applied 1510 to 1513
  and 1800 to 1803 under load. It is still in `docs/KPI_LOG.md`.
- The entry `kpi:k4` in `suites.json` is the first parent's, of 21 December; the second parent had a newer one of 22 December.
Scenario: a reader of K1 or K4 takes the ledger for measured on the merged tree, and it is not.
Repair: run K1 and K4 again before T18L closes. `docs/HOWTO.md`, "After merging main", expects such new runs.

## Checked and right

- **Conflicted files.** Compared with both parents by line. Apart from 2 and 3, a line missing from one side was changed on
  purpose by the other, or is a count that had to change. Nothing is doubled, and no test is weaker.
- **Lists.** Feature keys: `ledger.core` once, before `finance.periods`; `features.ts` and the contract test agree in order.
  Restore kinds: 58 restore, 44 keep (42 and the two of the feed), 2 counters, 9 guard, 3 transient, as the test says.
  `ledger.core` is left out of both helper plans. The five ledger grants stand once in `client-role.extras.json`.
- **`docs/contracts/tenancy.md` §1.4.** Each table without all four verbs is named once, and its verbs match the `revoke` lines
  of 1410, 1420, 1511, 1512, 1513, 1800, 1801 and 1802. 1510, 1514 and 1804 create no table. `ledger_settings` (1803) has all
  four verbs and rightly has no exception. `SELECT, INSERT` on the audit logs (§1.4, §1.5) is T12G's change (1220).
- **`docs/contracts/records.md`.** §3.2 joins T15D's typed-table words with T18LS04a's option pattern. The rest is T15D's text.
  Both files' hashes equal the manifest and the last record lines.
- **The two rewritten record lines are true.** 81c37b05… is the file of b1da585d8; its parents hold 6bd793d0… and abc0856c….
  c0ffce35… is the file of 83e9cc2b1; its parents hold e6e073a2… and 9cc74259…. Both texts are correct merges: each adds one
  side's words to the other's and loses none. The lines of 3551e7cf…, 65f4053d… and f2178b62… do name 6bd793d0…, abc0856c…
  and 9cc74259… as parents, so the reason given holds. No hash is now a merge parent twice.
- **Meaning.** The new migrations of the second parent replace no function or trigger of the ledger. `hosting.enter` sets
  `app.tenant_id` as the ledger's triggers read it. Export, restore and the standby copy find tables by the catalog or by
  `TENANT_TABLES`, which has all five. The reporting copy serves only the CSV export, through the record store.
- **Audit log.** Rows of ledger records are masked by type and field like any record. Rows of `ledger_settings` are shown whole
  to a reader with `manageMembers`; they hold role keys, account ids and posting settings, which the contract of
  `ledger.settings.get` gives every member. No leak today. Judge the rows of posting and reversal in T18LS09 and T18LS10.

## Not checked

No test, migration, build or `pnpm` command was run. I did not review the second parent's own work, nor read any code that
copies or moves a whole tenant between databases. The two known points of T18LS04c are left out.
