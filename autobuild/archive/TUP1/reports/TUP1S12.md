STATUS: DONE

All commands below ran one after the other on the final tree, after the last change of code, tests and documents.

- `node autobuild/steps/tup1-checks.mjs cases packages/runtime/test/personal/own-pages-menu.test.tsx 'own menu=6'`: `6 cases .. passed; own menu=6`
- `node autobuild/steps/tup1-checks.mjs cases packages/server/test/personal/return.test.ts 'return=4'`: `10 cases .. passed; return=4`
- `pnpm test` over the paths of the brief (runtime personal and nav, client personal-layout, own-page and shell-personal, server personal, personal-apply, personal-users-table, tenant-tables, record-version, both export-delete files): `Test Files 49 passed (49)`, `Tests 753 passed (753)`
- Besides: `pnpm test packages/db/test packages/server/test/assistant packages/i18n`: `277 passed | 1 skipped (278)` files, `7081 passed | 1 skipped (7082)` tests; the skipped one is not of this step
- `node autobuild/steps/tup1-checks.mjs shell`: `the shell went from 348.71 kB (20ffb91152) to 349.79 kB gzip`, exit 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0
- `node tools/checks/frozen.mjs --reviewed`: `54 frozen files match the manifest and are reviewed`
- `surface TUP1S12`: `32 path(s) changed by TUP1S12, none it must not touch; no test loosened`; `surface track`: `178 path(s)`, the same; `owed` and `docs`: exit 0

Red first: on the joined tree before the repair all six `own menu` cases failed: 1 the page at the end and not in its place, 2 not first as arranged, 3 the hidden page shown, 4 at the end once the code was loaded, 5 the hidden page shown by the fallback, 6 the app drawn instead of `loading`. In find.test.ts "open", "delete", "rename" and "change a deal" found a row of `personal.pages` first ("show" and "move" were green at once); the card of `personal.layout.change` with an own page was `hidden`. Green at once: `return 4`, the new case of record-version.test.ts, the new case of layout.test.ts (the server already placed and hid own pages). `client 15` was written after the repair; it is red with the address `/p/<id>`.

`return 4` with TUP1S11's repair taken back (`countLeavingAnew` out of `recordJoining`): red, as are `return 1`, `return 2` and the case on a forgetting under way. The file is restored.

Planted, each restored: `withOwnPages` called again on the arranged menu: `own menu 3`. The address `/p/<id>`: `own menu 1`, `2`, `client 15` and five of TUP3. `isSeen` without own pages: `own menu 6`, `code 4`. Hidden pages not cut from the fallback: `own menu 5`. Doubles kept: `own menu 4`. Hidden own pages kept by `menuOf`: `own menu 3`. Own rows by the alphabet in find.ts: three cases. The card naming fields only: its case. The number of an entry that names its version not read by the restore: two cases of record-version.test.ts.

Joined: looked at with `git show --cc 7ab6069364` and a script over the 39 files both sides changed: no code lost or doubled in contract/index.ts, procedures/index.ts, isolation-inputs/personal.ts, runtime index.ts, db schema/tenant.ts and tenant-tables.ts, lifecycle/export.ts and restore/versions.ts, or their counts (69 to 70 tables). Wrong in behaviour, and repaired: RuntimeShell.tsx and shell.tsx (own pages added behind an arranged menu, hidden ones too), usePersonal.ts (`isSeen`), assistant/rules/personal.ts (words, and the card of a layout change). ARCHITECTURE.md and HOWTO.md are corrected where the joining made a sentence untrue.

The four failing tests: (1) rules.test.ts: the product was wrong; the words "open", "rename" and "delete" left the rows of `pages.*`, and find.ts answers rows of `personal.` last among equals. The assertion holds for the whole group; only the count of titles went from 4 to 9. (2) record-version.test.ts: the product was right; the page belongs to a second member, the expectation of 4 is unchanged, and a new case shows the number is never too low for a page. (3) personal-layout.test.tsx `client 4`: now expects "My week" behind the role's entries. (4) export-delete/personal-layer.test.ts: the case has its own workspace, expectations unchanged.

Expectations changed: `client 4` (two lines, above), `code 4` of code.test.tsx (own pages alone now wait for the code, brief point 5) and the 4 to 9 in rules.test.ts. All three are this track's tests. No expectation of TUP3 changed.

The fallback: `withOwnPages` stays, and is given the pages without those the layout hides (`ownPagesOf`), so a hidden page is not shown while the code is loading or cannot be loaded. Limit: with the feature `personal.layout` off the layout is not used at all, so a page hidden before shows again, as do the role's entries hidden before. Only its owner sees it.

Callers: `ownPageItems`: `withOwnPages` and `menuOf`. `withOwnPages`, `menuOf` and `personalMenu`: RuntimeShell.tsx alone. `ownPagesOf`: apps/client/src/views/shell.tsx alone. `findActions`: exported by assistant/index.ts; in this repository only tests call it. `loggedVersions`: only the comment at `REMOVALS` changed.

Also changed: packages/server/src/assistant/find.ts: of rows that match equally well those of `personal.` are answered last, because their paths share the verbs of the records and no choice of words changes that.
Also changed: packages/server/src/assistant/rules/records.ts: "rename" is now a word of `records.update`, because "rename a deal" did not find the row of the record at all.
Also changed: packages/server/test/assistant/find.test.ts: it holds the new cases on what "open a deal" and the like find, which point 1 of the brief asks for.
Also changed: apps/client/test/shell-personal.test.tsx: its start loads the code of the layer before fake time begins, because a start with own pages now waits for that chunk; no expectation changed.
Also changed: packages/db/test/write-path/exports.test.ts: TUP1S11 exported `countLeavingAnew` without entering it in the reviewed list of this test, which was red for that; the list gains that one name with its review line.

Deviations: the top of the menu is arranged by `menuOf` and not by `applyPersonalNav`, which lays only what lies deeper, because the entries of modules stand at the top too and are no items of the configuration. Five paths outside "Owns" changed (above). The case `shell personal: without the feed ..` failed in two of four runs after `isSeen` changed, since a chunk arrives in real time and the test runs on fake time; with the code loaded first, six of six runs passed. One of my own extra test runs was stopped at its ten-minute limit; what it covered of packages/db and packages/i18n ran again in the list above, and the isolation, api-contract and api-keys tests ran in a later run (106 of 107 files passed; the one red was exports.test.ts, since repaired).

Skipped: no live check belongs to this step. `pnpm verify` and the browser suite were not run, as the brief says; GitHub runs them on bundle 23.

Rule 14: nothing generic was written, so nothing was searched for. Open points and choices: seven lines `TUP1S12` at the end of docs/DECISIONS.md.
