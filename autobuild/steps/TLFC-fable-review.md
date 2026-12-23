# Combined review of the isolation and permission changes of track TLFC

Not a step of the plan. The track session starts it once, on **Fable at high**, with an agent that did not see the work, after TLFCS15 is closed and before TLFCS17 is started (COORDINATION section 13, point 1; docs/REQUIREMENTS.md section 12). If the account's Fable
usage of the week is at 70 % or more, it is done on Opus at high at once, `autobuild/FABLE_OWED.md` gets one line (track, the four steps, their commits), and it is done again on Fable after the reset.

## Outcome

One independent judgment on everything in this track that changes who can reach what: a tenant's file cannot be read through the new opening, the client role gained one harmless function, and nobody can switch or turn back a platform-wide change without the right for it.

## Read

- This page, `CLAUDE.md`, the "Contract" sections of `autobuild/steps/TLFCS05.md`, `TLFCS06.md`, `TLFCS07.md`, `TLFCS15.md`, and the section `## Final build, track TLFC` of docs/DECISIONS.md
- The diffs: `for s in 05 06 07 15; do git log --format=%H --grep="^TLFCS$s" origin/main..HEAD; done`, then `git show` of each commit without `autobuild/`
- docs/contracts/tenancy.md sections 1.2, 1.7 and 3; the four review reports `autobuild/reports/TLFCS{05,06,07,15}.review.md` **only after** your own reading, to compare

## What to examine

1. **Migration 3900 (TLFCS05).** `finder_catalogue_active` is the only new right of `erp_client`, and it answers nothing of a tenant. `activate`, `put`, `clean`: refused to the client role; `put` and `clean` refuse the admin role inside. `search_path`, types, owner, grants after a fresh database and after an upgrade.
   The lists that grew (`client-role.extras.json`, the surface list, the isolation inputs) say exactly what the catalog says.
2. **Migration 3901, permissions and undo (TLFCS06).** `finder_changes` cannot be changed or deleted by an app role. The grants give `support` reading only, and do not undo what staff edited. `undoFinderChange`: order of insert, check and undo; two at once; a kind nobody knows; a change of the value in between; a rollback leaves nothing.
3. **Shared reading in the file store (TLFCS07).** Try to get one byte under `t/` through `readShared`, on S3 and on disk: spellings, encodings, values that are not strings, links, a key that changes between check and use, limits. Nothing but reading was opened; no text of a request reaches the key; no error or log holds a tenant's key.
4. **Staff procedures (TLFCS15).** Each of the four with no session, `support`, a role with one unrelated permission, a role with each advertising permission alone. Undo without the permission of the kind. Whether `canUndo` or an error tells more than `advertising.read` may know. The audit row stands or falls with the change.
5. **The import's side.** `tools/finder/store.mjs`, if TLFCS11 is built: can it touch a tenant's file, or fall back to the app's key?

## Do

- Write attacks as tests where one is missing, repair what you find in the working tree, each with its test. No test, limit or check is loosened. No commit.
- Run `pg_ctlcluster 16 main start`, then `pnpm test packages/server/test/isolation packages/server/test/files packages/db/test/security packages/db/test/platform packages/server-admin/test/finder packages/server-admin/test/staff-roles packages/api-contract-admin` and the three
  phases `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The full verify on the final code is TLFCS17's.

## Done when

- `autobuild/reviews/TLFC-isolation-permissions.md` exists, in this form: line 1 `Verdict: pass` or `Verdict: open`; `Model:`; `Commits:`; then for each of the five points what was tried, what was found, what was changed; then `Open:` with `none` or a list
- one sentence each: can a tenant's file be reached; can the client role change anything; can somebody undo without the right
- the tests above pass on your last state

## For the track session

Commit the repairs and the report together (`TLFC: independent review of isolation and permissions`), push, then go on with the plan. TLFCS17's gate refuses to pass without the report or with `Verdict: open`.
