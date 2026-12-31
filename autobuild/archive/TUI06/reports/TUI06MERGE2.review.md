# TUI06: independent review of the last merge (main f91b68c121)

25 December 2026, by an agent that did not see the work, at high effort; subject: the hand-resolved code of
`packages/runtime/src/data/{RuntimeDataProvider.tsx,cache.ts,keys.ts}` at ba88bf530, then the repair 7efd27e1c.

**Verdict: SOUND AFTER REPAIRS; all repairs are made.** No leak between users or tenants was found, no test of either parent was lost
or loosened, and main's rules do not touch the entries of running imports.

| Finding | Severity | Repair |
| --- | --- | --- |
| A failed refresh of a table of outside rows took away the rows on screen (main's refusal rule and the track's block met) | medium | `isOutsideFailure` in `errors.ts`; the track's own test was red and is green |
| A test of the track expected the answer of an import that ends after somebody else signed in | low | the test expects `UNAUTHENTICATED` now, which is stricter |
| An unused import | trivial | removed |
| Second reading: the exemption also kept rows when an administrator had switched off or removed the connection | low to medium | those two codes are not exempt; the guard test was red first and is green |

The last repair is the one the reviewer wrote down; it was not read a third time. `pnpm test packages/runtime/test/data
packages/runtime/test/render`: 558 passed, exit 0.
