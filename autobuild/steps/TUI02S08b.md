# TUI02S08b · A refusal is said where it comes from: roles, versions, members, export and PDF

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens. Rule 17, "Blocks first", holds too (section 9 of the design file).

Track TUI02, plan `autobuild/plan.json`, spec `autobuild/SPEC.md`. First read `autobuild/steps/TUI02-DESIGN.md`, at least the sections named under "Read" (look, texts, rights, states, browser tests, how a step ends). Report: `autobuild/reports/TUI02S08b.md`, with the line `Verify: GitHub` (section 8, "The full verify runs on GitHub").

## Outcome

When the server refuses a role the admin sees which role and why, on publishing, on rolling back and where a member gets roles; and whoever may not export is not offered a button that fails in silence (QU02.6).

## Read

- autobuild/steps/TUI02-DESIGN.md; docs/design/part-12.md 2.13
- packages/builder/src/{store.ts,Builder.tsx,source.ts}, packages/builder/src/versions/VersionsSection.tsx, packages/builder/src/roles-editor/RolesEditor.tsx; packages/builder/test/versions/versions.test.tsx, test/schema-editor/helpers.tsx (`memorySource`, its `refuse`)
- packages/server/src/procedures/publishing.ts, `publishCheck` and its head (publish and rollback run the same check: codes and paths); packages/server/src/config-edit-rules.ts, `rollbackFeatureIssues`; packages/server/src/delegation.ts; packages/server/src/procedures/members.ts, `assignRoles`, `invite`, `setRoles` and the check of the roles of an invitation above `assignRoles`
- packages/builder/src/store.ts, `publishIssueText`, `describeError` and `applyOps(ops, onRefused?)`, and en.json `builder:publishIssue.*` (what main says of a refusal today, in one line)
- apps/client/src/views/settings/members.tsx
- packages/blocks/src/blocks/list/{CsvTools.tsx,Component.tsx} (the import is a dialog of its own, `ImportDialog.tsx`: not touched); packages/runtime/src/print/printPage.ts lines 25 to 60 and 95 to 110, packages/runtime/src/render/OpenPageProvider.tsx lines 100 to 170

## Owns

- packages/builder/src/{store.ts,Builder.tsx,versions/VersionsSection.tsx}, packages/builder/src/roles-editor/{RolesEditor.tsx,refusals.ts (new)}
- apps/client/src/views/settings/members.tsx (the roles dialog and the invitation form only)
- packages/blocks/src/blocks/list/{CsvTools.tsx,Component.tsx} (the Export button only), packages/runtime/src/render/OpenPageProvider.tsx (`printPage` only)
- packages/builder/test/roles-editor/refusals.test.tsx, apps/client/test/members-refusals.test.tsx, packages/runtime/test/print-refused.test.tsx (new), packages/builder/test/versions/versions.test.tsx, packages/blocks/test/list/csv.test.tsx
- e2e/access-rules.spec.ts, e2e/a11y/access.spec.ts (added cases); en.json (`builder:roles.refused.*`, `shell:members.errors.*`, `records:list.csv.*`, `records:pdf.*`), ar-XB.json generated

## Interfaces

- **Builder.** `DraftStore` gains `refused: readonly DraftIssue[]`: the `issues` of the last publish or change the server refused, kept after the reload, emptied by the next success. It is set in `afterRefusal` and in the `catch` of `publish` (store.ts since main 287ac68c80; the ref `refusals` there is a counter, another thing, and `src/assist/refusal.ts` words the refusals of the AI help). An `applyOps` with `onRefused` and a proposal say their refusal themselves and do not fill the list. `refusals.ts` (pure) turns issues at `objects.<role id>` into `{ roleId, name, sentence }`: `exceeds_own_rights` "You cannot publish this role: it gives, or gave before, more than you hold yourself."; `last_admin` "Nobody would be left who can manage members.";
  `feature_off` (a rollback only, the key in `message`) "This version has other access rules for this role than the plan of this workspace lets you change." or, for `access.tags`, "… other rules by tag …"; another code a general sentence. Shown as a mark with text in the role list, at the head of the role, and in the builder's head ("2 roles were refused" with buttons that open them). A role that was **removed** has no place in the list: the head names it from the published version. An issue about another object is shown as today.
  The check answers more than these, and none of it is a role's: at a **field** `exceeds_own_rights` with the `message` `field_shown`, `field_returning` or `field_hidden`, and `type_changed`; `invalid_formula`; the codes of workflows. They keep main's words (`publishIssueText`, `builder:publishIssue.*`). So a role is known by its id in the draft or the published version, never by the code, and `refusals.ts` takes `publishIssueText` for the rest: no second text for the same thing.
- **Versions.** `builder.rollback` answers the same codes and paths; the version history shows the same sentences with the role's name (from the version in force, or the draft), never a path or a code for them.
- **Members.** The dialog stays open until the server agreed. `roleIds.<id>` with `exceeds_own_rights` is said under that role's checkbox, `last_admin` and `out_of_range` above the list. For `out_of_range` the answer holds no number, so the sentence has none: "This person would hold more roles than this workspace allows." (true for a limit of 0 too, which is valid and means no role at all); the same for an invitation. `problemOf` has no case for these three codes today and says "generic". The checkboxes keep what was chosen. A role the admin does not see is not named.
- **Export.** The list's Export button stands there today for a role that may not export. It is offered only while `access.export?.allow !== false` (absent means as reading). Its refusal has its own words since main 5067f0a71 (`records:list.csv.exportForbidden`, "You may not export this list."): they stay, and a test holds them.
- **Room in the first load.** `OpenPageProvider.tsx` imports `../print/printPage.ts` for the press of a button only: load it with `import()` in `printPage`, so that the three functions it takes from it, `print/pdf.tsx` and `print/tree.ts` leave the first load (measured at the merge of main e7da8fba17: 1.71 kB less). A chunk that does not come ends in the same `catch` as a PDF that could not be made; whose page it is (`mine()`) is asked after the load too. What the new check of this step needs before the press must not bring the module back.
- **PDF.** Today `printPage` fails with `export_refused` and only logs it. The runtime withholds `printPage` when the resolved `access.export` of the type of the page's own record has `allow: false`, so detail and calendar draw no button without any change of theirs; where a condition decides (per record, or `opaque`) the button stays and a refusal is a toast "You may not make a PDF of this record.", any other
  failure "The PDF could not be made." No block's markup changes (TUI09 owns the detail).

## Screens

- Look: section 1 of the design file (list, form). States: refused in each of the five places, saving, tried again and accepted. Phone: sentences wrap under their role. Screen reader: `role="alert"`, tied to the checkbox or the role by `aria-describedby`; the focus stays.
- Browser test (added): a lesser admin (a role with `manageMembers`, `config.edit.roles`, `config.publish`, made in the test) tries to widen a role, to roll back to a version with a wider one, and to hand out the admin role: the sentence stands at the role each time. A member whose role does not export sees neither Export nor PDF, and `records.exportCsv` answers `FORBIDDEN`. a11y: a refused role and the members dialog with a refusal, one scan each. Pictures `role-refusal`,
  `member-roles-refusal`.

## Blocks first

No new screen. Existing blocks and an existing coded page say more: `list` and the runtime's `printPage` (for `detail` and `calendar`) offer a button only to whom it can serve, on every page that uses them, without a new setting: a right is not a page's choice. The members page is code from before the rule and stays code here; part 60 converts it. The report has the line `NOT FROM BLOCKS: members page: coded before the rule, only its refusals change here`, and for the role editor and the version history the line of TUI02S07a's brief.

## Done when

- `pnpm test packages/builder packages/blocks/test/list packages/runtime apps/client/test/members-refusals.test.tsx apps/client/test/page-data-chunks.test.tsx` passes; no sentence shows a path, a code or an id
- cases: one role, several, a removed one, `last_admin`, an unknown code, a refusal emptied by the next success and kept by a reload; the same on rollback; the PDF with allow false, a condition that admits and one that does not, `opaque`, absent
- `pnpm test:e2e e2e/access-rules.spec.ts e2e/a11y/access.spec.ts e2e/members.spec.ts e2e/builder-roles.spec.ts e2e/extras/pdf.spec.ts e2e/extras/csv.spec.ts` passes with the pictures
- `pnpm bundle:report` and `node autobuild/steps/tui02-checks.mjs shell 1.5` pass: at most 350 kB (section 3 of the design file), and the report shows the first load at least 1.5 kB smaller than before the step. `OpenPageProvider.tsx` is in the first load, so it gets the check and the toast's key only; `refusals.ts` is in the builder's chunk, the members page and the list block are chunks of their own, and none of them is imported from a file the first load has
- `Verify: GitHub` stands alone on a line of the report (section 8)

## Out of scope

- Working out on the screen whether the server would refuse (`roleDelegationIssues` runs in the browser, but the server's answer is the one shown); the look of detail and calendar; "sign out of the workspace" for a member (TUI01).

## Working

Run independent suites at the same time in one command where they share no port, database or build output. Keep any measuring script you write near one minute unless a longer run is needed for a reliable reading. Never drop, shorten or skip a test or a check to save time, and never raise a limit. A command over ten minutes runs detached (section 8).
Do not change: any frozen contract file (`packages/*/test/contract`, `docs/contracts`), `packages/ui`, migrations, `tools/checks`, the runners' configurations, the plan and the briefs. The shell's registry is in main: how a page gets its address and its entry stands in section 3 of the design file, and no route is written.
No new dependency, workspace packages included: it changes the protected pnpm-lock.yaml and the whole attempt is lost.
Tailwind classes used in packages/builder are built like those of every package the app draws with (`packages/ui/tailwind.ts`), and the stylesheet is part of the first load: use classes that exist where one does the job, and leave both `tailwind.ts` files alone.
Reviewer: changed nothing, run only what a doubt needs; changed files, run the tests they touch and write `Verify: GitHub` (section 8, "For the reviewer").
