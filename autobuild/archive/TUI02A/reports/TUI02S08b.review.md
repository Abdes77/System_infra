No changes needed.

Verify: GitHub

Run 52748507493 (`ci`) is green on 81db1c8f51 (asked with `gh api`), and `git diff 81db1c8f51 -- . ':!autobuild'` is empty, so it is the same code. Run here: `pnpm test packages/builder/test/roles-editor/refusals.test.tsx packages/builder/test/versions packages/blocks/test/list/csv.test.tsx packages/runtime/test/print-refused.test.tsx apps/client/test/members-refusals.test.tsx apps/client/test/page-data-chunks.test.tsx`, 6 files, 156 tests passed. Not run here: the full verify, the browser suites (their cases were read) and `pnpm bundle:report`. No frozen contract file was changed by the step.

Checked, by reading the brief, fe1428e887, the parts of 982a4d0f1d that belong to this step, and the code as it stands:

- **The store's `refused`.** Set by a refused publish or change after the reload, emptied by the next stored change, publish, discard and proposal, and when the base version moves. A refusal its caller words itself is not kept there. `errorOfRefused` compares the texts, so another problem is still shown.
- **Another object's refusal.** What is not a role's goes through `otherRefusals` in the builder and in the version history; nothing is dropped. While a removed role's name is asked for, one general sentence stands; when the question fails, main's line returns.
- **Codes and paths against the server** (`publishCheck`, `Delegation.uncovered`, `checkRoles`): `objects.<id>` and `roleIds.<id>` as the code reads them. `last_admin` always names a role of the published version, so its name is found.
- **Members dialog.** A second press sends nothing, the choice stays, and an answer for a dialog that was closed or opened anew goes to the page and not into the other person's dialog. A role that is not offered is not named.
- **Export and PDF.** Export goes only at `allow: false`. The PDF check walks the same visible blocks and needs as `printNeeds`, and withholds only what `loadPrintContext` would refuse, or, without a record of its own, a page that reads nothing exportable. A condition and `opaque` keep the button and get the toast.
- **Tests.** Every case the brief lists has an assertion on the exact sentence or on the button. No test was weakened; the one changed expectation in `versions.test.tsx` holds the new sentence word for word. I did not break the code to see them fail.

Review items (all low, found by reading, not reproduced; nothing changed for them):

1. `packages/builder/src/store.ts`, `publish`: a refused publish does not raise `refusals.current`. A page edit whose save starts while the publish is on its way and ends after the refusal therefore empties `refused` and `error` at once, and the admin may not see the reason. The clearing of `error` was so before this step. Publishing again says it again.
2. `packages/builder/src/versions/VersionsSection.tsx`, `choose`: opening the question for another version, or cancelling, leaves the sentences of the refused version standing, and they do not say which version they are about. Emptying `error` and `refused` there would do.
3. `apps/client/src/views/settings/members.tsx`: closing the dialog while it saves and opening it again for the same person before the answer starts from the roles shown in advance. After a refusal the refused role is still ticked there and counts as held, so the next save sends it again. The server refuses it again; nothing wrong is stored.
4. Same file: the checkboxes of the invitation form stay usable while it sends, so a refusal can stand under a role that was unticked meanwhile.

Already known and going into TUI02S09: main's technical line at a named field on rollback, the feature names in two sentences, no time limit when `config.resolved` hangs.
