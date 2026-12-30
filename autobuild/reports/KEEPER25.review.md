# KEEPER25 review (commit f8dd452c11)

Verdict: approved. No repair needed.

- **`server/test/share/wired.test.ts`:** proves the same.
  - The role, the setting `app.tenant_id` and the transaction come from the same `inTenant` as before (the role
    `erp_migrator`, neither superuser nor past row level security); every part still filters on `tenant_id` itself.
  - No table is skipped: the list and its check (over 100) are unchanged, each table is one part of the `union all`,
    and a table that cannot be read fails the whole statement.
  - Tried in a private copy, old search against new over the 166 tables, six searches (the title, the tenant's id, the
    letter a, the share's id, a letter with the guest's address, the three forms of the PDF): the same tables each time
    (1, 17, 17, 5, 17, 0).
  - Looking for the title in the same search is a little stricter: the search that finds no PDF is now itself the one
    shown to find what is stored. The one statement holds a read lock on all 166 tables at once; `tenant` and `jobs`
    have 520 tables and indexes in all, far under the room for locks (64 for each of 100 connections).
- **`market/test/hostile.test.ts`:** the limit is unchanged, and a parser that truly needs over 5 ms for a value is over it
  in all 31 readings, so it still fails (`packages/market/src` keeps no cache). What can pass now and could not before:
  a value slow in its first six readings only, until its code is compiled, or one so close to 5 ms that one of 31
  readings falls below. With 2.3 ms as the slowest best reading, neither is near today.
- Run, each alone, all pass: wired (31), hostile (148, twice). Not run: `pnpm verify`.
- Frozen contract files changed: none.
