VERDICT: CHANGES NEEDED, in documents only (finding 1; finding 2 is low). The code, the joined contract text, the gates and the allowances are sound.

Independent review, read only, 30 December 2026, of the commits 42be7fe430..0d6b668120 on `claude/final-build-tui02-e-a`: the merge b82783f367 (main 44b7b2e62c into TUI02) and the corrections 05971ebea0 and 0d6b668120. The reviewer did not see the work. Commits were compared, not the working files. No test, build or server was run; where a test is named below, it was found in the tree, not run.

## Changed frozen file: `docs/contracts/configuration.md`

No other frozen file was joined by hand (`docs/contracts/permissions.md` is main's). All 54 hashes of `tools/contract-frozen.json` are those of the files at 0d6b668120, computed again. `tools/checks/frozen.mjs` and `tools/contract-baseline.json` are main's.

### Text 1: `9dd6e89ee70d25ebb9cfbda626e05bfcd2939f5cff9c793a2abd68662d96d191`

The join bf88ec5723cc690bf8187590580d665a6945793e (main 5067f0a71 into TUI02, 29 December 2026). Its parents hold the file at:

- `e2d5217bc3da9dbe78684404e223022e608c9346ccfc1ceacc23e2ac884b5d03` (track, 167e9f1dd0)
- `dcee9f62ca066aec821cb803a50791297245c813748f75a534642d99ede6cca0` (main, 5067f0a710)

It is main's text except in three clauses. It is not a join of two unchanged sides:

| Clause | Where the text comes from |
| --- | --- |
| §2.3 | main's clause, with the track's last sentence on `tags` added, word for word |
| §2.8 | main's clause, with the track's last sentence on `tagRules` and `tags` added, word for word |
| §7.15 | main's clause with two changes made at the join: "With `access.rules` or `access.tags` off", and `message: <that key>` in place of `'access.rules'`. Neither side had this wording. The track's sentence that staff without a user are not asked is gone; main's, that they are (TUI02-F3), stands |
| §7.3 | main's, byte for byte. The track's own wording of `lastHeld` is not in it |
| all others | main's |

### Text 2: `4e2e5bc6d72a044b1394978c1dabd46949eecc314262a785be6b847b839ac8cf`

The merge b82783f367535ef528a721f71ab957b7c6e2d633. Its parents hold the file at `9dd6e89ee70d25ebb9cfbda626e05bfcd2939f5cff9c793a2abd68662d96d191` (track, 42be7fe430) and `051b78b8061fe4634aebcbe64b8ba1fcdf2ebc736bab07c1412da2d251ccbb39` (main, 44b7b2e62c). It is exactly the three-way join without a conflict, computed again with `git merge-file` from the merge base 37dc321c4c. Against text 1 it adds §5.14 and nothing else; against main it differs in §2.3, §2.8 and §7.15 and nothing else.

### Each clause against the code (at 0d6b668120)

- **§2.3, last sentence: true.** `builder.draftApply` gives every operation to `featureIssueWithHistory` with the workspace's features, under the lock of the write. `accessTagUnits` reads a field's `tags`; without the key an `add` or `update` that gives other tags than the last body known under the id is refused, `VALIDATION` `feature_off` at `ops.<index>`, the key as `message`. "What is published applies without it": `packages/config/src/resolve.ts`, `packages/config/src/server`, `packages/permissions/src` and `packages/records/src` do not name the key; `builder-access-tags.test.ts` has a case for it. The shape in the same clause (1 to 20, distinct, `TAG_PATTERN`) is that of `fieldBodySchema`.
- **§2.8, last sentence: true.** The same path; `accessTagUnits` reads a role's `tagRules` and the `tags` of each type rule. `portal` does not stand in for this key (`accessKeysOf`). The shape (`tagRuleMap`: at most 20 entries, `hidden` or `readonly`) is that of `roleBodySchema`.
- **What §2.3 and §2.8 do not say (info, no repair needed):** an operation `remove` of the whole object passes without the key, and so does a `restore` that only brings tags back; an empty list or map counts as none, and the order of tags means nothing. This is decided in `docs/DECISIONS.md` (TUI02S05) and written in `config-edit-rules.ts`.
- **§7.3, `lastHeld`: true.** `PublishCheckInput.lastHeld` is given by `runPublishCheck`, which both storages call for `publish` and `rollback` (`tenant-store.ts`, `object-store.ts`), with the write's transaction. `lastHeldIn` gives, per id, the object of the newest version that has it, by its own entry or live in a pinned layer; a version whose own entry is a removal does not count.
- **§7.15, the sentence on the two keys: true, part by part.**
  - Either key off: `rollbackFeatureIssues` returns nothing only with both on.
  - One issue per object, `objects.<id>`, `feature_off`, the key as `message`. With both off and both concerned the message is `access.rules`.
  - "Each object the target version has": it goes over the objects live in the target; one the target lacks is removed and passes.
  - "Compared with the last body known": the published one, else `lastHeld`, asked only for ids that come back.
  - "Parts that only come back pass": `takesAway` refuses only what the last body had and the target has not as it is. One stricter case for `access.rules`, main's: a portal role in the place of a member role with such parts is refused whatever it has.
  - Staff without a user are asked too: the call stands outside the branch that spares them the rights checks, and `tenantConfig` runs the same handler with the workspace's features. `builder-rollback-features.test.ts` has a case for it.
  - Only `rollback` gives the check the features; `publish` does not. `upgrades.rollback` gives `workflowUpgradeIssues` instead, as the clause says.
- **§5.14 (main's): true, and it touches none of the clauses above.**
  - `config.resolved` answers `{ version, config }` and adds `personal` beside them; `resolveConfig` is not given it, and it is made anew for each request.
  - The members are those of `personalSchema`: `can`, `layouts`, `keep`, `fields`, `pages`; `layouts`, `fields` and `pages` are empty for a user who has none.
  - `keep` holds only listed ids that stand in the `config` of the answer (`keptIds`).
  - Absent, with nothing read, when none of the four features is on (`allowedParts`); absent when no part is left on, for a user in `off_for`, for a preview, a portal visitor and an API key (`memberContext`, `readingMember`). A support session is not excluded; that its user is the member is stated in the code (`makers.ts`) and was not followed into the session code.
  - `loadPersonal` catches every error, answers without the member and logs the tenant, the request and the error's name, not its text.

**Judgement:** both texts are consistent in themselves and with the code. What text 1 adds to main is a refusal: without a key that starts off, tags cannot be changed by a draft or a rollback; what is published stays as it is. The merge line of text 2 in `docs/DECISIONS.md` is right.

## Findings

1. **Medium, `docs/DECISIONS.md:18804`: the change record of text 1 is untrue and cites a review of another text.** Making a change record of the old merge line is right, since a merge line of main names `dcee9f62…` as a parent too and a hash can be one once. But `docs/HOWTO.md`, "How to change a frozen contract", item 3, then asks for a record and a review of its own. The line says §2.3, §2.8, §7.3 and §7.15 of the track stand beside main's text, "both unchanged"; see the table above. It cites `autobuild/reports/TUI02F2.review.md`, which judged `e2d5217b…`, with the rule on staff that TUI02-F3 reversed. `frozen.mjs --reviewed` passes only because that report holds the file's path.
   Repair: clause "§2.3 and §2.8: the track's sentences on `access.tags` added to main's text; §7.15: main's text, naming both keys; everything else, §7.3 too, main's", and this file as the review. The check stays as it is. The same wrong list ("the track §2.3, §2.8, §7.3, §7.15") stands in the line of `docs/DECISIONS.md` that begins "TUI02, merge of main 44b7b2e62 (30 December 2026" and in `autobuild/reports/TUI02-merge-44b7b2e62.md`: it is §2.3, §2.8 and §7.15.
2. **Low, `autobuild/FINDINGS.md:948` (TUI02-M5-2): the reason against a repair contradicts its own numbers, and nobody owns it.** One open editor "alone takes the time" (5 s), but each of the four draws takes 1.1 to 1.5 s by the same line. So a split by language or by reopening looks possible. The test is the track's own and is said to be red in two of three runs, and the gates of S16 and S17 run all of `packages/builder`.
   Repair: correct the sentence, or give the measurement of a split that was tried, and name the step that repairs it before S16; no assertion lost, no limit raised.
3. **Info, `autobuild/steps/tui02-checks.mjs:310`:** the plan's rule adds a commit to `MEASURED` only for a difference of more than 0.05 kB; here it is 0.01 (341.15 against 341.16). Harmless, and the stricter number. No repair.
4. **Info, `packages/server/test/billing/plan-keys.test.ts`:** it holds that the two helper plans have no `personal.*` key, but not the same of `access.tags`. One more assertion would. Optional.

## What was compared

- **The merge.** Computed again with `git merge-tree`: the commit differs from it only in the eight files with a conflict. No path of either side is missing. In `autobuild/FINDINGS.md` and `docs/DECISIONS.md` no line of either side is lost but the rewritten record.
- **Keys and test plans.** `access.tags` is last, after main's four `personal.*` keys, in `feature-keys.ts`, `features.ts` and the contract test, and is described as off unless granted. `PLAN_FEATURES` and `TENANT_FEATURES` leave out both; the track's inline list left `access.tags` out before, so no test lost it there.
- **Plan and briefs.** The gates of S12a and S16 only gained test files; no timeout changed. The rule of the first load is what `shell` computes (the smaller of 350 and main plus n); the allowances and the limit stand. The new texts of S11, S12a and S16 fit the patch of TUI02S10 (`condition`, `roleIds`, pages with a cursor, the default of 20, the test files). `roleSetup`, the exported `ok` and `roleVariables` of `@erp/builder/condition/words`, which they name, were only in S09's staged work.
- **The two reds.** TUI02-M5-1 is plausible: the test publishes 20,000 ids, and its `finally` goes on publishing after the time is up, which explains the `draft_rev` of the next one; the file is main's. TUI02-M5-2: the merge changed nothing under `packages/builder`; its reasoning is finding 2. Neither text describes how an unrepaired fault of the product works.

## Not checked

- Any run: tests, `pnpm verify`, browser suites, `frozen.mjs`, `ab.mjs validate`, bundle sizes, durations and the profile. Those numbers are the builder's.
- The content of main's own bundles beyond §5.14, and the clauses of `docs/contracts/configuration.md` that neither merge changed.
- Whether S16 stays within its 220 s with the new waits of up to 35 s.
- The patch of TUI02S10 as a security review.
