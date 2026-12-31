# TBLK1S03 · One `problemOf`

## Outcome

One function turns a refused call into the key of our text. The seven copies in the settings pages are gone and people read the same words as before.

## Read

- autobuild/SPEC.md Q60.5
- in apps/client/src/views/settings: `problemOf` with its callers in organisation.tsx (65), members.tsx (58, 234), domain.tsx (47), groups.tsx (80), member-org.tsx (38), email/common.tsx (29, 45),
  connections.tsx (171, 239, 446, 932); parts/problem.ts and its importers (`grep -rn "parts/problem"`)
- apps/client/src/api.ts lines 55 to 62; packages/ui/package.json; the error texts in packages/i18n/locales/en.json (`shell:organisation`, `members`, `domain`, `userGroups`, `memberOrg`, `email:errors`, `connectors:errors`)
- packages/server/src/auth/members.ts lines 70 to 90 (which codes an invitation is refused with)

## Owns

- packages/ui/src/problem.ts, its entry `"./problem"` in packages/ui/package.json, packages/ui/test/problem.test.ts
- the seven files above, parts/problem.ts (removed) and its importers; `errorCode` in apps/client/src/api.ts; the imports of apps/client/test/{connections,email-page,settings-parts}.test.tsx; docs/DECISIONS.md

## Interfaces

`@erp/ui/problem` (TBLK2 to TBLK12 use it), pure, no React, not exported from `@erp/ui` itself:

- `errorCode(error)`, `issuesOf(error)`, `conflictReason(error)`, type `Issue`: moved as they are. `api.ts` re-exports `errorCode`, so its importers stay as they are.
- `problemOf(error, map, fallback = 'generic')` → `{ key, values?, path? }`. `map` (`Readonly<Record<string, string>>`) is asked in this order: `CODE:reason` (`data.reason`), `CODE:<issue code>` (the first issue that has a
  line; `path` is its path), `CODE`. `values`: the numbers and strings at the top of the error's `data`, left out when there are none. Own properties only (`constructor` as a code finds nothing). Never throws.

Each page keeps a constant map beside its texts. Things to keep: organisation answers keys with `errors.` in front except `reloaded`; members gives `used` and `limit` 0 when the server sends none, and its
`includes(…)` tests stand for `user_is_already_invited_to_this_organization` and `user_is_already_a_member_of_this_organization` (write both the long codes and the short ones); connections names
every issue code that has a text in `connectors:errors`. The tests of connections and email import a small named function of the page (`connectionProblem`, `emailProblem`, each one line over `problemOf`) in place of the old one; their
assertions stay word for word.

Two differences may remain, each with a DECISIONS line: an answer with several issues shows the first one we have words for (before: "generic" when the first had none), and a connection refused with a code
without a text shows the general sentence (before: the bare key).

Admin's own `issuesOf` and the functions of the same name in packages/blocks (`datasource.table`) and packages/runtime (`idb-queue`) do something else and stay.

## Done when

- problem.test.ts: for each of the seven pages a table with every code its old copy knew (code, reason or issue, and the expected key, written out, not computed), plus: unknown code, no `data`, `null`, a plain `Error`, order of the three
  forms, values, path. Import the pages' maps where that needs no page; else copy the map's cases into the page's own test
- every key a map can give exists in packages/i18n/locales/en.json (a test over the seven maps)
- `grep -rnE "function problemOf\b" apps/client/src` finds nothing, and `apps/client/src/views/settings/parts/problem.ts` is gone
- `pnpm test packages/ui apps/client` and `pnpm test:e2e e2e/members.spec.ts e2e/org-units.spec.ts` pass, no assertion changed
- the report has `Shell:` with shellKb of `pnpm bundle:report` (takes 3 s; 344.25 kB before this track, limit 350): not over 344.75
- the gate's commands exit 0; the full verify follows (below)

## Commands

While you build, run only this step's own tests. May run together in one call: `bash autobuild/steps/tblk1.sh lanes 'pnpm test packages/ui apps/client' 'pnpm typecheck && pnpm lint'` (no database, about 160 s). The browser suite (about 135 s) alone.
Never together: two commands of the browser stack (ports 3000 and up, database `erp_e2e`: `pnpm test:e2e`, `test:a11y`), two that write
`apps/client/dist` (`pnpm bundle:report`, `pnpm kpi:k6`), two `node tools/verify.mjs --only ...` (each empties `.tmp/verify`).
`pg_ctlcluster 16 main start` first if PostgreSQL is down.

Give long calls `timeout: 600000`.

Last, when every code file is final, run every command named under "Done when" once more. **You do not run `pnpm verify`.** The step's one full verify starts when the gate has committed your work, in a
worktree of its own, and the step does not end before it is green. A red one costs an hour and more, so look beyond your own package first: `grep -rl` who imports or lists what you changed, and run
those tests too. Never raise a limit, and never skip, loosen, narrow or repeat less of a test or a check.
A line the gate looks for in the report (those named under "Done when") starts at the first column, without markup.

## For the reviewer

You did not see the work. Take each old function from `git show HEAD~1` or the diff and compare it answer by answer with the new map: every code the server can send for these procedures, the values in the seat sentence, what `isStale` and `onConflict` do. A changed sentence is a MUST.
**The full verify of the built code runs beside you** in a worktree of its own (`/home/user/tblk1-verify`: leave it alone). Meanwhile read and edit here as you like, but start nothing that uses a test
database, a browser, a port or many CPUs (`pnpm test`, `test:e2e`, `typecheck`, `lint`, `check`, `check:selftest`, `bundle:report`, `modules:catalogue`): it would disturb the run and give false failures.
Do all your reading first. Then `bash autobuild/steps/tblk1.sh verify TBLK1S03` (`timeout: 600000`; the same call again while it exits 3) until it shows `VERIFY-END`, and then your own commands.
If it is red: repair the cause, prove it with the test that failed, say so in the review, and give the same command again; it then runs on your repaired code. A test of another subject that fails: run
it alone, then once more with `--new`, and write both outputs into the review.
If you changed a file: after `VERIFY-END` this step's tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn until they pass. After a green run you do not run the
full verify again; TBLK1S09 runs it on the final code.

## Out of scope

- Page parts (TBLK1S04); texts; the scheduling page's `problemOfIssue`; other pages with their own way of reading errors.
