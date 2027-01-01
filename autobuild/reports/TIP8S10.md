STATUS: DONE

A module reads its section of a pack from the pack that brought the class, at the pinned version. Who becomes an admin later gets the roles for admins of the company's modules in the same change, on all five roads, and by the job `industry.admins` where a version makes it due. Nobody is given more than the acting person covers.

## Done when

**The test files pass with the counts asked for.** Counted in the whole verify run (`.tmp/verify/vitest.json`), 51 of 51 passed:

| label | wanted | passed | file | slowest case |
|---|---|---|---|---|
| `section:` | 11 | 11 | `packages/server/test/industry/sections.test.ts` | 0.1 s |
| `sections:` | 3 | 3 | same | 0.1 s |
| `later admin:` | 12 | 16 | `packages/server/test/industry/later-admins.test.ts` | 0.5 s |
| `changed role:` | 3 | 3 | same | 0.5 s |
| `no other road:` | 1 | 1 | same | 0.5 s |
| `admins job:` | 10 | 15 | `packages/server/test/industry/admins-job.test.ts` | 1.0 s |
| `new admins role:` | 2 | 2 | `packages/server-admin/test/layers/new-admins-role.test.ts` | 0.6 s |

The slowest case is the slowest of the file.

**`packages/server/test/{scim,sso,auth,procedures}` pass with no line changed.** `pnpm exec vitest run packages/server/test/{industry,scim,sso,auth,procedures,jobs} packages/server-admin/test/layers`, run alone: exit 0, `Test Files 192 passed (192)`, `Tests 3028 passed (3028)`. `git diff HEAD --stat` over the two test folders names one existing file, the isolation input `packages/server/test/isolation-jobs/industry.ts`.

**The job has its isolation input, and `pnpm kpi:k1 --gate` passes.** Exit 0: `K1: 0 leaks (5039 cases, 0 failed; tenant tables covered 169 of 169; tenant procedures covered 374 of 374; tenant jobs covered 87 of 87)`. The input fails when company A does not get the role, so it cannot pass by doing nothing.

**`pnpm kpi:k2 --gate` passes.** Exit 0: `K2: 100% (26699 of 26699 matrix cases pass, 0 fail ...)`. It wrote `autobuild/kpi.json`.

**The three functions are exported** by `packages/server/src/industry/index.ts`; signatures under "For other tracks".

**Other checks.** `pnpm typecheck`, `pnpm lint`, `pnpm check`: 0, 0, 0. `node tools/checks/job-account.mjs`: 0.

**`pnpm verify` exits 0**: one whole run, the first of this build. Last lines of `.tmp/tip8s10-verify.log`: `verify: ok in 4297.6 s`, `TIP8S10 verify exit 0`. In it `Test Files 4066 passed | 43 skipped (4109)`, `Tests 181192 passed | 89 skipped (181281)`; this step added no skip. No file but this report changed after it.

Verify: exit 0
Verify time: 4297.6 s

## Two more proofs

**No statement more without a module.** Statements counted for a company without a module, with the source of HEAD and with that of this step, in two rounds each: the same numbers. Members 98 then 86, first sign-on 94, invitation 209, directory 66 on the first run and 26 on the next. That comparison was made by hand with a temporary test, now removed. The test that stays compares giving an admin role with giving another role (members, sign-on, directory).

**The tests of the hard rule notice when it is gone.** I took three rules out of `admins-job.ts` one at a time and put them back:

- the publisher is not judged: 4 cases fail
- the audit log is not asked: 1 case fails
- the publisher is not judged again under the lock: 1 case fails

I did not do this for the five roads.

## Every caller of `setUserRoles`

| caller | one of the five? |
|---|---|
| `procedures/members.ts` 231 (`assignRoles`) | yes, members; the acting person is judged |
| `auth/instance.ts` 979 | yes, an invitation accepted; the inviter is judged |
| `scim/mapping.ts` 390 | yes, the directory; the system gives |
| `sso/membership.ts` 137 | yes, a first sign-on; the system gives |
| `provision.ts` 324 | yes, the founder; from the pins about to be written |
| `industry/roles.ts` 379 (`addRolesTo`) | no: the install (TIP8S09) and the job `industry.admins` |
| `industry/roles.ts` 245 (`retireDeadAssignments`) | no: takes off assignments of roles that are gone |
| `auth/left-roles.ts` 88 | no: takes all roles of somebody who left |
| `procedures/members.ts` 308 (`giveBack`) | no: puts back what a refused removal took |

`no other road:` holds this list by file and number of calls.

## Deviations:

- `packages/config/src/server` is outside "Owns" and has two additions: `getVersionPair(db, version)`, a version with the nearest lower one that exists, which the job compares, and the export of `deepFreeze`, so that a value companies share cannot be changed.
- `packages/server/src/delegation.ts`: `withDelegation` also hands its `write` the loaded configuration, and `roleChangesSince` and `heldThroughout` were split out of `rolesHeldSince`. No new judgment of what a person covers.
- The directory and a first sign-on ask under the lock whether the version moved only where a module has a role for admins. Else every company would pay a statement, which "no statement more" forbids. What that leaves open is TIP8-F10-1.
- The job gives nobody a role the audit log shows they had since the version began. The brief asks for "twice is once" and "taken off by hand stays off"; this is how both hold.
- `members.setRoles` does not count the roles for admins that the form sends back to the limit of roles. Else an admin at the limit could not be saved again.
- The choices are in `docs/DECISIONS.md`, ten lines `TIP8S10` under "Final build, track TIP8".

## Skipped:

None. No live check belongs to this step.

## Rule 14:

Nothing generic in this step (packs, roles, jobs of the platform): no search.

## For other tracks:

From `packages/server/src/industry/index.ts`:

```ts
interface PackContext { db: Pick<TenantDb, 'tenantId'> } // the context of a request or of a job fits
activePack(ctx: PackContext): Promise<IndustryPack | null>
packSection<T>(ctx: PackContext, section: Section<T>, of?: { classKey: string }): Promise<T>
packSection(ctx: PackContext, key: string, of?: { classKey: string }): Promise<unknown>
packSections<T>(ctx: PackContext, section: Section<T>): Promise<{ pack: string; value: T }[]>
```

Values are frozen: copy before changing one. A key that no section has throws a `TypeError`; pass the `Section` object where you have it.

## For the chain session:

- **TIP8-F10-1.** A company has no module, and one is installed between the look and the lock of a directory run or a first sign-on that makes somebody an admin. That road does not see the module. The next directory run corrects it; after a first sign-on an admin gives the role by hand. Closing it costs every company one statement.
- **TIP8-F10-2.** Somebody in the middle of a first sign-on is not a member yet when an install gives its roles, so the install passes them by. The sign-on gives the roles itself when it reads the new version.
- **TIP8-F10-3.** The independent review that `CLAUDE.md` asks for on a change to permissions is still to be done. Places to look at first: `dueTo` in `packages/server/src/industry/admins-job.ts`, `withCoveredAdminRoles` in `packages/server/src/industry/roles.ts`, `settle` in `packages/server/src/scim/mapping.ts`.
