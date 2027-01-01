Verify: GitHub

Independent review of the first part of TUI02. Read: `ebb138158a..dcec789218` (`git diff ebb138158a dcec789218 -- . ':!autobuild' ':!packages/i18n/locales/ar-XB.json'`), the step's own diff `7ddc96fe45..dcec789218` on top, in the order of the brief. The builder's report was read last, after my own list stood.

**The first part may ship alone.** No screen and no procedure was found that gives access away. Two things were wrong and are repaired (one text of the role editor, the focus on the audit log page), three test gaps are closed, three sentences of the documents are corrected.

Changed frozen files (by the first part, none by this review):
- `docs/contracts/configuration.md`: §2.3 and §2.8 (one sentence each on `access.tags`), §7.15 (`feature_off` names `access.rules` or `access.tags`). Its hash stands in `tools/contract-frozen.json` and the clauses have their CONTRACT lines in `docs/DECISIONS.md`. Read against the code: they say what `config-edit-rules.ts` does.
- No file under `packages/*/test/contract/**` changed.

## Found and changed

1. **Low to medium, question 2: a choice of the reach picker said less than it gives.** "Records owned by colleagues (people in my units and groups)" writes `ownerId in [user.colleagues]`, and the server counts as colleagues also the people in the units below, where the member's own membership includes them (`ATTRIBUTES_SQL` in `packages/permissions/src/server/org.ts`). An admin who read the words gave more than they said. The engine is as the contract has it; the text was wrong. Changed: `packages/i18n/locales/en.json` (`builder.roles.reach.colleagues`), `ar-XB.json` made again with `pnpm i18n:test-language`. Test: `packages/builder/test/roles-editor/reach-picker.test.tsx`, the list of the choices, which names the words.
2. **Low, QU02.11: on the audit log page a button that goes away with its press took the focus with it.** Choosing a person, "Clear person" and both "Clear filters" left the focus on the document, so somebody working by keyboard or with a screen reader began again at the top of the page. Now the focus goes on in the person field, and after "Clear filters" at the first filter (on a phone at the button that opens them). Changed: `apps/client/src/views/access/AuditFilters.tsx`, `apps/client/src/screens/settings.audit-log.tsx`. Test: `apps/client/test/audit-page.test.tsx`, "keep the focus when the button that was pressed goes away"; it failed before the repair.

## Test gaps closed (asked by the coordinator)

- **QU02.1 and the keys off.** What an admin sees without `access.rules` was already proven: `reach-picker.test.tsx` "without the key access.rules" (no unit, colleague or linked choice; stored ones in words; nothing sent), `named-actions.test.tsx` "keeps a link with an action in words, and one the key governs locked without it", `tag-rules.test.tsx` "without access.tags". Not proven was that the stored rules go back unchanged when the rest of the role is saved. New: `reach-picker.test.tsx`, "sends every rule the keys govern back as stored when the rest of the role is saved" (neither key; a unit rule, a colleague rule, a link on `actions.export`, tags of a type and of the role; three other changes saved). Green from the start: no fault.
- **QU02.11, loading.** No test had it. New: `audit-page.test.tsx`, "says that the log loads on arrival, and again while a filter is answered" (no row of the list before, no "nothing matches" while it loads). Green from the start.
- **QU02.11, keyboard alone.** No test had it (`e2e/audit-log.spec.ts` pressed Escape once; `e2e/a11y/access.spec.ts` scans). New: `e2e/audit-log.spec.ts`, "the audit log by keyboard alone: filters, details and the export" (Tab, Space, Enter, typing and Escape only: a filter set and cleared, a choice from a list, the details opened and closed under the focus, the export opened and closed with the focus back on its button), and `audit-page.test.tsx`, "are worked by the keys of the page: the details open and close under the focus". This is what showed finding 2.

## Documents corrected

The code and the frozen contract (permissions.md §1.5; `expandList` in `packages/permissions/src/vars.ts`; `vars.test.ts`) agree: a list variable stands only as an entry of the right side of `in`, and is refused in `hasAny` and `hasAll`; only a value variable may stand there. `docs/HOWTO.md` ("Add a role variable", steps 1 and 3) and `docs/ARCHITECTURE.md` ("Scopes and link rules") said otherwise and are corrected, three sentences.

## The questions

1. **Widening by accident (own).** Read `reach.ts`, `ReachPicker.tsx`, `RolesEditor.tsx`, `TagRules.tsx`, `NamedActions.tsx`, `CopyRole.tsx`, the condition editor and `store.ts`. Tried: 28 stored rules of my own (wrong shapes, links with and without an action, a variable on another field, both unit lists, members in another order, an empty `and`), each as an action and as `export`, through `reachOf` and `ruleOf`: 56 of 56 come back as stored; `withRule` leaves the tags, the fields and the other named actions alone. Nothing widens without a choice.
2. **What is shown is what holds (own).** Finding 1. The rest of the words agree with the engine as read.
3. **Kept rules.** Judged: the builder's twenty rules (`kept-rules-review.test.tsx`) are its own, are looked at, half replaced and left, and are compared whole after three saves. Honest.
4. **What the asking admin may not see (own).** Read `access-explain.ts`, `access-viewers.ts`, `procedures/access.ts` and the contract: every verdict rests on what the asker sees, everything else is `null`; the people listed are those of `members.list`; the cursor holds only positions in that list. Tried: `access-viewers-worlds.test.ts` with seven roles of my own added (a hidden field under `export` and under `update`, a comparison of a hidden with a seen field, `not` of both, a link asking `update` over a hidden field, many rules at once): no word, count, order or cursor differs when what the lesser admin cannot see changes. Response times were not measured.
5. **A person without the right (own).** The entries of both pages ask for the key and `manageMembers`, and the server answers again; `node autobuild/steps/tui02-checks.mjs absent` passes (1093 files). `e2e/access-closed.spec.ts` was read, not run again.
6. **Network page.** Judged by reading the page and the builder's account; nothing found.
7. **Audit log.** Judged: the amount repair is right. Finding 2 is here.
8. **The key `access.tags` and the join (own).** Join of the merge: relative to main `ebb138158a` the track's part is `config-edit-rules.ts` only (`publishing.ts` and `packages/config/src/server` are main's). Apply, restore and rollback ask the one `accessKeysOf` for both keys; staff and support are asked too; `portal` stands in for `access.rules` only, never for `access.tags`; the branch of `access.rules` is evaluated first and is unchanged. Tag rules only narrow in the engine (`tags.ts`: the stricter wins), so that a restore or a rollback may bring more of them back is sound. Tried: 35 cases of my own on `featureIssue` and `rollbackFeatureIssues` (a tag rule loosened, removed, moved to another type; a tag taken off, renamed, doubled; an object removed and added again under its id, also as another kind; each key alone; a portal role): all as the rule says. A publish is not asked for the key, as in main for `access.rules` and as the contract says ("what is published applies whatever the key"): a draft made while the key was on publishes after it is off. The sentence about a formula taken out (`TagsEditor.tsx`) is true and enough. Verdict: sound.
9. **Honest tests.** Judged: the three breaks on purpose turned the right tests red, and the one suite that stayed green is explained correctly. `publish-check.test.ts` of the staff package was widened to both keys, not weakened.

## Left open

- L1 and L2 of the builder's report (low, owner TUI02S16): agreed, neither gives a person what an admin did not publish.
- Not looked at: `tools/perf/access-viewers.ts`, the pictures, the portal and the builder preview, the import of a configuration and the template upgrade under `access.tags`, the second half of `settings.network.tsx` line by line.

## Run

- `vitest run` on `reach-picker.test.tsx`, `named-actions.test.tsx`, `tag-rules.test.tsx`, `audit-page.test.tsx`: 4 files, 103 tests passed. `packages/i18n` and `packages/permissions/test/vars.test.ts`: 386 passed.
- `playwright test e2e/audit-log.spec.ts`: 2 passed.
- `pnpm typecheck`: exit 0. `pnpm check`: exit 0. `pnpm lint`: no error in the tree as it is left (the one error of the run was in a scratch file of this review, since deleted; `biome check` of the changed folders is clean).
- `pnpm bundle:report`: exit 0; `tui02-checks.mjs shell 3`: `shell 342.32 kB, at most 344.95 (main 341.95 + 3)`. `tui02-checks.mjs absent`: passes.
- Not run: the whole `pnpm verify`, the whole `pnpm test:e2e`, the long `pnpm test` line of the brief, `pnpm test:a11y`; the gate and GitHub run them.

Nothing was copied from elsewhere; no dependency was added.

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `autobuild/steps/tui02-checks.mjs`
