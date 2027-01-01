Verify: GitHub
Merge: 523eda7cf8 (chain F's bundle 23) into c4d9233538 (track TUI02, first part); merge base a2562ec47d; read as the staged tree, before its commit.

No changes needed before the merge. The joined tree gives nobody more access than either side meant, and no guard, test or text of either side is lost. Three small points for later stand below.

## What was read

- The join by hand: git's own merge of the two heads was made again (`git merge-tree`) and compared with the staged tree. 22 files differ from it; each was read whole.
- The 35 files both sides changed, line by line against the base and both parents, by a small script: a line one side added and the join lacks is listed. Only the intended ones came up (the import of `canOpenBuilder`, two sentences, the two halves of one test setting, the hashes and merge lines of the contracts). The same by key for both `en.json` and for `tools/contract-frozen.json`.
- The rights: the bundle's changes in `packages/permissions/src`, `packages/config/src` (`delegation-check.ts`, `role-compare.ts`), `packages/records/src`, `packages/server/src/{delegation,role-openings}.ts`, `scim/mapping.ts`, `auth/instance.ts` and `procedures/{members,org,signin-sso,publishing,formula-publish,served}.ts`; this track's `access-explain.ts`, `access-viewers.ts`, `config-edit-rules.ts`, `access-rules.ts`, `procedures/{access,audit,builder}.ts`, and `effective.ts` and `refusals.ts` of the role editor.
- Of the assistant of the bundle: the rows of the actions, `run.ts`, `propose.ts`, `turns/action-tools.ts`.

## Findings

None that blocks. Small, none of them about access:

1. `packages/i18n/locales/en.json`, `shell` `members.errors.exceedsRole` and `exceeds`: a role is now also refused because of where the member stands in the organisation (permissions.md §2.15). Both sentences give only the two other reasons (more rights than one's own; what the role opens by its name on a list). Suggested for the next step: add that a role over units, groups or colleagues can be given only to people within one's own.
2. `apps/client/src/views/access/audit-words.ts`: the new entries of the assistant (`assistant.turn_*`, `assistant.turns_end`, `assistant.turns_expire`, `ai.action_propose`; kind `assistant_turn`) have no words and show as codes, as the page does by design for every code nobody named. What they hold is the person, the state and counters of the run; no text and no record.
3. `access.explain` answers what the rules of the roles give on a type or a record. What a role opens because a data source, a workflow or an approval lists it (§2.16) is not in its answer, and was not before. Nothing it says is wrong; the page "Check access", when it comes, should say so.

## Checked and found sound

- **The engine that decides what a person sees is the same as before.** The bundle changes none of `policy.ts`, `tags.ts`, `contract.ts`, the store of the records, `context.ts` or the portal's policy. It changes who may hand out, take away, move and publish. So `access.explain`, `access.viewers` and the words of the role editor, which ask that engine and read no rule a second way, still say what it does. No grant, tag, rule form or named action is new.
- **`loosenedTypes` and the rule forms of this track.** It reads the rules before the tag rules are expanded, and that is right: a tag rule hides or locks fields and never says which records a rule gives, and conditions and links are judged over hidden fields too (permissions.md §1.5). A role whose fields open by a tag is found by `roleDefChanged`, which compares expanded roles. Reach by unit, group or colleague is a condition and is compared as text; links and "may update the linked record" are followed; named actions are among the rules asked; a rule that has links itself gives a link nothing, as in the engine.
- **Publishing and rolling back.** `publishCheck` holds every check of both sides in order: workflows; formulas and roles, with the roles nobody has yet; once more with new types; roles somebody still has; fields, with links that delete along; reused ids; the last administrator; and for a rollback the keys `access.rules` and `access.tags`. All are reported together and nothing is written.
- **Writing the draft.** There is no new way to write the configuration. `builder.draftApply` still asks the grant, then the feature keys with the history, then the audience of a role; the bundle does not touch it.
- **Members and organisation.** Roles, invitations and their acceptance, giving roles back, units, groups, a unit's parent, the directory's map and token: each asks the new rule in its own transaction.
- **The assistant.** `access.viewers` has its row: a read, behind `manageMembers` and the feature, through the same gate as a request, and always "overflow", so an answer that rests on it is not shown again later. Its name is in the list of `rules.test.ts`, which stands in the join.
- **People without a name.** `access.viewers` sorts and pages with an empty name; the audit page, the condition editor and its words say so in words and show no id.
- **`refusals.ts`.** `role_still_held` has the bundle's sentence with the role's name; `field_cascades` goes the way of all fields and has the bundle's sentence with the field's name. Both are tested. Two reasons at one role are both said.
- **The double key `exceeds`.** One is left, the bundle's; no catalog has a key twice. `exceedsRole` is longer, because the rule refuses for more reasons. `members-refusals.test.tsx` and `e2e/access-rules.spec.ts` still ask for the whole sentence, exactly: a changed wording, no weakened test.
- **`canOpenBuilder`** in `page-data.ts` is the same function (one of the five `config.*` grants); all importers moved, no import of the old file is left, and its test is unchanged but for the path.
- **`publish-delegation.cases.ts`** turns both keys on, in the test's own workspace only; all cases of both sides are there.
- **Contracts.** configuration.md §7.14 is the bundle's word for word; §7.15 is the bundle's with "or `access.tags`" and "<that key>", which is what `rollbackFeatureIssues` does. permissions.md and tenancy.md are the bundle's. All 54 hashes of `tools/contract-frozen.json` fit their files. In the log, `105a29ca…` of `docs/contracts/configuration.md` is a change record now, with clause, reason and its review `autobuild/reports/TUI02merge07ecfa14f.review.md`, which exists and names the file; `a2a141cd…` is a merge parent once; the new merge line names the hashes of both parents.
- **Tests.** No test file of either side is gone; one is renamed. In the 22 files nothing asked for was taken out; two tests were added.
- **Keys and pages.** No migration and no plan switches a feature key on; `access.tags` starts off; the seed switches keys on for the local workspaces only, as each side had it. No page, menu entry or link leads to "Check access" or "Who can see this?".

## Left open

- Not run: any test, database, browser or build. The unit tests ran elsewhere at the same time; the whole run is on GitHub.
- Not read: the bundle's assistant turns beyond the files named, pictures in documents, billing, restore, deletion and the staff app (looked through or by name only; they do not meet this track's files); `ar-XB.json` beyond its keys; the components of the role editor, which the bundle does not touch.
