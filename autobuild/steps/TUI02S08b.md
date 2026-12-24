# TUI02S08b · A refusal is said where it comes from: roles, versions, members, export and PDF

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Track TUI02, plan `autobuild/plan.json`, spec `autobuild/SPEC.md`. First read `autobuild/steps/TUI02-DESIGN.md`, at least the sections named under "Read" (look, texts, rights, states, browser tests, how a step ends). Report: `autobuild/reports/TUI02S08b.md`, with the line `Verify: exit 0` after one full `pnpm verify` whose log the gate reads.

## Outcome

When the server refuses a role the admin sees which role and why, on publishing, on rolling back and where a member gets roles; and whoever may not export is not offered a button that fails in silence (QU02.6).

## Read

- autobuild/steps/TUI02-DESIGN.md; docs/design/part-12.md 2.13
- packages/builder/src/{store.ts,Builder.tsx,source.ts}, packages/builder/src/versions/VersionsSection.tsx, packages/builder/src/roles-editor/RolesEditor.tsx; packages/builder/test/versions/versions.test.tsx, test/schema-editor/helpers.tsx (`memorySource`, its `refuse`)
- packages/server/src/procedures/builder.ts lines 158 to 245 and 385 to 410 (publish and rollback run the same check: codes and paths); packages/server/src/delegation.ts; packages/server/src/procedures/members.ts lines 86 to 170 and 300 to 340
- apps/client/src/views/settings/members.tsx
- packages/blocks/src/blocks/list/{CsvTools.tsx,Component.tsx}; packages/runtime/src/print/printPage.ts lines 25 to 60 and 95 to 110, packages/runtime/src/render/OpenPageProvider.tsx lines 100 to 170

## Owns

- packages/builder/src/{store.ts,Builder.tsx,versions/VersionsSection.tsx}, packages/builder/src/roles-editor/{RolesEditor.tsx,refusals.ts (new)}
- apps/client/src/views/settings/members.tsx (the roles dialog and the invitation form only)
- packages/blocks/src/blocks/list/{CsvTools.tsx,Component.tsx} (the Export button only), packages/runtime/src/render/OpenPageProvider.tsx (`printPage` only)
- packages/builder/test/roles-editor/refusals.test.tsx, apps/client/test/members-refusals.test.tsx, packages/runtime/test/print-refused.test.tsx (new), packages/builder/test/versions/versions.test.tsx, packages/blocks/test/list/csv.test.tsx
- e2e/access-rules.spec.ts, e2e/a11y/access.spec.ts (added cases); en.json (`builder:roles.refused.*`, `shell:members.errors.*`, `records:list.csv.*`, `records:pdf.*`), ar-XB.json generated

## Interfaces

- **Builder.** `DraftStore` gains `refused: readonly DraftIssue[]`: the `issues` of the last publish or change the server refused, kept after the reload, emptied by the next success. `refusals.ts` (pure) turns issues at `objects.<role id>` into `{ roleId, name, sentence }`: `exceeds_own_rights` "You cannot publish this role: it gives, or gave before, more than you hold yourself."; `last_admin` "Nobody would be left who can manage members.";
  another code a general sentence. Shown as a mark with text in the role list, at the head of the role, and in the builder's head ("2 roles were refused" with buttons that open them). A role that was **removed** has no place in the list: the head names it from the published version. An issue about another object is shown as today.
- **Versions.** `builder.rollback` answers the same codes and paths; the version history shows the same sentences with the role's name (from the version in force, or the draft), never a path or a code for them.
- **Members.** The dialog stays open until the server agreed. `roleIds.<id>` with `exceeds_own_rights` is said under that role's checkbox, `last_admin` and `out_of_range` ("At most 200 roles per person": the number from the answer when there is one, else without it) above the list; the same for an invitation. The checkboxes keep what was chosen. A role the admin does not see is not named.
- **Export.** The list's Export button stands there for a role that may not export today, and its refusal says "You may not import into this list". It is offered only while `access.export?.allow !== false` (absent means as reading); a refusal says "You may not export these records."
- **PDF.** Today `printPage` fails with `export_refused` and only logs it. The runtime withholds `printPage` when the resolved `access.export` of the type of the page's own record has `allow: false`, so detail and calendar draw no button without any change of theirs; where a condition decides (per record, or `opaque`) the button stays and a refusal is a toast "You may not make a PDF of this record.", any other
  failure "The PDF could not be made." No block's markup changes (TUI09 owns the detail).

## Screens

- Look: section 1 of the design file (list, form). States: refused in each of the five places, saving, tried again and accepted. Phone: sentences wrap under their role. Screen reader: `role="alert"`, tied to the checkbox or the role by `aria-describedby`; the focus stays.
- Browser test (added): a lesser admin (a role with `manageMembers`, `config.edit.roles`, `config.publish`, made in the test) tries to widen a role, to roll back to a version with a wider one, and to hand out the admin role: the sentence stands at the role each time. A member whose role does not export sees neither Export nor PDF, and `records.exportCsv` answers `FORBIDDEN`. a11y: a refused role and the members dialog with a refusal, one scan each. Pictures `role-refusal`,
  `member-roles-refusal`.

## Done when

- `pnpm test packages/builder packages/blocks/test/list packages/runtime apps/client/test/members-refusals.test.tsx apps/client/test/page-data-chunks.test.tsx` passes; no sentence shows a path, a code or an id
- cases: one role, several, a removed one, `last_admin`, an unknown code, a refusal emptied by the next success and kept by a reload; the same on rollback; the PDF with allow false, a condition that admits and one that does not, `opaque`, absent
- `pnpm test:e2e e2e/access-rules.spec.ts e2e/a11y/access.spec.ts e2e/members.spec.ts e2e/builder-roles.spec.ts e2e/extras/pdf.spec.ts e2e/extras/csv.spec.ts` passes with the pictures
- `pnpm bundle:report` and `node autobuild/steps/tui02-checks.mjs shell 1.5` pass
- `Verify: exit 0` from one full run

## Out of scope

- Working out on the screen whether the server would refuse (`roleDelegationIssues` runs in the browser, but the server's answer is the one shown); the look of detail and calendar; "sign out of the workspace" for a member (TUI01).

## Working

Run independent suites at the same time in one command where they share no port, database or build output. Keep any measuring script you write near one minute unless a longer run is needed for a reliable reading. Never drop, shorten or skip a test or a check to save time, and never raise a limit. A command over ten minutes runs detached (section 8).
Do not change: any frozen contract file (`packages/*/test/contract`, `docs/contracts`), `packages/ui`, migrations, `tools/checks`, the runners' configurations, the plan and the briefs. Today's shell has no registry yet (TUI01 builds it): each entry and route stays one line marked `TUI01:`.
No new dependency, workspace packages included: it changes the protected pnpm-lock.yaml and the whole attempt is lost.
The app's build finds Tailwind classes only in the `src` of packages/ui, blocks, runtime and apps/client, never in packages/builder: use there only classes those already use, and leave apps/client/tailwind.ts alone.
Reviewer: changed nothing, run only what a doubt needs; changed files, run the tests they touch and one full verify (section 8, "For the reviewer").
