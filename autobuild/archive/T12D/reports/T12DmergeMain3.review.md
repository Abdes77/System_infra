# T12D, third merge of main (8a4dc839a) and `procedures/members.ts` · independent review

**Merge: approved**, with one gap repaired (problem 6).
**`packages/server/src/procedures/members.ts`: approved as it is now**, after the repairs below. As committed in `e274a230a` it
was not right: I reproduced four wrong outcomes in it and one in the acceptance of an invitation.

I had not seen the work before. `pnpm verify` and the browser suite were not run, as ordered: the acceptance step runs both.

## Problems found

1. **Medium, fixed. The second clearing took a member's roles.** After the library's removal, `members.remove` cleared whatever roles it
   found, without asking whether the person was a member again. Somebody invited again and accepted in between became a member
   without the roles of the new invitation, taken by a remover who was never judged on them.
   The clearing (`packages/server/src/auth/left-roles.ts`, new) now asks the sign-in store under the role-assignment lock and leaves a member alone.
2. **Medium, fixed. Someone removed kept roles when the writer had signed out or was removed too.** `members.setRoles` looked after its
   write through the session of whoever asked. With that session gone the look itself failed (422) and the roles, `admin` in
   the test, stayed with a non-member. It now asks the store without a session (`isMember`).
3. **Medium, fixed. A refused removal lost the member's roles.** When the library refused because the remover's session had ended, the
   look before giving back failed for the same reason: the person stayed a member without roles. Same repair.
4. **Low, fixed. Roles given back could go to a non-member.** Someone else could finish removing the person while the roles waited at the lock.
   The return now looks afterwards, as `setRoles` does.
5. **Medium, fixed. The acceptance of an invitation had no look at all** (`packages/server/src/auth/instance.ts`). A member removed between becoming
   a member and getting the invitation's roles kept those roles as a non-member.
6. **Medium, fixed; caused by the merge. Builder help could drop a field's tags unnoticed.** The model writes whole field bodies. One written
   without `tags` opens the field to every role that hides that tag, and nothing said so. A touched field that loses a tag now gets
   the issue `tags_removed`: it goes back to the model once, and is shown to the person if it stays. The system text also
   names the rule. The tag is not put back automatically, because a person may ask to remove it.

Tests: five cases in `packages/server/test/procedures/members-delegation.test.ts` ("roles and membership, whoever asked and in whatever order"), one per
problem 1 to 5. All five failed with `members.ts` and `instance.ts` put back to the merge commit, and pass now. Problem 6: one case in
`packages/server/test/ai/builder-help.test.ts` (tags kept, repaired, dropped twice).

## Known and left

Written in `docs/THREAT_MODEL.md` (all) and `docs/DECISIONS.md` (the first).

- **Low. A role given during the library call that removes the person is taken unjudged.** If in the same moment every other holder of
  `manageMembers` also gives theirs up, relying on that person, the workspace has no admin until staff repair it. So the answer to
  "can any order leave a workspace without an admin" is: yes, this one. It needs several finished requests inside one library call.
  Members and roles are in two databases. Holding the lock over the library call would close it, but that call needs a second tenant
  connection while others wait for the lock with theirs, which can block the pool.
- **Low.** In the same window, roles somebody takes away on purpose come back when the library refuses the removal.

## The questions asked

- **A right given by someone who does not cover it:** none found. The actor's roles, the target's roles and the published version are read under the
  lock. An invitation is judged when it is made and not again at acceptance; that is the documented choice.
- **Deadlock:** none found by reading. Publish and role writes take the role lock in one order. My new read under the lock uses the sign-in store's
  own pool; the acceptance hook runs outside the library's transaction, so nobody waits for the lock with such a connection.
- **Support session:** judged as its member; an existing test covers it.
- **The second clearing:** its audit row is right (`roles.assign`, before and after, by the real actor). It is rightly not judged by the
  delegation rule or `last_admin`, now that it only touches non-members.
- **Honest tests:** yes. The two tests of `e274a230a` assert real rows in the database. The first accepts 200 or 404 for the racing call,
  which is correct, and its end state is exact. They did not cover problems 1 to 5.

## The merge

- **Nothing lost.** A script compared every file: those changed on one side equal that side. For files changed on both, every added line of each side is
  in the result, except the import line in `builder.ts` and the title in `contract.test.ts` (both combined) and four lines of `autobuild/kpi.json`
  (main's figures, to be measured again by T12DS12). This covers `features.ts`, the test plans, `DECISIONS.md`, `THREAT_MODEL.md`,
  `KPI_LOG.md` and `FINDINGS.md`.
- **`builder.ts`** keeps the whole publish check of this track: `exceeds_own_rights`, `last_admin`, and the exception for a type the publish creates.
  The rules in `config-edit-rules.ts` are the ones this track had; only `forbiddenOp` was split into `opKinds` and itself, with the same result.
- **Builder help and roles.** It never lists, describes or proposes a role, for tenants or staff, so it cannot drop a tag rule or a named action.
  An issue at a role reaches the model as `objects.hidden`.
- **Hidden fields.** The model is shown fields only when the caller holds `config.edit.data`. That caller already reads the whole draft through
  `builder.draftGet`, so a field a role hides from them can be named there as before. No record value is read.
- **Nothing goes live by itself.** Both procedures work on a copy. A tenant's proposal needs `builder.draftApply` and then `builder.publish`,
  where a removed tag counts as a change of the role. Staff templates go through `templates.draftApply`; staff publishes are not judged by the
  delegation rule, by design.

No defect of main alone was found in the parts read.

## Frozen contract files

None changed by this review or by main's side of the merge. The merged tree carries this track's own earlier changes, each reviewed in its step:

- `docs/contracts/configuration.md`
- `docs/contracts/permissions.md`
- `docs/contracts/records.md`

## Commands

- Vitest, all on the test database: 143 files, 15,998 tests (permissions, config, API contract, request path, AI, templates, members, publish);
  then 59 files, 674 tests (sign-in, billing stage, workspace, security, cross-cutting isolation). All passed.
- After the last code edit (a type in `instance.ts`): 23 files, 460 tests passed (members, publish delegation, organizations, builder help).
- `members-delegation.test.ts` four more times in a row: 25 of 25 each time.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0. `node tools/checks/frozen.mjs --reviewed`: exit 0, 53 files.

No third-party file was copied and no dependency was added.
