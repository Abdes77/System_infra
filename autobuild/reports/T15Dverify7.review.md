Verdict: APPROVED (second look, commit 3cc0004c8; the first look at b29046bef was not approved).

First look: commit b29046bef24c750cd2e34be68f66e3fe64f5d9ba, branch claude/final-build-t15d-f.
Test file: /home/user/System_infra/packages/server/test/isolation/not-compared.test.ts
Line numbers below are of that commit.

## Findings

MUST 1. not-compared.test.ts:7-164: the whole file was reformatted to double quotes and 80 columns.
`biome check` on it exits 1 (format). `pnpm lint` is `biome check .`, so lint and `pnpm verify` turn
red. The parent's version was formatted. Repair: `pnpm exec biome check --write` on this file; the
diff then shrinks to the changed comment, the longer list and the new case.

SHOULD 1. not-compared.test.ts:139-163: the case holds the text of the EXECUTEs, not what `v_list`
holds. With `v_list := '(select count(*) from ' || tg_argv[0] || ')'` before the EXECUTE, or
`tg_argv[0]` inside the `string_agg`, the case stays green, although its title says no statement could
name a left-out table. Today's SQL is safe. Repair: also hold the one `select string_agg(...) into
v_list from pg_attribute ...` of each guard and that `v_list` is set nowhere else.

MAY 1. not-compared.test.ts:57-58 (older than this commit): comments are stripped without regard to
strings. `v_list := '--'; execute 'delete from ' || tg_argv[0];` on one line, or an EXECUTE between the
strings '/*' and '*/', disappears before both the `dynamic` flag and the count of 3. No current guard
has this. Counting the word in the unstripped text as well would close it.

MAY 2. not-compared.test.ts:139-163: the values after `using` are not held (green when changed). They
cannot name a table. Run-time SQL without the word EXECUTE (`query_to_xml`) is not seen either, as before.

## Questions

1. True, from the SQL and the catalog of `erp_test`.
   - Both functions are `security invoker`, owned by erp_migrator, with search_path `pg_catalog,
     pg_temp`. erp_migrator returns before any EXECUTE, so the statements never run with the owner's
     rights; erp_client has no privilege on the eight tables (cases of this file).
   - The defaults statement is built from `pg_get_expr` of the table's own defaults and `%I` column
     names. Only the owner sets defaults; the present ones are constants and `now()`.
   - The lock statement is fixed to schema `tenant` with `%I`; the values are parameters. `tg_argv[0]`
     is `rt_invoice` in both line triggers (1512, 1514). All eight tables are in schema `platform`.
   - erp_client cannot steer it: no EXECUTE on the functions, no USAGE on `tenant_fn`, no TRIGGER on
     the three tables, no CREATE on any schema, no temporary tables in `erp_test`.
   Changing the SQL would not have been better: the guards are generic over tables and read defaults
   from the catalog, which needs run-time statements. Extending the exact list is what the test asks for.
2. All old assertions remain; the list is still exact, only two names longer. Mutations on copies of
   the text: red for a fourth EXECUTE (any case, `execute(`, `execute/**/`, a repeat of an allowed
   text), `%I` to `%s`, `tenant` to `platform`, another argument than `tg_argv[0]`, `v_list` replaced
   by `tg_argv[0]`, a semicolon or `into` inside the string, and the bodies swapped. Green, so
   missed: the cases of SHOULD 1, MAY 1 and MAY 2. `execute function` does not occur in a function
   body here; if it did, the count would turn red.
3. The comments are true, with two limits: "none escaped the reading above" (line 157) holds only for
   the text after comment stripping (MAY 1), and the case's title claims more than it holds (SHOULD 1).

## What was run

- `pnpm test packages/server/test/isolation/not-compared.test.ts`: 12 passed.
- `biome check` on the file: exit 1, format only; `biome lint`: exit 0. The parent's text: already formatted.
- Both versions formatted alike and compared: no other change of meaning.
- 18 mutations and the unchanged text, by a throwaway script on copies:
  /tmp/claude-0/s/790670987859/scratchpad/mut.mjs
- Catalog queries on `erp_test`: owners, grants, settings, triggers, defaults. Nothing was written there.
- Not run: `pnpm verify`, the whole suite. No tracked file was changed.

## Second look

Reviewed: commit 3cc0004c8f92942c62f581e1154a1d7a829579bc, as the diff HEAD~2..HEAD of
/home/user/System_infra/packages/server/test/isolation/not-compared.test.ts. The sections above
describe the first look.

- MUST 1: repaired. `biome check` on the file exits 0; the diff holds only the change itself.
- SHOULD 1: repaired. The select that fills `v_list` is held word for word in both guards, and the
  number of times `v_list` occurs is held too, so a second assignment turns the case red.
- MAY 1: repaired for the two guards: both words are counted in the definition with its comments. The
  `dynamic` flag for all other functions still reads the stripped text, as on main (MAY, open).
- MAY 2: unchanged and accepted: `using` values cannot name a table.
- The old assertions all remain; the new comments and the new title are true.

No new MUST or SHOULD.

Run: the test file (12 passed); `biome check` (exit 0); 24 mutations against the case's own code taken
from the test file (/tmp/claude-0/s/790670987859/scratchpad/mut2.mjs): the unchanged text is green, 22
mutations are red, the 18 of the first look and 6 new ones for `v_list` together. Four of the six
that were green before are red now; the other two are those of MAY 2 (`using` values, `query_to_xml`).
The counts were also read from `erp_test`: 1 and 4, 2 and 4. Not run: `pnpm verify`, the whole suite.
No tracked file was changed.
