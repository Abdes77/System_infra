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

## Second review (033130b304 and 571cc98f9f)

Verdict: approved. No repair needed.

- **`screens-hostile.test.ts` (033130b304):** proves the same, and now says so when the number does not stand there exactly
  once. `:7654` can stand only where a number stands as a value: an id is in quotes.
- **`tools/ads/manager-library.ts` (571cc98f9f), names:** the eight modules were loaded the old way and the new way and
  compared. Both give the same 34 names; none is exported by two modules, so `export *` drops none; the 16 the tool uses
  are all there, every function has the same source text, and the sign-in definitions of the five platforms are equal.
  Should two of the modules export one name some day, it would be missing without a word; the tests of the tool
  would show it for every name they reach.
- **Shared state:** `state.ts`, `pkce.ts`, `redirect.ts`, `dialects.ts`, `flow.ts` and `platforms.ts` keep no changing state of
  their own: `newState` and `newVerifier` draw afresh at each call, and the environment is read inside `withEnv` as before.
  The registry of connectors is filled once, by `types/index.ts`, and is now one instead of a copy per load; the tool
  only reads it. The library was already kept for the life of the process.
- **Reach:** only `manager-sign-in.mjs` loads the file; nothing in `apps` or `packages` names it.
- **Secrets and files:** what the tool prints and sends is untouched by the commit. The library is still loaded inside
  `run`, after `TSX_DISABLE_CACHE` is set, so tsx leaves no compiled files.
- Run, each alone, all pass: ads-manager-sign-in (62, with the search of the output, the process list and the files of
  the home folder for the code, the tokens, the secret and the session), screens-hostile (31). Not run: `pnpm verify`.
- Frozen contract files changed: none.
