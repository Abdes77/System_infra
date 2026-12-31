STATUS: DONE

# TS6BS02: the host interface, the local host and the `postgres` host

Built: `packages/db/src/hosts/{index,local,postgres}.ts`, their four test files in `packages/db/test/hosts/`, the lines
`'hosts/local.ts'` and `'hosts/postgres.ts'` in `packages/db/test/write-path/exports.test.ts`, and five lines at the end of
`docs/DECISIONS.md`.

## Done when

- `pnpm verify`, one full run to its end, in the background, `NEON_API_KEY` unset (log `.tmp/ts6bs02-verify.log`):
  `Test Files 1500 passed | 26 skipped (1526)`, `Tests 57615 passed | 48 skipped (57663)`, `verify: ok in 1640.4 s`.
  That is 27 minutes, over the 12 to 23 the brief expects. The slow test files of this step are not part of it. The skipped
  files were not looked into.

Verify: exit 0 in 1641 s

- `node autobuild/steps/ts6b-checks.mjs early`: `ts6b early: ok, 37 changed file(s), none of them a file of track TS6A`
- `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/hosts/local.test.ts:3 packages/db/test/hosts/local.slow.test.ts:5 packages/db/test/hosts/postgres.test.ts:7 packages/db/test/hosts/postgres.slow.test.ts:5`:
  `ts6b tests: ok, 41 test(s) of 4 file(s) passed, none skipped`. Afterwards no database with `ts6b` in its name was left.
- `docs/DECISIONS.md` has the `- TS6BS02:` lines for the interface name, `template0` and `verify-full`, and two more
  (database name, what counts as empty).

## For the later steps

- `create` of the host `postgres` answers the owner URL rebuilt from its checked parts, with the port always written: without
  one the driver would take `PGPORT`. Login, host, database and `sslmode` are those of the given URL.
- Options are checked at the first `create` or `remove`, not in `hostFor`.
- What the caller's `saveRef` throws passes through unchanged; it is not turned into a `HostError`.
- `index.ts` also exports helpers for the adapters: `checkDatabaseId`, `onConnection` (driver errors become `failed`),
  `plainHost`, `LOOPBACK_HOSTS`. TS6BS05 adds a `case` to `hostFor`. `index.ts` and the adapters import each other, so an adapter
  must use what it imports from `index.ts` inside functions only, not while the module loads.

Deviations (all stricter than the brief, or where it leaves the choice open):
- The owner URL is also refused when its database name is not a plain lower case identifier (`ensureDatabaseRoles` would refuse
  it later), when it names several hosts or a socket folder, when `sslmode` stands twice (`URL` reads the first, the driver
  the last), or when a `%` is not part of a valid escape.
- `not_empty` leaves out what an extension brought, and counts sequences too.
- A server older than PostgreSQL 16 is `config`; the brief names no code. Only 16 is installed here, so the version rule is tested as a function,
  not against an old server.
- `local` is also refused when `VERCEL_ENV` is `production` (as `snapshot-fake.ts`), and a stored reference that names
  another database than `erp_db_<id>` is `mismatch`, also in `remove`.

Not proven here: a connection to a real host outside this machine. The `verify-full` test connects to the local server by its
address and is refused, because the certificate names only `localhost`. This machine trusts that certificate for
`localhost`, so there `verify-full` succeeds; without the machine's CA settings the driver refuses it as self-signed.

Rule 14: platform-specific, no search. Rule 16: no screen left out.

Skipped: none. No live check belongs to this step; nothing was created at a real host.
