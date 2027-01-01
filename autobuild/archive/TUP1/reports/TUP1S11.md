STATUS: DONE

# TUP1S11: who comes back counts anew (the rest of TUP5-F6)

Becoming a member takes `gone_since` off in the transaction that records `member.add`, so who leaves a second time has 30 days from then, also when they arranged nothing and no run of the sweep met them.

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/server/test/personal/return.test.ts 'return=3'`: `5 cases of packages/server/test/personal/return.test.ts passed; return=3`.
- `pnpm test packages/server/test/personal packages/db/test/personal-users-table.test.ts` with every test file the grep for `member.add`, `acceptInvitation` and `ensureMembership` finds in packages/server/test, and five restore files (packages/server-admin/test/restore/auth, one-at-a-time, other-tenants, record-version; packages/server/test/isolation/tenant-restore), in one command: `Test Files 39 passed (39)`, `Tests 570 passed (570)`, exit 0. Runs of return.test.ts alone printed vitest's note `close timed out after 10000ms` after the tests had passed, as the report of TUP1S10 tells of another run.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, one after the other: exit 0 each.
- `node tools/checks/frozen.mjs --reviewed`: `frozen ok: 54 frozen files match the manifest and are reviewed`.
- `tup1-checks.mjs surface TUP1S11`, `surface track`, `owed`: `12 path(s) changed by TUP1S11, none it must not touch; no test loosened, no new environment read`; `169 path(s) changed by the track, none it must not touch`; `the independent review stands in autobuild/FABLE_OWED.md`; exit 0 each.
- `pnpm verify` was not started, as the brief says.

Red first: before the repair, `return 1` said at day 31 `expected { goneSince: undefined, layouts: 0 } to deeply equal { goneSince: '2026-07-16T12:00:00.000Z', layouts: 1 }` (the layout was gone); `return 2` showed `gone_since: 2026-05-15` in place of null for all six ways in; the case of a restore that takes somebody out showed the same old date; the case of a forgetting under way failed because the joining waited for nothing. `return 3` was green before the repair, as nothing wrote then: it guards the repair and was seen red with planted faults (below).

Ways in: (1) invitation accepted: `afterAcceptInvitation`, `return 2` "an invitation accepted", over the real route; (2) single sign-on: `ensureMembership`, `addMembership`, `addOrganizationMember`, `afterAddMember`, `return 2` "single sign-on"; (3) directory feed, a new or a reactivated user: `provisionUser`, `addMembership`, the same hook, `return 2` "the directory feed"; (4) added by the server (the founder of a workspace whose organization stood already, seeds): `addOrganizationMember`, `return 2` "added by the server" and `return 1`; (5) a new workspace: `provisionOrganization`, where the library calls `afterAddMember` for the first member, `return 2` "a new workspace"; (6) a restore that puts members back: it writes `auth.member` itself and passes no hook, so `authPhase` does it, `return 2` "put back by a restore". In the sources `auth.member` is inserted only by the library's adapter (`platform_api.auth_member_insert`) and by packages/server-admin/src/auth/tenant-restore.ts; tests and the measuring tool tools/kpi/sites/kws9-load.ts insert rows by hand.

Callers: `countLeavingAnew` (new, packages/db/src/personal.ts): `recordJoining` and `countLeaversAnew`. `recordJoining` (new, not exported, instance.ts): `afterAddMember` and `afterAcceptInvitation`, the only two places that record `member.add`. `recordChange` (a new last parameter that may be left out): 14 calls in instance.ts, auth/index.ts, scim/provision.ts and procedures/members.ts; only `recordJoining` gives it, the others do what they did. `countLeaversAnew` (new, not exported, restore/access.ts): both branches of `authPhase`.

Planted: by me, each alone, with return.test.ts run and the code put back (the diff is the same as before): without the tenant, `return 3` red; without the user, `return 3` red; an insert that makes a row, `return 2` and `return 3` red; not for invitations, `return 2` red; not in `afterAddMember`, `return 1` and `return 2` red; not in the restore, `return 2` red; `swept_at` changed too, `return 1` and `return 2` red.

Locks: a joining with no note to take off waits for nobody. With one it waits for the row's lock, which a forgetting holds for its last short transaction, and then finds no row (the last case of return.test.ts). It takes no other lock on the personal tables, and a restore takes several rows in the order of the ids, as the sweep's stamp does.

Also changed: packages/db/src/personal.ts: the statement stands here beside markPersonal, because makers.ts would load the settings module and the request context into the sign-in code and the restore engine, which load neither today.
Also changed: packages/db/src/index.ts: it exports countLeavingAnew for the sign-in code and the restore engine.
Also changed: packages/server/src/auth/changes.ts: recordChange needs a way to write in the transaction of its audit row, or the note could not go together with member.add.
Also changed: packages/server-admin/src/restore/access.ts: the auth phase knows whom a restore gives back or takes away and can write to the tenant's database, while tenant-restore.ts works in the platform database alone.

Deviations: packages/server-admin/src/auth/tenant-restore.ts and packages/server/src/personal/ are unchanged, for the reasons on the lines above. The restore also takes the note off for whoever it takes out again, beyond the ways in: the swap puts back the note of the restore point, so somebody who came back after that point would be forgotten by the leaving before. `countLeavingAnew` takes a user id instead of a `PersonalUser`; it goes by `ownRows`, reads nothing and answers only whether there was a note.

Open, both low, in docs/DECISIONS.md and docs/THREAT_MODEL.md:
- A restore brings back the older date of somebody who came back and left again after its restore point; its plan does not name them, so their things can go by the leaving before.
- A run of the sweep that read the membership just before a joining and writes just after it notes the day of the return, until the next day's run takes it off.

The two restore cases call `authPhase` with a made-up run and a preview row, not a whole restore; whole restores ran in packages/server-admin/test/restore/auth.test.ts, which asserts nothing about `gone_since`.

Rule 14: nothing generic was built, so nothing was searched or copied.

Skipped: none.
