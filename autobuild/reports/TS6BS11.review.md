# TS6BS11 review: `pnpm db:create`

Verify: exit 0 in 2078 s

One full `pnpm verify` on the final code, `NEON_API_KEY` unset (`.tmp/ts6bs11-review-verify.log`): `Tests 72636 passed | 51 skipped (72687)`.
The gate command of "Done when": `ts6b tests: ok, 25 test(s) of 2 file(s) passed, none skipped`.
`pnpm db:create` without options prints the usage and exits 1. Times of this run: `KDB4 local 2.6`, `KDB4 neon 3.1`.

## Found and repaired

1. **Medium: a finished run could be reported as failed.** A `postgres` run resumed without the owner URL asks the registry once more after
   the database is `active`, only to word the line about a skipped `erp_backup`. When that read failed, the command exited 1 with the
   driver's own text (it named the platform database; the rule is a fixed sentence) and "run the same command again to continue". The next
   run then answers "is active already", so the operator never saw that the database takes no tenant yet. The read may now fail:
   the run ends with exit 0 and all its lines, with the reason "was not made: this owner may not grant BYPASSRLS"
   (`storedHostName` in `tools/db/create.mjs`; one line in `docs/DECISIONS.md`). The new case in `create.slow.test.ts` closes the
   platform database to new connections at `active`; it failed before the repair.
2. **Low: the line for a host whose owner may not grant BYPASSRLS had no test.** Every test server is loopback, so only "does not exist
   here" was ever printed. `skippedLine` is exported and both sentences are tested in `create.test.ts`. The choice between them on a
   server that is not loopback is still not run by any test.
3. **Low: a test looked in the wrong database.** The standby refusal beside `--target multi` checked for "no row" in the scratch platform
   database only. It now also looks in `erp_multi_platform`.

## Checked, no change

- Parsing: missing, repeated, unknown, empty and positional arguments, a URL among the arguments, `--remove` with other options; no
  refusal repeats a URL.
- Secrets: the owner URL comes from standard input only; the line of exit 1 is scrubbed; stage lines and warnings hold ids and fixed text.
- Environment: `STANDBY_URLS` reaches `createDatabase` also beside `--target`.
- Stages and removal are called, not copied; nothing is deleted on creation. No stub, no weakened test, no copied file, no new dependency.
- The deviations in the builder's report agree with the code and with `docs/DECISIONS.md`.

No frozen contract file was changed by the step or by this review.
