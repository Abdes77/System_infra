# Review of TIMPVMS01

No serious fault. Three origins claimed more than their source, three points were missing under "Not confirmed", and one plan correction could not be put in as written. Corrected by three `- TIMPVMS01 (review):` lines at the end of `docs/DECISIONS.md`. The step's report is not edited (under `autobuild/` a reviewer writes only this file), so **the points below go over that report**.

## Problems found

1. **SHOULD, three origins too strong.** All three count as `memory`:
   - "Folder ids stay the same" stands as `note 3.9 [M]`; by the brief a line marked [M] or without a mark is `memory`.
   - "Form of both links" says the note has both parameter names as [S] in its 410 row. That row names `$deltatoken` only; `$skiptoken` stands nowhere in the note.
   - "PKCE and client secret" gives "the secret in the body" as [S]. The note says a secret is required, not where it goes.

   What the later steps build does not change.
2. **SHOULD, missing under "Not confirmed"** (TIMPVMS03 copies that list into the head of the connector, TIMPVMS09 into the owner's list):
   - Folder ids stay the same. If wrong: a folder of the mark is gone, `cursor_expired`, read anew.
   - The client secret in the body. If wrong: no sign-in or refresh succeeds.
   - A contact that moved is removed in the old folder and new in the other. If only the removal comes, the lookup settles it; if only the row comes, it is right as it is; if neither comes, the old folder stays in the table until the next whole read.
3. **SHOULD, plan change 5 (TIMPVMS08) cannot be done as written.** The live test sends what the operations build, and `import_page` refuses an unknown input, so nothing could add `primaryEmailAddress`. The text is under "For the orchestrator".
4. **SHOULD, a gap in TIMPVMS08.** The report says a 404 at the default folder's own `childFolders` address stops the whole read, but the brief of the live test names that call only indirectly. Added to the same text.
5. **NOTE, plan change 6.** `git merge-tree` of this branch with `origin/claude/final-build-timpv1` conflicts in `docs/DECISIONS.md` only (both sides added lines at the end): keep both.
6. **NOTE.** The row "403 without a licence" leaves out that the note gives 403 for a Conditional Access rule too (`insufficient_claims`, [S] 3.10). TIMPVMS07 H10 already covers it.

## For the orchestrator

Plan changes 1 to 4 and 6 of the report can be put in as they are. In place of its change 5, in `autobuild/steps/TIMPVMS08.md`:

- line 60: after "one person by id: status, every member there, `parentFolderId` in the same form" add ", also for a person of another folder than the default one"
- after line 60, two new lines:
  - `- the children of the default folder, asked for by its own id: status and count`
  - `` - one more delta call of the default folder: the address `import_page` built, with `,primaryEmailAddress` put at the end of its `$select` by the test (the operation takes no such input): its status, and in how many rows the member stands (the finished code does not ask for it) ``

In `autobuild/steps/TIMPVMS03.md` line 93 and `autobuild/steps/TIMPVMS09.md`, HUMAN_TODO item 4: after "Not confirmed" of TIMPVMS01 add "with the `TIMPVMS01 (review)` lines of docs/DECISIONS.md".

## Checked

- The four headings; 86 rows under "Outlook facts", each with one of the four origins; the seven `docs` rows against the brief's list; every `note` row for an [S] in the note; every topic of "Facts to cover" has a row. No sentence says that Microsoft was asked.
- `@microsoft/microsoft-graph-types` 2.43.1, unpacked in the scratch folder: every member the report names with its type, no `primaryEmailAddress`, no `DistributionList`, licence MIT, published 3 October 2025. Versions and licences of the two client packages on npm.
- "What exists" against `call.ts`, `registry.ts`, `oauth/refresh.ts`, `oauth/store.ts`, `answer.ts`, `cells.ts`, `define.ts`, `run.ts`, `wait.ts`: it holds. No connector calls Graph today; `login.microsoftonline.com` stands only in the app's own sign-in (`auth/signin-providers.ts`), which TIMPVMS03 leaves alone.
- The plan changes: files, lines, the count of 38 members, `pipedrive.test.ts` line 131, commit `9219d6805`. No other brief names `primaryEmailAddress` as something to build.
- TIMPVMS02 to TIMPVMS07 against the kit, by reading its cases, `refusedWith`, `comesBack`, `buildsOf`, `unformed` and the runner's limits on empty pages: no further contradiction found.
- Nothing copied, no dependency, no product code, no frozen contract file changed.

## Commands

- `node tools/verify.mjs --only check`, after the lines in `docs/DECISIONS.md`: exit 0, `selftest ok: 227 fixtures of 37 checks`, `verify: ok in 106.2 s`.
- No full `pnpm verify`: the brief asks for the check only, and no code changed.

## Not checked

- Microsoft's documentation and service: neither can be reached from here. The [S] marks of the note are taken as they stand.
