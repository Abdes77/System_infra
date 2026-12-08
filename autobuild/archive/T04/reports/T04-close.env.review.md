# T04-close review: `loadDbEnv` reads only the matching variables

Independent review (docs/REQUIREMENTS.md section 12) of the uncommitted change to `packages/db/src/env.ts` on `claude/final-build-t04` (working tree against HEAD `6a8445c`). The reviewer did not see the work. Reviewed file: sha256 `29ccde45…f8567e`, unchanged by the review.

## Verdict

**Pass. No defect found; `env.ts` is unchanged by the review.** For every environment the callers can pass, the new `loadDbEnv` and its dispatch variant return the same result as HEAD: the same URLs, the same ids in the same order, the same errors. Nothing is cached, so a later change to `process.env` is honoured exactly as before. One addition by the review: two regression tests (below).

## The change

- Old: for each pattern, `Object.entries(env)`: list the names and read every value. Twice per call for client, admin and migrator (plain pattern, then the role's pattern), once for dispatch.
- New: `Object.keys(env)` once per call, then `env[name]` only for the names a pattern matches (helper `urlsNamed`). The patterns, the `nonEmpty` rule, the order "plain first, role form second", the lowercasing of the id and the four direct reads of the main and platform variables are untouched.

## What I checked

1. **Same variable for every value.** `urlsNamed` reads `env[name]` with the very name the pattern matched, and stores it under the id of that same match. A value can only come from the variable it came from before. The dispatch role still matches only `DISPATCH_TENANT_DATABASE_URL_<ID>` and never the plain names; the other roles never match the `DISPATCH_` names; `platformUrl` of dispatch is still `''`.
2. **Same names listed.** `Object.entries` and `Object.keys` list the same names (own, enumerable, string) in the same order, and `env[name]` of an own name returns the value `Object.entries` paired with it. Checked for plain objects, objects without a prototype, frozen objects, and objects with non-enumerable, inherited, accessor and symbol properties: same result.
3. **Absent, empty, `undefined` values.** Skipped by the same truthiness test as before. An empty role form does not hide the plain form, in both versions.
4. **Case and prefixes.** The patterns are anchored and unchanged: lowercase or mixed-case names, a lowercase id, an empty id (`TENANT_DATABASE_URL_`), other prefixes (`X_TENANT_…`, `X_CLIENT_TENANT_…`, `CLIENT_CLIENT_TENANT_…`) and near names (`…_URLS`, a trailing newline) match or do not match exactly as before. Because an id is uppercase only, two different names cannot give the same id within one pattern, so the order of the names cannot change a result.
5. **Duplicated names in the real environment.** A process started with `execve` and an environment holding the same name twice (first value set and second different; first empty; second empty): Node lists the name once and returns the first value; old and new agree for all four roles.
6. **Changes while the process runs.** `names` is a local variable of one call; the module holds no state (no cache, no memo, no module-level list). Each call lists the names anew and reads the values anew. Checked on the real `process.env`: after each of 2000 random set, change, empty and delete operations, plus a fixed sequence, old and new agree for all four roles, with the default argument and with `process.env` passed.
7. **The one difference in what is read.** Old listed the names twice per call (once per pattern) and read every value; new lists once and reads only matching values. This could change a result only if *reading* a variable changed the environment (an accessor or Proxy with side effects) between the two passes. `process.env` and every environment a caller passes (below) are plain data, so it cannot. A Proxy trace confirms the new code reads no variable the old code did not read; it reads fewer (for client: the four main and platform names and the matching `…_URL_<ID>` names only).
8. **Callers** (all read): `tenant-db.ts` (`tenantPool`, `databaseIdOf`), `platform-api.ts` (`poolOf`), `queue.ts` (`dispatchDatabaseIds`, `openQueue`), `role-safety.ts`, `isolation-probe.ts`, `migrate.ts`, `online.ts`, `testing.ts`, `tools/seed/*`, `tools/isolation/probe.mjs`. Each calls `loadDbEnv` at use time with `process.env`, `commandEnv(...)` (which returns the same object or `localDbEnv(target)`) or a plain object. None keeps the returned `DbEnv`; the pools are keyed by URL and the tenant-to-database cache by `platformUrl|tenantId`, both as before. The order of `tenantUrls` (`main` first), which `dispatchDatabaseIds` and the isolation probe use, is unchanged.
9. **Other uncommitted changes** (`tools/rehearse/online.mjs`, `upgrade.mjs`, `online-earlier.ts`, `test/online.test.ts`, `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `autobuild/kpi.json`): rehearsal tooling and records only. They run the online steps of earlier releases before the load on the local `erp_rehearsal` database through the existing `runOnline` (migrator role, `--target rehearsal`). They touch no tenant isolation, sign-in or permission code, no role, grant, policy or migration. Not reviewed beyond that.

## Property comparison (temporary, deleted)

Old (`git show HEAD:packages/db/src/env.ts`) against new, comparing `platformUrl`, the ids in order, the entries, the prototype of `tenantUrls`, and the error name and message:

- 300,000 random environments x 4 roles = 1,200,000 comparisons, 812,730 of them past the "is not set" errors. Names drawn from 16 prefixes x 8 stems x 32 ids (among them `_MAIN`, `_b`, `_`, `___PROTO__`, `_CONSTRUCTOR`, non-ASCII, numeric ids, nested names), values from unset, empty, blank and URLs, in random order, with and without a prototype.
- 8 hand-made environments (non-enumerable, inherited, accessor, frozen, symbol, non-string values, both orders of the two forms, `_MAIN`) x 4 roles.
- The live `process.env` sequence of point 6: 16,088 comparisons.
- Result: **1,216,120 comparisons, 0 differences** (Node v22.23.5).

The comparison lived in the session scratchpad, outside the repository, and is deleted.

## What I fixed or added

- **No fix:** no defect in `packages/db/src/env.ts`.
- **Added** to `packages/db/test/migrate/env.test.ts` (nothing weakened, no existing test changed):
  - "reads the environment anew at every call: nothing is remembered between calls": variables added, emptied, changed and removed between calls, for client, admin and dispatch; the role form wins whatever the order; an empty role form does not hide the plain one.
  - "matches the names exactly: no other case, no other prefix, no empty id".
  - Both pass on HEAD's `env.ts` as well, so they pin the old behaviour. The first fails against a version that remembers the names per environment object (tried, then restored), the likely next speed-up and the one that would break point 6.

## Notes, not caused by this change

Present in HEAD in the same way; no action taken:

- `TENANT_DATABASE_URL_MAIN` or `<ROLE>_TENANT_DATABASE_URL_MAIN` replaces the URL of `main`, since the id `MAIN` lowercases to `main`.
- An id made only of digits (`…_URL_1`) is listed before `main` in `tenantUrls`, by JavaScript's key order.

## Commands and results

| Command | Result |
| --- | --- |
| `git diff -- packages/db/src/env.ts`, `git diff --stat`, `git diff -- tools/rehearse docs autobuild/kpi.json` | read |
| `pnpm exec tsx <scratchpad>/compare.ts` (old against new) | 1,216,120 comparisons, 0 differences, exit 0 |
| `<scratchpad>/dup node --experimental-strip-types dup.ts` (duplicated names by `execve`) | SAME for client, admin, migrator, dispatch |
| `node --experimental-strip-types trace.ts` (Proxy trace) | same results; new reads no name old did not |
| `pnpm test packages/db/test/migrate/env.test.ts` on the new `env.ts`, and on HEAD's | 10 passed, both |
| the same with a names cache put into `env.ts` (then restored; sha256 checked) | 1 failed: the new test |
| `pnpm test packages/db` | 36 files, 410 tests passed |
| `pnpm verify` | `verify: ok`, exit 0 (424 files passed, 7 skipped; 12,029 tests passed, 13 skipped) |

Nothing was committed or pushed; `.claude/settings.json` was not touched; no server was started.
