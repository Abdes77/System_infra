STATUS: DONE

# TPO11S02a: The packages, requests and reading

Verify: exit 0

One full `pnpm verify`, log `.tmp/tpo11-verify.log`: `Test Files 2390 passed | 34 skipped (2424)`, `Tests 100607 passed | 63 skipped (100670)`, `verify: ok in 4204.3 s`, `TPO11-EXIT 0`. The skipped tests are outside this track; the two packages skip none.

## Done when

- **`test/pure.test.ts` holds the rules of section 1 over the real files of both packages, tests included, and refuses each planted fault.** `node autobuild/steps/tpo11-checks.mjs step TPO11S02a`: `tpo11 step TPO11S02a: ok`. It reads `src` of both packages and every `.ts` file under `packages/posts-wire-linkedin/test`; `packages/linkedin-restli` has no tests of its own. Allowed packages are listed per file (`@erp/linkedin-restli` in `src/request.ts` alone, the hashes in `src/notice.ts` alone).
- **`test/restli.test.ts`**: exactly five functions, each `toBe` the one of `../../ads-wire-linkedin/src/restli.ts`; the URN of a comment encoded whole. `pnpm test packages/ads-wire-linkedin`: 27 files, 1638 tests passed. `git diff --stat -- packages/ads-wire-linkedin/src packages/ads-wire-linkedin/test`: empty.
- **`test/request.test.ts`, `test/read.test.ts`**: every refusal and form of the brief, an id of 20 digits as a bare number and U+0000 in a text among them. `pnpm test packages/posts-wire-linkedin`: 4 files, 334 tests passed. 23 faults planted one at a time in `src/{request,read,ids,time,json}.ts`, each file restored: a test failed for every one.
- **`docs/DECISIONS.md`**: the line on `restli.ts`, and two more (the second look at a `Written`; an empty `paging.links`).
- **`node tools/checks/layout.mjs`**: `layout ok: 4 apps, 47 packages`. `pnpm install --frozen-lockfile`: exit 0. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.
- **The import rules bite**: with planted imports `node tools/checks/imports.mjs` refused `node:fs` in both packages, `restli.ts` and the script SDK from the wire, and advertising's root entry from `linkedin-restli`. Restored, it says `imports ok`.

## For later steps

- `src/request.ts` also exports `TOKEN` (the text of the authorization header), for the upload of a picture in TPO11S05, and the types `Path` and `Query`.
- `finder` and `batchGet` take `(path, query, account?)`; `q` and `ids` are members of the query. A list whose page shows no method header (`accounts.list`) uses `get`.
- `imageUrn(x)` and `videoUrn(x)` give the URN itself or null; `personIdOf(urn)` the bare id or null.
- Only `src/request.ts` may write the word `written`: a value made by hand would not be encoded.
- A path takes values of `value` only; `list` and `record` stand in a query.

Deviations:
- `src/constants.ts` is made here: `TPO11-COMMON.md` section 2 names it without a step, and `src/request.ts` needs it.
- `pageOf` treats an empty `paging.links` as "names no links", so a full page is asked on. The brief leaves this case open; the reading taken loses no entry.
- Ids of digits hold 1 to 25 of them, for an organisation too (the brief says "digits only").
- The rules for test files are read as tokens, not by the exemplar's regular expressions, and also refuse a time limit given as a bare number at the end of a test, `t.skip()`, and faults in helper files.
- The new rule of `.dependency-cruiser.cjs` and its lines in `allowed` have comments, so there are a few more than one line each.
- The full verify took 4,204 s, not the 2,600 s of `TPO11-COMMON.md`.

Skipped: none. This step has no live check.

Rule 14: nothing generic in this step. `src/{json,time,read}.ts` and the form of the tests are taken over from our own `packages/posts-wire-meta` (track TPO10, commit `c0ec6800d`), as the brief asks; no outside code was copied, so `THIRD_PARTY.md` needs no row.
