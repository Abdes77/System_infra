# Review of TWS18S13b

Two problems found, both repaired. `ticket.ts` itself was not changed. Two test files were, so the full verify was run again:

Verify: exit 0 in 1640 s

(tree `90a1000604d6633d6e47aad57e741fcb51c9e2b8`, 63,961 passed, 0 failed; `TWS18S13b.verify.json` now holds this run and replaces the builder's of 1615 s.)

## Found and changed

### 1. SHOULD, repaired: the two-way proof of `TicketPlace` proved nothing

Point 1 of the brief wants `browser.test.ts` to prove by an assignment both ways that the script's `TicketPlace` is the door's. The assignments stood there, but nothing compiled them: Vitest strips types, and `packages/server/tsconfig.json` includes only `src`. With `sectionId: number` in the script's type the case stayed green (28 of 28) and so did the server's `tsc`.

The case now compiles the two assignments with the package's own `tsc`, from a temporary folder it removes again. Red for a field of another kind, for one more field and for one less, each tried; green with the real types. It takes about 0.2 s.

A `*.type-cases.ts` file in `packages/server/src`, as `adapters/email.type-cases.ts` is, was not used: turbo caches the typecheck by package, and `@erp/site` is not a dependency of the server, so a change in `packages/site` alone could be answered from the cache.

### 2. SHOULD, repaired: a "Done when" item did not hold

`git grep -n 'door/browser' -- packages tools apps` has to print nothing. It printed line 4 of `packages/site/test/ticket.test.ts`, a comment naming `door/browser.test.ts`. The builder's report says it printed nothing; probably the file was still untracked then, which `git grep` does not read. The comment is worded differently now, and the command prints nothing.

## Checked and found right

- The move: apart from point 0, only the import of the type, its own copy and the head comment differ.
- Point 0: the change is the diff of TWS18S11b.review.md. Taken out for one run, its case is red (1 failed, 27 passed); put back, green. The type of a kept ticket is unchanged.
- `packages/site/test/ticket.test.ts` holds every case the brief lists.
- `altcha-lib` is `catalog:`, version 2.10.0 (MIT), allowed for this file only by `client-packages.json`; the lockfile gained only that entry. No line in `MODULES`.
- `review.test.ts` changed only in an import line. In `tools/kpi` only import lines moved.
- No copied file, so no row for `THIRD_PARTY.md`. No frozen contract file changed. Both lines are in `docs/DECISIONS.md`.

## Commands, on the final code

- `tws18-checks.mjs merged TWS7S09`, `ticket`, `scope`, `kept`: ok.
- `pnpm test packages/server/test/sites/door`: 10 files, 180 passed. `imports.test.ts` with `ticket.test.ts`: 66 passed.
- `node tools/kpi/sites.mjs --only KWS9 --gate --parts abcd`: exit 0, a trial, nothing recorded.
- typecheck, lint and check: ok, as phases of the full verify above, not run singly.
- `tws18-checks.mjs verified TWS18S13b`: run before this report existed, its only complaint was the missing `Verify:` line, which stands above.

## Left for TWS18S15

`docs/HOWTO.md` (line 1662) and `docs/BUILD_REPORT.md` (line 4588) still name the old place. That step's `docs` check looks for the old path in `docs/HOWTO.md` only; the sentence in `docs/BUILD_REPORT.md` ("lies under `sites/door/browser/` until TWS7 brings `packages/site`") is not among the texts it refuses, so it has to be changed by hand.
