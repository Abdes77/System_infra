# Review of TUI02S07b: Role editor: which records a role reaches, in words

Verify: GitHub

Reviewed: `git diff 8956eb8ce2 5c56ba661c`.

## The question of the links (three changed tests in `roles-editor.test.tsx`)

The brief asks for it; no protection was lost.

- "Records linked through a field" is now a choice of its own in one list, so another choice replaces it, as it replaces every other. The old behaviour (a condition or "own records" kept the links) belonged to a list that could not show links.
- A rule that holds a condition and links together, or a link with an `action`, is `kept` by the unchanged `reach.ts`: shown in words, and written again only after "Replace this rule". Editing the name, a grant, a field or another action leaves it deep equal (`kept-rules.test.tsx`, unchanged and protected, passes).
- Links alone go only when the admin picks another choice, and for a condition only once it is finished; until then the stored rule stays and publishing waits. The changed first test asserts this.
- The two other changed tests keep their point (own records stay on screen as a condition; no lines without their hold).

## Found and repaired

1. **Medium: the way back to a stored condition was lost.** With a stored condition, choosing "Records linked through a field" (or units with several unit fields) stores nothing yet. Choosing "Records that match a condition" again then opened an empty editor and held publishing, with the stored condition out of sight. It now shows the stored lines and holds nothing. `ReachPicker.tsx`, `choose`; test added.
2. **Medium: several links in a kept rule read as if all were needed.** One link is enough (permissions.md 3.2), so the rule reaches more than "And:" with a bare list said. Two or more links now stand under "Any of these:" (an existing text). Test added.
3. **Low: `allow: false` with links, without `access.rules`,** read "linked through Company" and "holds more than this page can show", although it allows nothing (permissions.md 1.3). It now reads "Not allowed". Test added.
4. **Low: "Keep the rule" lost the keyboard focus** when its button went. The focus now goes to "Replace this rule". Assertion added.
5. **Low, speed:** each changed rule gave every open condition editor of the role new name objects, which undid their `memo`. The wanted ids are now kept while they are equal (`RolesEditor.tsx`). No test: behaviour is the same.

## Looked at, left as it is

- The portal cases, the hold on publishing, a refused rule, and the choices without the key agree with the brief and with `config-edit-rules.ts`. Offering links and the portal record to a portal role with `portal` on and `access.rules` off is right: the server takes them there.
- "Has no unit field" stands once per record type instead of under each action: acceptable, and in `docs/DECISIONS.md`.
- The names of people are asked for once per opened role, not once per open builder as the brief says; units are asked for once. No wrong result.
- The extra note about a negated portal record (`roles.reach.portalNot`) goes by the stored rule, so it appears once the condition is finished; the condition editor's own note shows while typing.

No protected path and no frozen contract file was changed, by the build or by this review. No file was copied from elsewhere.

## Run after the repairs

- `pnpm test packages/builder`: 66 files, 2526 tests passed. `pnpm test packages/builder/test/roles-editor packages/i18n`: 341 passed.
- `pnpm test:e2e e2e/access-rules.spec.ts e2e/a11y/access.spec.ts e2e/builder-roles.spec.ts`: 7 passed.
- `node tools/verify.mjs --only typecheck`, `pnpm lint`, `pnpm check`: exit 0.
- Not run: `pnpm bundle:report` (the repairs are in the builder's own chunk and add no class); the full verify (GitHub).

## Full runs (written by the session)

Red before green: local 1: two tests of main's own files, which this track never changed. (a) `packages/ads-wire-google/test/media.test.ts`, "builds the largest image in under a second": stack overflow in the regular expression of the test helper `jsonBody`; the product code is not in the trace; repaired by cause in chain A's pull request 302. (b) `packages/server/test/intake/sources/monday-connector.test.ts`, "a hostile answer does not hold the thread": 5,250 ms against the limit of 5 s; 2,885 and 3,128 ms in the two whole runs before, 1.9 s alone. Both files passed alone three times of three. The other 147,432 tests passed.

The second local run of the same code (351a4a24c5) was stopped after 5,596 s because it was red as well: the images test (a) again, `tools/test/verify-no-browser.test.ts` over its 5 s limit, and four cases of `packages/server-admin/test/revenue/deletion.test.ts`. All of main's own files, unchanged here, and all green when run alone right after. Main's bundle 12 (pull request 304) repairs these three by cause. So this step is proven together with the merge of main that follows, on code that holds those repairs.

## Second and third look (30 December 2026)

Verdict: the step holds. No code was changed in either look.

Neither earlier gate failure had to do with the code: at the first, the plan and later briefs had been corrected during merges; at the second, a browser run of another worktree deleted the shared browser database.

**Second look.** All five repairs above are still in place. Two low points in later code, both given to step TUI02S09.

**Third look**, with fresh eyes, at the code as it stands (81db1c8f51): `ReachPicker.tsx`, `reach.ts`, `RolesEditor.tsx`, the condition editor's hand-over of a value, the texts, and `reach-picker.test.tsx`. The diff named for the review also holds merges of main; those files were not reviewed here.

- *Can a reach be stored wider than the words say?* No way was found. An unfinished condition, unit field or link is never sent: the stored rule stays, the screen says "Not stored yet" and publishing is held. An empty or refused condition counts as unfinished, never as "every record". A link list without a tick is not sent. A link with an `action`, a condition beside links, or an unknown member is kept whole and in words, and changes only after "Replace this rule". Several links read "Any of these", which is what the rule does. For `export`, "Not allowed" is written, since no entry would reach what reading reaches.
- *Without `access.rules`* the governed choices are absent and a rule that uses them has no control. The picker decides this with `accessRuleUnits` of `@erp/config`, the function made for that key, not a copy of its rules.
- *Portal roles*: no unit or colleague choice; the portal record is offered only there and never with "is not"; a stored negated one says whom it reaches.
- *Tests*: they compare the stored rule by deep equality, check that nothing was sent, and check the publish button, through the real builder and a draft in memory. The three changed old tests are justified above.

No new problem was found.

### Review items (low, for TUI02S09, not repaired here)

- `useRoleNames` looks up the names of people only for the four basic actions, not for named actions.
- The "who this reaches" note of a portal role (`role-portal-not`) also shows at a rule with `allow: false`, which reaches nothing.

### Run

- Third look: `pnpm test packages/builder/test/roles-editor`: 14 files, 480 tests passed.
- Full verify: GitHub run 52748507493 is green on 81db1c8f51 (checked: head commit, conclusion `success`, the jobs static, tests 1 to 8, browser 1 to 3, e2e, second-factor and verify). The working tree differs from that commit only under `autobuild/`.
- Not run in this look: the browser suites, typecheck, lint and check locally; the GitHub run stands for them.
- No frozen contract file and no protected path was changed by the step's own commits (5c56ba661c, 351a4a24c5) or by this look; no file was copied from elsewhere.

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `apps/client/src/views/settings/members.tsx`
- `apps/client/test/members-refusals.test.tsx`
- `autobuild/SPEC.md`
- `autobuild/steps/TUI02-DESIGN.md`
- `autobuild/steps/TUI02S07b.md`
- `autobuild/steps/TUI02S08a.md`
- `autobuild/steps/TUI02S08b.md`
- `autobuild/steps/TUI02S09.md`
- `autobuild/steps/TUI02S10.md`
- `autobuild/steps/TUI02S11.md`
- `autobuild/steps/TUI02S12a.md`
- `autobuild/steps/TUI02S12b.md`
- `autobuild/steps/TUI02S13.md`
- `autobuild/steps/TUI02S14.md`
- `autobuild/steps/TUI02S15.md`
- `autobuild/steps/TUI02S15a.md`
- `autobuild/steps/TUI02S16.md`
- `autobuild/steps/TUI02S17.md`
- `autobuild/steps/TUI02S18.md`
- `autobuild/steps/TUI02S19.md`
- `autobuild/steps/tui02-checks.mjs`
- `autobuild/steps/tui02-checks.test.mjs`
- `packages/blocks/package.json`
- `packages/blocks/src/blocks/list/Component.tsx`
- `packages/blocks/src/blocks/list/CsvTools.tsx`
- `packages/blocks/src/blocks/list/FilterEditor.tsx`
- `packages/blocks/src/fields/FieldValue.tsx`
- `packages/blocks/src/fields/units.ts`
- `packages/blocks/test/list/csv.test.tsx`
- `packages/runtime/src/data/org-units.ts`
- `packages/runtime/src/render/OpenPageProvider.tsx`
- `packages/runtime/test/data/org-units.test.tsx`
- `packages/runtime/test/print-refused.test.tsx`
- `packages/server/src/testing.ts`
- `tools/contract-frozen.json`
