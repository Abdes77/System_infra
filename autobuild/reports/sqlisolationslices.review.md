# Review: frozen contract test of tenant isolation (tenancy.md §2.4)

Changed frozen file: `packages/db/test/contract/sql-isolation.test.ts` (the only frozen file in the diff).

## How it was checked

- Read the old file, the diff, the clause, `support.ts`, `tenant-rows.ts`, `testing.ts`, `env.ts` and `vitest.config.ts`.
- Applied the diff to the old file: the result is byte for byte the new file. Its SHA-256 is the one in `tools/contract-frozen.json`.
- Compared parts of the two files by machine: the imports, the catalog query, the setup, the "covers every table" case, the four contexts, and the whole loop body from `const is` to `expect(found)` are identical.
- Ran two small scripts in the scratch folder. One models the slices for 0 to 130 registry entries, 0 to 4 databases and 0, 1, 19, 20 or 21 missing tables. The other puts defects into a model of the slicing. No test and no database command was run, so nothing here says the file passes or how long it takes.

## Claim 1: same assertions. Holds.

- Statements, messages, the order inside a table, the rule that only `client` may answer 42501, one fresh `withConn` connection per table and role, `serve` on that same connection, and the rollback are all unchanged.
- `roles` moved to the top of the file with the same two values.
- "A tenant without rows" now takes a new id per slice, not per context. The meaning is the same: an id with no rows.
- No timeout, retry, skip or `only` is in the file or the diff. The default limit now applies to each slice, so a context as a whole may take longer than before. §2.4 has no time rule, so this weakens no assertion.
- If one table throws, only the rest of its slice is not reported, where before it was the rest of the context. This is better.

## Claim 2: nothing silently empty, skipped or lost. Holds.

| Situation | Result |
|---|---|
| New table with a factory | The registry count grows, so there is room. |
| New table without a factory | Not seeded; the "covers every table" case fails, as before. |
| Removed table, or registry entry without a table | Too many slices; the last ones may be empty and pass. No seeded table is lost. |
| Several tenant databases | Slices = entries x databases, rounded up. A slice may span two databases; each item has its own target. |
| Databases differ between loading and setup | Too few slices make the covering case fail. |
| Duplicate table in one database | The covering case fails. |
| Off by one at an edge (gap, overlap, shift), one slice too few, a role dropped | The covering case fails (tried in the model). |
| Empty seeded list, or no slices at all | `toBeGreaterThan(0)` and the REQUIRED tables fail. |
| `beforeAll` fails | The cases do not run and the file fails, as before. |

The covering case is not a tautology: it compares the slices with the seeded list, which is made without them, and it names both roles itself. It does not catch:

- a table lost inside the case body (a `break`, a `continue` or a filter after `work(slice)`), because it calls `work` again and does not record what the cases visited;
- a wrong tenant or a wrong `served` value in `cases`, because it compares only the context names;
- cases left out by a name filter or `only`;
- a registry entry without a table (the old file did not catch it either).

None of these defects is in the file now.

## Claim 3: bounded cases. Holds.

A case has at most 20 seeded tables x 2 roles = 40 connections, for any number of tables or databases. Now 106 entries give 6 slices per context for one database, 11 for two. The setup is not bounded, see N1.

## Findings

Must fix: none. Should fix: none.

- N1 (note, not new): `beforeAll` still seeds every table for two tenants in every database in one hook, one connection each: 212 connections for one database, 424 for two. It grows with each table and is likely the next thing to reach a time limit. It would fail loudly.
- N2 (note): the covering case checks the plan, not the visits. Recording each visited table in the loop would close this, but would then fail under a name filter.
- N3 (note): the four old case names are gone, and `tools/test/count-baseline.json` still lists them. The manual `count.mjs --compare` will report them as missing unless the baseline or a moves file covers it.
- N4 (note): two comments. The header says a new table "makes a new case"; it does so only when the last slice is full. The reason for this file in `ALONE_FILES` of `vitest.config.ts` still describes the old, long cases.

Not checked: the record of this change in `docs/DECISIONS.md` (kept from this reviewer on purpose).

Verdict: APPROVE
