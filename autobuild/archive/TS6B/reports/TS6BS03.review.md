No changes needed.

I found no problem that needs a fix. The step changed no frozen contract file.

## Commands run

- I did not run a full `pnpm verify`, because I changed nothing. The builder's log `.tmp/ts6bs03-verify.log` ends with `verify: ok in 2107.1 s`. The run started after the last edit of the three code and test files I checked, and `packages`, `tools` and `docs` in the working tree equal the reviewed commit.
- `node autobuild/steps/ts6b-checks.mjs tests …` with the six files of the brief: `ok, 75 test(s) of 6 file(s) passed, none skipped`.
- `node autobuild/steps/ts6b-checks.mjs static`: `ok, typecheck, lint and check passed`.
- `git grep -n "Bearer" packages/server-admin/src/restore packages/db/src`: one line, `packages/db/src/hosts/neon-api.ts:126`.
- `docs/DECISIONS.md` has the line the brief gives.

## What I checked

- **Same behaviour as before.** I read the old and new `packages/server-admin/src/restore/neon.ts` side by side: order of the refusals, error codes and messages, paging, both waits (the time is looked at after the step, before the sleep), the 423 and 404 answers of a delete, `readyWithinMs`, and the stand-in host rule. I found no difference the restore source can reach. The restore, export and isolation tests are unchanged.
- **The key and the errors.** The key goes only into the `Authorization` header, after the origin check. Errors are fixed sentences with a status at most and have no `cause`; the wrapper that makes a `RestoreSourceError` adds none.
- **Against a real local HTTP server** (a throwaway script outside the repository), because the unit tests imitate `fetch`: a 302 was not followed, and a stalled body ended at the 300 ms limit I set, as `failed`.
- **Interface.** The exports match the brief. The two extra ones, `HOST_NAME` and `inProduction`, are used by the restore source and recorded in `docs/DECISIONS.md`.
- **Tests.** Every case the brief lists is there and asserts a result. No test was weakened; `exports.test.ts` only gained its one line.
- **Outgoing-call list.** The entry moved to the new file, and the old file no longer calls `fetch`.

## Notes for later steps (no defect here)

- `neonPages` answers what it has after 100 pages, without an error, as the brief and the old code have it. TS6BS05 must not read "not found" as proof when an account could hold more projects than that.
- `neonEndpointHost` takes `localhost` and `127.0.0.1`, while `LOOPBACK_HOSTS` in `hosts/index.ts` also has `::1`. A stand-in must not answer `::1` as an endpoint host.
