# TUI02: who may see and do what

Part 59, priority 1, branch `claude/final-build-tui02`. Sources, in this order: the owner's words in
`docs/REQUIREMENTS.md` sections 4.1, 12, 21 and 23; `autobuild/designs/vanyre/BRIEF.md` and its mock-ups
`NavSettingsV2` (21 v2), `DesignClient` (28), `ShellDesktop` (13), `BlockForm` (25); `docs/design/part-12.md` (2.6 to 2.15, 4.1,
4.3, 4.5); `docs/design/part-59-screens-first-cut.md`, section "TUI02"; rows 85 to 90 and 94 to 96 of
`autobuild/UI_DEFERRED.md`. First written on 23 December 2026 from the first cut; **compared with the code of main
84d043c3e and corrected the same day by the track's planner** (what was corrected: section "Corrections"). The findings
of three independent reviewers of the plan are worked in; `autobuild/PLAN_REVIEW.md` answers each.

## What people get

A company's admin decides, in words, which records a role reaches, which fields and actions it has, and checks for any
person and any record what that means. They say from which networks people may work, and read and export the log of who did what.

## Requirements

- **QU02.1 Unit field.** A field of type `orgUnit` is chosen from the tree of units (searchable, indented by depth, archived ones
  not offered but still named where a record holds one) and shown by the unit's name in lists, details, forms and the list's
  filter. It works whatever `access.rules` is, because a template may bring such a field.
- **QU02.2 Which records a role reaches.** Per record type and action: not allowed (a rule that is stored as such stays stored), every record, own records, records of my units, my
  units and those below (the branch), records owned by colleagues, records linked through a field, records that match a condition. Written in words
  an admin understands, with what is missing said (a type without a unit field, an empty list of units).
- **QU02.3 Condition editor.** One component with a written interface (`autobuild/steps/TUI02-CONDITION.md`), used here for roles and
  by TUI04 and TUI05 for theirs; it takes the variables its caller names, here the role variables. A condition it cannot show is shown as such, in words, and kept unchanged by every save.
  A condition that is not complete is never stored as a wider one, and one that reaches everybody without a unit says so. The field editor offers the unit field and its default ("the creator's unit").
- **QU02.4 Proof.** A browser test of a branch manager's view: the records of their branch and no other, a contact through its account. The staff plan
  tab shows the number of roles per user (default 200) and lets staff raise it.
- **QU02.5 Field tags.** Tags in the field editor (`personal`, `financial`, `secret` and the company's own); tag rules in the role editor (hidden or
  read-only, for every record type or one). Feature key `access.tags`, new, starting off.
- **QU02.6 Named actions.** Per record type in the role editor, `export` first: as reading, not allowed, or a reach of its own. A refusal
  (`exceeds_own_rights`, `last_admin`, `out_of_range`) is shown at the role it is about: on publishing, on rolling back to an
  earlier version, and where a member gets roles. Whoever may not export is offered neither the Export nor the PDF button.
- **QU02.7 "Check access" of a member.** Per record type, and for one record when given: what this person may see and do, which role
  gives it, which fields are hidden and why; and their rights in the workspace with the role that gives them.
- **QU02.8 "Who can see this?" on a record.** For admins only: the members who can see it and through which role, the condition in words, and for one
  member the whole answer of QU02.7. "It depends on something you cannot see" is an answer of its own.
- **QU02.9 Settings, Network.** The allowed ranges, the address the admin uses now, a warning before a list takes effect, and the server's
  refusal (`would_lock_out`) in words. The server's guard is the one that counts.
- **QU02.10 Settings, Audit log.** Filters, pages, export; what is masked in the list is masked in the export.
- **QU02.11 Every screen.** Loading, empty, error and no-permission states; phone width without sideways scroll, keyboard, screen reader;
  catalog texts, `start/end`, tokens; a browser test and `pnpm test:a11y` in English and `ar-XB`; the server refuses again when a page is opened by its address;
  what a member may not see is not named, not counted and not hinted at in an error or an empty state. Pictures at desktop and phone width.
- **QU02.12 Closing.** The track lands in two parts (order 1264, 31 December 2026): first S01 to S10 and S13a, then the pages "Check access" and "Who can see this?" (S11a, S12c). For each part one independent review on Fable (TUI02S13c, TUI02S17: Opus at high reviews and repairs, Fable at high then reviews the whole part, those repairs included), the acceptance run (S13d, S18), the documents (S13d, S19). Where this file names S16 to S18 for a page of the first part, S13b to S13d do it for that part.

## What stands in main, and what each screen calls

| Id | Server procedure (contract file) | Right and key | Screen or block it extends |
| --- | --- | --- | --- |
| QU02.1 | `org.unitsList` → `{ units: { id, parentId, kind, code, name, archived, version }[] }` (`contract/org.ts`) | any member, `org.units` | `packages/blocks/src/fields/{FieldInput,FieldValue}.tsx` (today the unit's id as text), `blocks/list/FilterEditor.tsx` (id as text) |
| QU02.2, 3, 5, 6 | `builder.draftGet`, `builder.draftApply { expectedRev, ops }`, `builder.publish { baseVersion, expectedRev, note? }` (`contract/builder.ts`); `VALIDATION` `{ issues: { path, code }[] }`: `feature_off` at `ops.<i>`, `exceeds_own_rights` and `last_admin` at `objects.<role id>` | `config.edit.roles`, `config.edit.data`, `config.publish`; `builder`, `access.rules` | `packages/builder/src/roles-editor/`, `schema-editor/`, `forms/ExprEditor.tsx`, `store.ts` |
| QU02.6 | `members.setRoles { userId, roleIds }`: `exceeds_own_rights` at `roleIds.<id>`, `last_admin`, `out_of_range` | `manageMembers`, `core` | `apps/client/src/views/settings/members.tsx` |
| QU02.4 | `overrides.setLimit { tenantId, key, value }`, key `roles.perUser` (`ROLES_PER_USER_KEY`, `ROLES_PER_USER_DEFAULT` = 200 in `@erp/permissions`) | staff `plans.write` | `apps/admin/src/views/tenants/plan.tsx` |
| QU02.7, 8 | `access.explain { userId, typeId, recordId?, fieldId? }` → `{ roles, total, record? }`, `holds` and `visible` true, false or `null` (`contract/access.ts`); `members.list` | `manageMembers`, `access.explain` | members page (a button per member); block `detail` (a button) |
| QU02.9 | `signin.networkGet` → `{ cidrs, version, active, address }`; `signin.networkSet { cidrs, version? }`: `too_many_ranges`, `invalid_cidr` at `cidrs.<i>`, `would_lock_out`, `CONFLICT`, `SIGNIN_REQUIRED` reason `fresh`; `signin.account` → `fresh` | `manageMembers`; key `core`, the handler asks for `signin.network` or a kept list | new page |
| QU02.10 | `audit.list { cursor?, limit?, from?, to?, actorUserId?, action?, objectKind?, staffOnly? }` → `{ items, nextCursor }`; `GET /api/audit/export?from=&to=&format=csv\|jsonl` with the same filters, at most 366 days, itself logged | `manageMembers`, `audit.log` | new page |

**The rule format** (`docs/contracts/permissions.md` 1.3 to 1.5, `packages/permissions/src/contract.ts`): a role body holds
`rules[typeId][action] = { allow, when?, via?: { field }[] }`, `rules[typeId].fields`, `.tags`, `.actions[key]`, and `tagRules`. `when` is
an expression of version 1 whose operands may name `user.id`, `now` and the five role variables. A list variable stands **only in the right side of
`in`** (not in `hasAny`, `hasAll` or a comparison); `user.primaryOrgUnit` is a value. For somebody without a unit `ne user.primaryOrgUnit` and a negated group over `user.orgUnits` are true, which is every record. With `when` and `via` together both must hold.
Reaches: not allowed is no entry or a stored `{ allow: false }` (for `export` always the stored one); own `ownerId eq user.id`; my units `<unit field> in [user.orgUnits]`; with those below `… in [user.orgUnitsBelow]`; colleagues
`ownerId in [user.colleagues]`; linked `via` without `when`.

**How screens are added today.** A page is a chunk (`pageChunk`, `apps/client/src/page-chunk.tsx`) with a route in `apps/client/src/router.tsx` and an entry in the
user menu in `views/shell.tsx`; a page decides itself (`NotFound`) and its `loadData` fetches only for whom it lets in. All texts are in
`packages/i18n/locales/en.json`, `ar-XB.json` is generated (`pnpm i18n:test-language`). Browser tests run one after another on seeded workspaces; a11y scans use `scanBoth` (`e2e/a11y/scan.ts`).

## Corrections

What the first version of this file did not know, found in the code:

1. **Nothing of the ten screens exists.** The role editor shows a rule with a role variable or a link as JSON and keeps it; the unit field shows ids.
2. **The role editor of today can widen a role by accident.** `queryToExpr` leaves out lines that are not complete and answers `undefined` when none is left; `setActionWhen(…, undefined)`
   then writes `{ allow: true }`, which is every record. Choosing "Records that match a condition" does the same at once. Repaired in TUI02S03 and S07a: an incomplete condition is not sent and holds publishing back, also after a refused page save (`dropEdits` forgets the hold today).
3. **Missing in the server:** (a) nothing answers "who can see this record": `access.explain` answers for one member, so a list would cost one heavy
   call per member from the browser; (b) `access.explain` does not say which role gives a right in the workspace (`manageMembers`, the five `config.*`, `customize`), so "what may this person do" is half
   answered, and it answers a condition without any comparison (an empty `or`) as if there were none, which a page would show as "Yes"; (c) the key `access.tags` does not exist. Built in TUI02S10 (a, b, and the mark `condition`) and TUI02S05 (c), before the screens that need them.
4. **"My groups" cannot be a reach.** The variable `user.groups` exists, but no field type holds a group, so no record could match. The editor does not
   offer it; a stored condition that names it is shown in words and kept. "Colleagues" already counts the members of one's groups.
5. **The app does not answer `SIGNIN_REQUIRED` (fresh)** anywhere yet; TUI01 part B builds the general answer. The network page says it itself until then.
6. **The list's Export button** stands there for a role that may not export, and its refusal says "You may not import into this list". Repaired in TUI02S08b with the export switch. **The PDF button** fails
   the same way: `printPage` logs `export_refused` and says nothing. The runtime then offers no `printPage` for a type that may not be exported, and says a refusal in a toast; the detail block stays as it is.
7. **Waits in the browser suite.** The three tests of `org-units.spec.ts` and `a11y/org-units.spec.ts` that change a plan take 60, 59 and 59 s (measured 23 December), nearly all of it waiting for the 30 s
   plan cache. A seeded workspace that has the keys frees about 140 s, most of what this track's own tests need.
8. **A refused rollback** answers `exceeds_own_rights` and `last_admin` like publishing, and the version history shows none of it as words. Repaired in TUI02S08b.
9. **A page that opens for nobody.** In TUI01's shell a page file without a registered entry or `export const entry` opens for nobody. TUI02S15a joins the three pages of this track to that shell when main has it, and otherwise leaves a test that fails at the closing merge and the moves written out.

## Decided by default

Copied as lines into `docs/DECISIONS.md`, "Final build, track TUI02".

- "Who can see this?" is for admins only: grant `manageMembers` and the key `access.explain` (default of the cut's question 10).
- `access.viewers` is a new procedure beside `access.explain`, same grant and key, built on the same engine; pages of at most 20 members.
- `access.tags` is enforced by `builder.draftApply` as `access.rules` is: without the key an operation may not change tags or tag rules, an unchanged one passes. What is published applies whatever the key.
- One access page, `/settings/access-explain`, opened from a member and from a record; no entry of its own in a menu.
- `ConditionEditor` is the one component. `ExprEditor` keeps its name, properties and tests as its thin form for block filters, where leaving an unfinished line out only shows more to people who may see it anyway.
- Editing a condition as JSON stays possible behind "Edit as text" where it is possible today; the default view is lines or words.
- A tag rule and a tag are removed only after the editor names the roles or fields that change.
- A bare address typed into the network list is not completed silently: the page offers "/32" (or "/128") as a suggestion; the server judges.
- The warning on the network page is shown when a list begins to apply or a range is taken out; the page does not work out itself whether the admin's address is in the list, the server's `would_lock_out` does.
- Audit actions and objects show a catalog text where there is one, else their code; dates in the reader's language, days in the reader's time zone, sent as UTC.
- A seeded workspace `nordic` (development and browser tests only) has the keys of this track by override. No plan gets a key.
- Printed pages, CSV files and charts grouped by a unit keep showing the unit's id: they read on the server without the unit lookup (`packages/print`, `procedures/csv.ts`). Told to the chain session.

## Out of scope

The shell, navigation and tokens (TUI01); the look of the blocks `form` and `detail` (TUI09); formulas, rule messages (TUI05); workflow editors (TUI04); company sign-on, directory groups, privacy,
retention, staff approval (TUI03); a user's own fields and pages (part 47); deny rules, a second step along links, sharing of single records; changing what the audit log masks; a filter "in this unit or below" in lists; deciding which plan holds a key.
No migration is planned; one that proves unavoidable is additive, numbered 59xx, and gets a `docs/DECISIONS.md` line.

## KPIs

| Id | What | Target | Measured by |
| --- | --- | --- | --- |
| K1 | Isolation | 0 leaks, `access.viewers` covered; a time over 240 s alone is reported with its reading and holds nothing up | `pnpm kpi:k1 --gate`, S10 and S18 |
| K2 | Permission matrix | 100 % | `pnpm kpi:k2 --gate`, S18 |
| K6 | First load and navigation | shell ≤ 350 kB and at most 3 kB over the reading of main at the track's merge base (319.73 kB at the start); navigation p95 ≤ 150 ms | `pnpm kpi:k6 --gate`, S18; `pnpm bundle:report` with `tui02-checks shell` in each step that changes what the app loads first |
| KU2a | Stored rules kept | 100 % of at least 40 stored conditions and 12 whole rules leave the editors unchanged (deep equal) after opening and saving something else | `packages/builder/test/condition/{cases.ts,kept.test.tsx}`, `test/roles-editor/{reach.test.ts,kept-rules.test.tsx}`, S02a, S03, S07a |
| KU2b | Nothing widens while typing | 0 of at least 25 unfinished edits reach the draft | `test/condition/incomplete.test.tsx`, `test/roles-editor/unfinished.test.tsx`, S03, S07a |
| KU2c | Nothing given away | 0 names, counts or hints for a member without the right, on each of the five client screens, by address and by call | `e2e/access-closed.spec.ts`, S16 |
| KU2d | Browser time | the seven spec files of this track and the two moved ones together at most 220 s, where the moved ones took 182 s before (measured on 23 December: 60 + 59 + 58.8 + 1.6 + 2.4); `test:e2e` inside its 2,400 s, `test:a11y` inside its 600 s | `tui02-checks budget` on Playwright's own JSON report in the gates of S01, S09, S16; `tui02-checks seconds` in S18 |
| KU2e | Accessibility | 0 serious or critical findings on every new screen in English and `ar-XB` | `e2e/a11y/access.spec.ts`, every gate that adds a screen, S16, S18 |
| KU2f | A branch rule in few acts | from an open role: at most 3 acts to limit reading of one type to "my units and those below" | asserted in `e2e/access-scopes.spec.ts`, S09 |
| KU2g | "Who can see this?" | one page of 20 members with 5 roles: p95 of 20 calls ≤ 2 s on the build machine, reported | `tools/perf/access-viewers.ts`, in the gate of S10 and again in S18; rows in `docs/KPI_LOG.md` |

**Room for the browser tests.** `test:e2e` took 2,103 s of 2,400 s, `test:a11y` 371.5 s of 600 s, and the sum of all suite limits is nearly used up, so this track adds no suite entry and raises no limit.
S01 makes the room first: the two moved files go from 182 s to at most 44 s. Then, in seconds: `access-rules` 35, `access-scopes` 28, `access-explain` 24, `access-closed` 12, `network` 12, `audit-log` 12, `a11y/access` 50, together 173;
with the 44 s of the moved files 217 of 220. The whole suite rises by at most 38 s, plus about 5 s on the staff plan tab: about 2,146 s of 2,400 s; `test:a11y` stays about where it is: about 50 s come and about 45 s go. The gates add up what Playwright itself measured. Over the budget flows are merged; no assertion is
dropped and no limit raised. The specs make their data through the API, sign in once per test, wait for no thirty-second cache, scan each screen once in both languages, and restore what they published.

## Requests to other tracks

- **TUI01 (shell, sign-in).** (1) TUI02S15a moves three things in one line each when part A is in main by then; else its report `autobuild/reports/TUI02-shell-moves.md` holds the moves for the builder of the closing merge, and `apps/client/test/access-pages-open.test.tsx` fails until they are made: the entries `network` (label `access:network.menu`, feature `signin.network`, right `manageMembers`) and `audit-log` (label
  `access:audit.menu`, feature `audit.log`, right `manageMembers`), both place `settings`, opening `/settings/network` and `/settings/audit-log`; and the page `/settings/access-explain`, which follows the entry `members` (`entry = 'members'`). The pages already lie in
  `apps/client/src/screens/` as your files want them. (2) The namespace `access` is new. (3) `e2e/org-units.spec.ts` and `e2e/a11y/org-units.spec.ts` move from `globex` with a plan change to the seeded workspace `nordic`: titles and assertions stay. (4) Part B: please give `SIGNIN_REQUIRED` (`fresh`)
  one answer for every page that keeps what was typed; then the network page drops its own. (5) Part B: a person outside the allowed networks gets `NETWORK_NOT_ALLOWED`; the sign-in page says today that the code is wrong. It should say that sign-in is not allowed from this network. (6) A link to `/settings/network` from your sign-in policy page.
- **TUI09 (detail).** One element in `packages/blocks/src/blocks/detail/Component.tsx`: `<RecordAccessButton typeId recordId />` at the end of the row of buttons, from its own file `packages/blocks/src/record-access.tsx`. If your new detail lands first we put it there; else please keep it.
- **TUI04 and TUI05 (editors).** `ConditionEditor`, `ConditionWords` and their types come from the package entries `@erp/builder/condition` (editor) and `@erp/builder/condition/words` (words alone, for pages outside the builder) from TUI02S03 on; interface in `autobuild/steps/TUI02-CONDITION.md`. Please pass your own variables and lookups and do not copy the component.
- **TUI06 and TUI08 (staff plan tab).** This track adds one limit row (`roles.perUser`) to `apps/admin/src/views/tenants/plan.tsx`. If TUI08 rebuilds the page first, include it with the name "Roles per user" and tell us.
- **TUI10 (documents).** Printed pages and CSV files show a unit's id instead of its name.
- **Whoever sets plans.** Before customers see these screens a plan needs `org.units`, `access.rules`, `access.tags`, `access.explain`, `signin.network`, `audit.log`. All start off.

## Closing

Verify, the browser suites, a11y, K1, K2, K6 and the track's own KPIs, pictures of each screen for the owner's page in `autobuild/reports/TUI02-screens/`. One independent review on Fable of each of the two parts before it
is ready: these are the screens on which a company gives away access. They are the reviews of TUI02S13c and TUI02S17 (built on Opus at high, reviewed on Fable at high over the whole part). With the week's Fable usage at 70 % or more such a review runs on Opus and a line in `autobuild/FABLE_OWED.md` keeps it owed;
the gates of TUI02S13d and TUI02S18 check that one of the two holds. An engine fault found on the way is repaired in TUI02S10, S13c or S17 by cause, never worked around on a screen, and read first by that review.
