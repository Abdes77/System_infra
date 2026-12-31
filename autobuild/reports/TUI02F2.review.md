REVIEWED: PASS

Independent review of the repair TUI02-F2, by a reviewer who did not see the work. Two versions of the one repair were read and tested: the track's (keys `access.rules` and `access.tags`) and the one for main (one commit on `0f415bde37`, key `access.rules`). One part of the rule was changed by this review and is to be read once more by someone who wrote neither: see "Changed by the review".

## The rule

With `access.rules` (in the track also `access.tags`) off, `builder.rollback` is refused with `VALIDATION` `feature_off` at `objects.<id>`, and writes nothing, when the target version would take away or change a part of an object that the key governs. Each object the target version has is compared with the last body known under its id: the one live in the published version, template layers included; where that version has none, the one of the newest version of the workspace that had it. Parts that only come back pass, equal parts pass, and an object the target version does not have is removed, which passes. `builder.role_apps` governs layout and is not asked. With the keys on nothing changes and nothing more is read. Staff without a user are not asked; a support session is asked as its member. The draft and the rollback are judged by one function (`takesAway` of `accessKeysOf` in `packages/server/src/config-edit-rules.ts`), which `featureIssue` of TUI02-F1 uses for a `restore`.

## The contract clauses

Changed frozen file: `docs/contracts/configuration.md` (§7.3 and §7.15). No file under `packages/*/test/contract/` changed.

- §7.3: the check of `publish` and `rollback` is also given `lastHeld(ids)`. True: `runPublishCheck` gives it in both storages, read in the transaction of the write under its lock (`last-held.test.ts`, both storages and after a move). Additive: one more member of the input of a check; no caller has to use it.
- §7.15: `builder.rollback` also refuses `feature_off` at `objects.<id>` with the key off. True as written, in both versions (the track names both keys, main names `access.rules`), also after the change of this review: a portal role in the place of a member role takes that role's parts from its id. Additive: one more code under an error the procedure already had; the issue names the id and the code and nothing of a body.
- The `CONTRACT` line of `docs/DECISIONS.md` is right in both versions: it names both clauses, the reason and this report, and its hash is the hash of the file (computed again here: `e2d5217b…4b5d03` in the track, `3909c1a0…754ebc` on main), the same as in `tools/contract-frozen.json`. `node tools/checks/frozen.mjs` answers `frozen ok: 54 frozen files match the manifest` in both.

## What was checked

- The whole diff of both versions, and that they differ only by the key `access.tags`; the condition on the audience of a role carried from TUI02-F1 is the same text in the track as on main.
- The measure: the published body before the history; the history only for ids that come back; the newest version that had the object, in either storage and after a move between them; template layers and changed pins on both sides; an object of another kind; two rollbacks in a row; a rollback after a removal by a publish and by a rollback; ids, which a document holds only in one form.
- What comes back later: through a draft and through a rollback an object the target version lacked is measured with the newest version that had it (tests of TUI02-F1 and of this repair). A template upgrade is staff work with its own check and asks no feature key: what a template gives again comes as the template has it. Read in the code, not run.
- An open draft: a refused rollback leaves it as it was; a rollback that passes rebases it, and what it had touched stays as it was judged when written.
- The race with a publish: the check runs last under the lock of the state row, with the published version and the target read under that lock.
- Who is asked: a member, a support session as its member (`middleware/session.ts` gives the check the member's id), a caller with neither user nor staff; staff without a user are not (decision, see below).
- Keys on: the function answers before anything is compared; `lastHeld` is not called (asserted). Cost, measured once in storage 1 on 302 versions with 40 own objects over the CRM template: the check took 58 to 77 ms with the keys on and 80 to 83 ms with the key off and 20 ids asked.
- The refusal tells the id and `feature_off` only (asserted: the data of the error has `issues` and nothing else); a caller without `config.publish` is refused as before.
- No assertion of TUI02-F1 was weakened. On main one assertion of `builder-access-rules.test.ts` was given a body without any governed part, which is the stricter form; the track has the same.
- Nothing was copied from elsewhere; no migration; no dependency.

## Changed by the review

- The rule (both versions, `packages/server/src/config-edit-rules.ts`): where the last body known under an id is a member role's with role variables or links, a portal role in its place is refused whatever parts it has, with `portal` on or off, for a rollback and for a `restore`. This is the rule of TUI02-F1 that such parts stay with the id of a member role. Recorded in `docs/DECISIONS.md` (last line). Tests: `builder-rollback-features.test.ts` (the function, and the procedure in both storages) and `builder-access-rules.test.ts` (a `restore`). The other direction and `access.tags` are as they were.
- A missing test (both versions, `builder-rollback-features.test.ts`): who is asked, a support session as its member and staff without a user not.
- Wording (track only): the second TUI02-F2 line of `docs/DECISIONS.md` and one comment of `packages/server/src/procedures/builder.ts` read as on main.

## The staff exemption

`tenantConfig.rollback` runs the tenant's handler with a staff actor without a user and is not asked, by a recorded decision and a test; `tenantConfig.draftApply` of the same staff is judged by the workspace's key. It is reached with the staff permission `config.edit` only (seeded role `owner`); switching a key needs `plans.write`. No member and no support session reaches it. Recommendation for the owner: ask staff too, so that one rule holds on both staff routes and a key is switched by who may switch it; until then the exemption is a decision, not a fault of this repair.

## Faults planted

Each planted alone in the version for main, the tests run, the file restored and compared.

| Area | Tests that turned red |
| --- | --- |
| the comparison skipped | 17 of 25 |
| the history not asked | 11 of 25 |
| template layers left out | 4 of 25 |
| the key switch ignored | 3 of 25 |
| the features not given to the check | 14 of 25 |
| the published body not the first measure | 15 of 25 |
| the staff exemption taken out | 1 of 27 (`publish-check.test.ts`) |
| a support session not asked | 0 of 27 before the added test, 2 of 27 with it |
| a role of another audience judged by its parts alone | 4 of 78 |

In the track the last two planted together: 8 of 104.

## Runs

- Main version as committed: `builder-rollback-features`, `last-held`, `publish-check`: 3 files, 38 tests passed.
- After the changes, main version: builder procedures, publish delegation and builder help 12 files, 218 passed; `packages/config/test/server` 11 files, 134 passed; `publish-check` 2 passed; block roles, staff overrides, staff access flow and workflow permissions 7 files, 121 passed; `pnpm typecheck`, `pnpm lint`, `pnpm check` exit 0.
- After the changes, track: the same groups 13 files, 321 passed; 11 files, 134 passed; 2 passed; 7 files, 121 passed; `pnpm typecheck`, `pnpm lint`, `pnpm check` exit 0.
- No full `pnpm verify` and no browser suite was run, as ordered.

## Not proven

- The staff route of a template upgrade was read, not run.
- The cost in storage 2 was run but its numbers were not kept.
- Publishing a draft made while the key was on is out of scope by ruling and was not judged.
