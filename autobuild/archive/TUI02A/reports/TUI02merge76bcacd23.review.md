Verify: GitHub

Review of the join of main `76bcacd23a` into TUI02 (local commit `8055658d8f`, parents `4d41befdfd` and `76bcacd23a`), second piece of the independent review TUI02S13c. Read: `git show --remerge-diff 8055658d8f -- . ':!autobuild' ':!packages/i18n/locales/ar-XB.json'` (28 files), the nine lines "TUI02, merge of main 76bcacd23a" in `docs/DECISIONS.md`, then the touched files whole, in the order asked.

**The join is sound: no choice, order of choices or refusal gives a customer or a member more than the page says, once the one sentence below is added.** No frozen contract file is touched by the join, nothing is copied, and the joiner added no dependency (`pnpm-lock.yaml` differs from the track only by main's own lines).

## Found and changed

1. **Low to medium: where a rule for customers has links and no condition, the page did not say that the links alone decide.** A rule with links and a condition gives a record only where both hold. When the last line of the condition is taken away the links stay and are the whole rule; the list still read "Records that match a condition", no line stood there, and publishing was rightly not held (the joiner's line 2: emptied on purpose). The one sentence there, "This rule also has links to other records. They stay as they are.", does not say that they are the whole rule. The same holds from the start for a stored rule whose links ask for more than reading and that has no condition. Now a second sentence stands there, with the fields: "There is no condition now, so the links alone decide: …". Nothing of what is stored or held changes.
   Changed: `packages/builder/src/roles-editor/portal.tsx` (one note), `packages/i18n/locales/en.json` (`builder.roles.portal.conditionOpen`), `ar-XB.json` made again with `pnpm i18n:test-language`.
   Test: `packages/builder/test/roles-editor/portal.test.tsx`, "says that the links alone decide where a rule with links has no condition"; it failed before the repair.

## Read, nothing found

1. **`portal-model.ts`** (`reachOf`, `withAction`, `setReach`, `setReachWhen`). Every choice replaces the whole rule of its action with exactly what its name says; "linked" without a field and "condition" store "not allowed"; a rule that allows nothing stays as stored; `setReachWhen` keeps only the links and unknown members of a rule that already allows. Every other action, the fields, the tags and the named actions go back untouched (`withRule`). The step named above is a visible act.
2. **`portal.tsx`** (`PortalReach`, `onCondition`, `useHold`, the reset). An unfinished condition is not saved and holds publishing; a choice begun and not finished holds it too; when the stored rule is not the one this control sent (a refusal, a newer draft) or the fields change, what is stored shows again and the editor starts anew. Whatever is half made, the list falls back to what is stored. A rule with links or role variables is only shown when neither `portal` nor `access.rules` is on, as the server refuses its change.
3. **`effective.ts`, `rolesSeeing`.** It asks `fieldStates`, which asks `expandTagRules`, `portalPolicy` and `effectivePolicy`, the functions the server uses. Tried with sixteen half-made field bodies (a formula half typed, empty, with an unknown name, through a link; no target, no options, an unknown type, tags that are no list, a bad number pattern): it never throws, and where it cannot know it names a role as seeing rather than as not seeing, or follows the engine's own fail-closed answer.
4. **`store.ts` `afterRefusal`, `refusals.ts`.** Both sides kept: the refusal is said once, at the role, in main's words for `portal_role_grant` and `audience_changed`; the draft is loaded again after every refusal.
5. **`members.tsx` `openRoles`.** A portal role of an old row is left out when the dialog opens, also while a save is under way (the choice being saved was already filtered); the server refuses such a role in any case.
6. **My own list.** Portal users are rows of the tenant table `portal_users`, not members: `access.viewers` and `members.list` cannot name them, and `access.explain` reads a member's roles with the audience `members`, as every request does, so a portal role in an old row counts for nothing there either. `config-edit-rules.ts`, `publishing.ts`, `packages/config`, `packages/permissions` and the contract are untouched by this join (`git diff 4d41befdfd 8055658d8f` is empty for them): `portal` still stands in for `access.rules` only, a portal role with tag rules still needs `access.tags`, and the rollback still asks `rollbackFeatureIssues`. In the builder `rulesKeyOn` and `mayLink` say the same as the server, and the tag rules of a portal role ask for `access.tags` alone.

## The changed tests

- `portal-model.test.ts`, "is never made wider by any choice": expected that a written-out `create: { allow: false }` goes, now that it stays. For the four actions both mean "not allowed"; the test asks for more than before (everything nobody chose is deep-equal), and two tests were added. Not weakened.
- `portal.test.tsx`: the slot of the editor is renamed; the refusal is now asked for at the role, once, with no line at the head of the builder (line 7 of the decisions). It still proves the words and that the role shows as the draft has it. Six tests added.
- `reach-picker.test.tsx`: what was asked of a portal role's `update` is asked of its named action `export`, where the picker still serves such a role, and several checks now run for both; the four actions of a portal role are proven in `portal.test.tsx`. Nothing lost.
- `members-roles.test.tsx`: the one alert is now the only alert on the page and stands in the dialog; opening again and the invitation are added. Stronger.
- `packages/server/test/shell/entries.test.ts`: each list is the union of both sides.

## Left open

- The audit log page has words for `portal.settings.set` only: `portal.user.*` and `portal.link.*` are shown by their codes, as some 230 other codes of other modules are ("a code without a text is shown as it is"). Low, owner TUI02S16 or the portal's chain; not an access matter.
- L1 of TUI02S13c (a change of language can finish a held amount) now also holds for the condition of a portal role, which uses the same editor. Low, owner TUI02S16.

## Run

- `vitest run` on `packages/builder/test/roles-editor` (whole folder), `packages/builder/test/portal-notes.test.tsx`, `apps/client/test/members-roles.test.tsx`: 18 files, 567 tests passed. `packages/i18n`: 12 passed.
- `pnpm typecheck`: exit 0. `pnpm check`: exit 0. `biome check` of `packages/builder`, `apps/client/src/views/settings`, `packages/i18n`: clean.
- Not run: the whole `pnpm verify`, any browser spec, `pnpm test:a11y`, the server suites (no server file differs from the track); the gate and GitHub run them.
