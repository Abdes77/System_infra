STATUS: DONE

Main a6aef0ac6f (keeper's repairs 29 and 30, pull request 348) merged after S09. One conflict, `docs/DECISIONS.md`: main's lines, then ours; no line of either side is missing (compared by script). Every other file main changed equals main's; `autobuild/ab.mjs` and `autobuild/archive` equal main's. No migration, app, feature key or block came in. `packages/db/src/role-safety.ts` came in repaired; `packages/server/src/sites` was not touched.
Run on the merged tree, exit 0 each: typecheck (reads tools/ from here on), lint, `packages/server/test/sites` with `packages/db/test/regions/role-safety.test.ts` (646 passed). `check` runs in S10's gate. The whole verify over this merge is S11b's (order 1263).
