No changes needed.

Reading review only: no test, typecheck or biome was run here. No code was changed.

1a. `autobuild/steps/t18l-checks.mjs`, `beside`
- Same checks: typecheck, lint, `pnpm check`, the tests and each `with:` command. Only the parallel branch for small
  sets went; the one-after-another branch that stays already served the large sets. `LARGE` has no other use.
- No red passes unseen. Each phase is pushed with its exit code and the next runs whatever the last one gave; a phase
  killed by a signal has code null, counted as 1, and one that cannot start 127. `bad`, the printed list and the final
  `stop` are untouched, and so are the lock and the `timeout` of a `with:` command (124 is red).
- No limit changed. Every `beside` line of `autobuild/plan.json` has the limit of 1800 s, by itself or by default. The
  static checks now take the sum of their times, so a small set can take longer; over the limit is red, not green.

1b. `packages/server-admin/test/lifecycle/kept-kinds.test.ts`
- Source: `books` counts from `countedFrom(created_at)`, 1 January two years on, plus 7: year of the row + 9.
  `deletion` counts from `keep.began`, one year more: year of the pass + 10. The test expects just these.
- As strict: outside a turn of the year both candidates are the same set, equal to the old one. The whole set must
  match, so a wrong, missing or extra kind or year is red. `toContainEqual` of the installed vitest (5.1.2) compares
  Sets by their members (it passes `iterableEquality`), so it is not an empty check. No row gives an invalid date: red.
- Turn of the year: `from` is read before the pass begins and the second year after it ended, so `began` lies in one
  of the two. The rows are written before, and their year is taken from the rows themselves.

2. `git diff 6e3bc9b796 t18l-stack`
- Two files, 9 lines added and 6 removed: `order by legal_entity_id` twice in `accounts.test.ts`, `order by id` twice in
  `harden.test.ts`, and line breaks. Nothing else. `legal_entity_id` is unique within a tenant in both tables
  (primary key `tenant_id, legal_entity_id`), so the order is fixed. No assertion was loosened.

Seen besides, optional: `advertising.test.ts` line 261 still expects "the year of now + 9", so it can go red (never
wrongly green) if the year turns during that test. Repair: take the year from the `created_at` of the kept rows.
