STATUS: DONE

Neon's API now has one client, `packages/db/src/hosts/neon-api.ts` (`@erp/db/neon-api`), and the restore source uses it. The restore and export tests that define its behaviour pass unchanged.
Please review first: the two wrappers left in `packages/server-admin/src/restore/neon.ts` (`sourceClient`, which turns the client's errors into `RestoreSourceError`, and `neonHost`, the stand-in rule).

## Done when

**1. `pnpm verify` exits 0.**
Verify: exit 0 in 2107 s
(`.tmp/ts6bs03-verify.log`: `Test Files 1809 passed | 27 skipped (1836)`, `Tests 72607 passed | 50 skipped (72657)`; one run in the background, on the final code, `NEON_API_KEY` unset. I did not look into the skipped files.)

**2. `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/hosts/neon-api.test.ts:14 …` (all six files)**
`ts6b tests: ok, 75 test(s) of 6 file(s) passed, none skipped`, run before verify on the same code. `git status` shows no change in the other five files.

**3. `git grep --untracked -n "Bearer" packages/server-admin/src/restore packages/db/src`**
One line: `packages/db/src/hosts/neon-api.ts:126`. (`--untracked` because the new file is not committed yet.)

**4. docs/DECISIONS.md** has the line the brief gives, and one more (first point below).

## Deviations

- **`neon-api.ts` also exports `HOST_NAME` and `inProduction`**, which the brief's interface does not list. The restore source's rule for a stand-in's host needs both, and a copy there would be a second one.
- **A path that is no URL** now ends as `Neon <what>: no answer`. Before, the `TypeError` of `new URL` would have come out. The restore source builds its paths from checked ids, so it does not reach this.

## For the later steps

- `neonPages` stops after 100 pages and answers what it has, without an error, as the restore source did. For TS6BS05's search by name (400 a page) that is 40,000 projects.
- A loopback endpoint host is `localhost` or `127.0.0.1`, the same two the API base allows; `::1` is refused.
- When the time runs out while a body stalls, the error is `HTTP <status>, no JSON`, as before.

Rule 14: the brief settles it, so I made no other search. `@neondatabase/api-client` (MIT) exists and is not used, because it brings its own HTTP library, which `tools/checks/egress-only.mjs` bans. The code is this repository's own, moved.

Seen, not touched: the local databases hold 30 leftover `dbflt…` and `rgflt…` registry rows, so the test setup prints `migrate: generated … failed: database_not_reached` for each. The logs of TS6BS09b have the same lines, and they fail nothing.

Skipped: none. No call was made to Neon.
