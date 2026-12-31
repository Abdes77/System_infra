STATUS: DONE

# Repair of the review of 84778f4dd1 (TINB4, main 3e7bada168 merged)

The code and the checks that need no database are done. No database test was run (the full verify held the
test database); the tests changed here are therefore not proven yet. The commands owed are at the end.

## Findings

**R1, merging two leads is `never`.**
- `packages/server/src/assistant/rules/inbox.ts:239` (`leads.suggestions.accept`) and `:250` (`leads.merge`):
  class `never` with the reason of the review, no `page`.
- Titles of both and the labels `keepId`, `mergeId`, `strangersConfirmed`, `peopleKey` removed from
  `packages/server/src/assistant/locales/en.json`, `packages/i18n/locales/en.json` and
  `packages/i18n/locales/ar-XB.json` (the last made by `pnpm i18n:test-language`). `map`, the kind `suggestion`
  and its label stay.
- `packages/server/test/assistant/card.test.ts:882`: a dismissal names both leads and is hidden for `limited`;
  both merges, with and without `strangersConfirmed`, are hidden for the owner and for `limited`. The names to
  compare with now come from the cards of `inbox.leads.markRead`, because the merge card that gave them is gone.
- `packages/server/test/assistant/rules.test.ts:496`: new case; both rows are `never` with this reason, the
  dismissal stays `always`.
- `docs/DECISIONS.md:16103`: the second of the three lines corrected, with why it is stricter than design
  part 46, D4.

**R2, the card test claimed more than it proved.** That case is replaced by the one above.

**R3, outdated comment.** Removed from `rules/inbox.ts` with the row.

**Optional case.** `packages/server/test/csv/csv-dry-defaults.test.ts:90`: the default of an ordinary field
(`note`, required) counts, the default of a system field (`kind`) does not, and the real create answers the
same. It goes through `writeRow` on a schema made in the test, not through `records.importCsv`: a published
configuration refuses a default on a system field (`invalid_column`), so no workspace can have one.

**Other places that list the two rows.** Searched code, tests, tools and docs. The remaining mentions are
about the procedures themselves (contract, stage matrix, isolation inputs), not the assistant; none needed a
change. No count or snapshot of the assistant's rows holds them.

## Checks (all with `nice -n 19`)

| Command | Exit |
| --- | --- |
| `pnpm i18n:test-language` | 0 |
| `pnpm exec biome check` on the 7 changed code and catalog files | 0 |
| `pnpm --filter @erp/server --filter @erp/i18n typecheck` | 0 |
| `pnpm check` (45 checks, `assistant-actions` among them; 243 self-test fixtures) | 0 |

A throwaway script without a database (removed again) showed: the 231 offered rows and the titles are the same
set; the server's texts equal those of the screens' catalog; the dry half of the new CSV case answers as the
test expects. With `withoutSystemFields` taken out of `dryCheck` it answers `unknown_option`, so the case does
notice that fault. `csv-import.ts` was put back and is unchanged.

## Deviations

None from the repair. The optional case differs from a whole file import for the reason above.

## Skipped: tests still owed (they need the database)

```
pnpm test packages/server/test/assistant packages/i18n
pnpm test packages/server/test/csv packages/server/test/jobs/accounts.test.ts packages/db/test/tenant-tables.test.ts packages/api-contract/test/contract.test.ts
pnpm test packages/server/test/isolation packages/server/test/inbox/leads packages/server-admin/test/restore/inbox-leads.test.ts
```

New or changed cases first, if time is short:

```
pnpm test packages/server/test/assistant/card.test.ts packages/server/test/assistant/rules.test.ts packages/server/test/assistant/texts.test.ts packages/server/test/csv/csv-dry-defaults.test.ts
```

Run by the session on 29 December, 22:11 UTC, after the full verify: the owed database tests together, 157 files, 6,701 passed, 0 failed, 0 skipped (exit 0).
