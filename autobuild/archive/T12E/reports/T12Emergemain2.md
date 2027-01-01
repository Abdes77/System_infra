STATUS: DONE

Merge of `origin/main` (b97228fce) into `claude/final-build-t12e-a`, resolved and staged, not committed, with the pieces that waited for it.

Verify: exit 0 in 1947 s

(1,812 test files and 72,926 tests passed, 28 files and 56 tests skipped, none failed; the last change of code and documents is before that run, only this report is after it.)

An earlier full run of the same tree (one code comment apart) ended with exit 1 in 2,098 s: one test of 72,982, `packages/server/test/request-path/request-path.test.ts` "a locked tenant answers 402 on every procedure except those marked lockExempt", ran 5,005 ms against its 5,000 ms limit. No limit and no test was changed. It calls all 247 procedures of a workspace one after the other, 12 of them this track's, so the track adds about 5 % (an estimate from the count; not measured on main). Alone it takes 2.8 to 3.1 s here, in the green run it took 4.0 s. `erp_test` was dropped and made again between the two runs. It can turn red again on a slow run and it grows with every procedure; its repair is to split or speed up the case (for the keeper of main).

`packages/db/test/contract/sql-isolation.test.ts` passed in both runs and was not touched: 2.7 to 3.1 s a case in the first, 4.0 to 4.7 s in the second (limit 5 s). It did not fail, so what this track's ten tables add was not measured.

## Other commands

- `pnpm install`: ok; `pnpm-lock.yaml` is main's plus this track's packages.
- `erp_test` dropped, `pnpm db:setup`: ok. `pnpm db:migrate`: 22 files applied to `erp_dev`, then 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok. `node tools/checks/frozen.mjs`: 53 files match.
- `node tools/checks/findings.mjs --report --write`, `pnpm api:openapi`: no change.
- Before the full runs: `packages/server/test/{sso,scim,network,procedures,auth,request-path,isolation,billing-stage}`, the db tests touched and `packages/api-contract`: 213 files, 5,265 tests passed.
- Not run, because it needs the merge commit and the review: `node tools/checks/frozen.mjs --reviewed`.

## Code conflicts

- `packages/db/src/tenant-tables.ts`, `test/isolation-inputs/types.ts`, `test/isolation/world.ts`, `tools/checks/pins.mjs`, `src/jobs/index.ts`: main's lines, then this track's.
- `packages/db/test/tenant-tables.test.ts`: counted from the merged manifest: 54 restore, 53 keep (51 without the two change-feed tables), 2 counters, 3 transient, 3 guard.
- `test/billing-stage/matrix.test.ts`: both lists of reads.
- `src/app.ts`: the origin stage exempts the exact calls of both sets (the website chat's two, the SAML answer); this track's body-limit answer; main's error mapping.
- `src/middleware/common.ts`: the same code on both sides; one comment.
- `src/auth/signin-policy.ts`: `policyOf` reads the features with main's `tenantFeaturesOf`; this track's copy `policyFeatures` is gone; `ssoActive` stays.
- `src/auth/signin-hooks.ts`: main's order (features, policy, network list), then this track's `mustUseSso`, then the accepted method. The after hook is this track's.
- `src/auth/instance.ts` (accepting an invitation): main's clearing before, the lock, and the question whether the inviter still covers the roles; the roles given are those `rolesOfJoining` leaves, and `recomputeMembers` runs afterwards.
- `src/auth/members.ts`: `cancelInvitations` now uses main's `moveInvitation`.
- `src/procedures/members.ts`: `setRoles` asks `directory_managed`, then main's `assignRoles`, then `directory_managed` again. `remove`: this track cancelled the person's open invitations first; that would break main's "a refused removal changes nothing", so it now happens once the removal is allowed and while they are still a member.
- `src/procedures/{index,signin}.ts`: both spreads; main's `signin-shared.ts` replaces this track's copies.
- `src/routes/handoff.ts`: main's network check and features, this track's person for `handoffRefusal`.

Merged by git without a conflict and read again: `auth/{handoff,index,router}.ts`, `procedures/{org,tenants}.ts`, `cron.ts`, `routes/index.ts`, `adapters/email.ts`, `connectors/secret-box.ts`, `platform-api.ts`, `contract.ts`. Both sides are whole.

Shared documents: a script compared every line with the base and both sides. None is lost or doubled except lines changed on purpose: the migration number (below), two merge lines turned into change records, three rows of `docs/ARCHITECTURE.md` that now name the delegation rule. `autobuild/kpi.json`, `docs/acceptance/suites.json` and `tools/accept/suites.json` are main's.

## 1. The network allow-list on company sign-on

- `GET /api/sso/oidc/callback`, `POST /api/sso/saml/acs` and `POST /api/sso/confirm` ask `networkRefuses` right after the tenant and feature check (`signingIn` in `packages/server/src/routes/sso.ts`), before anything of the request is read. From outside: no code mailed, no account or membership, no code or assertion used up, no try counted, no call to the identity provider, and the state cookie stays, so the same request works from inside.
- The answer is `403 NETWORK_NOT_ALLOWED`, as at the hand-off, the oauth callback and the sign-in library's gate. No audit row, because none of those writes one.
- Not asked, with the reason in `docs/DECISIONS.md`: the start and the metadata (no session; T12F lets the request for a mailed code go on too), `GET /api/signin/options` (main's own decision), all SCIM routes (the directory's bearer token from the vendor's cloud, no member's session).
- Tests: `packages/server/test/sso/entry.test.ts` (new); `packages/server/test/network/harden.test.ts` names the modules `sso` and `scim`, attacks the three routes, and lists `createSsoSession` among the makers of a session.

## 2. Counts in audit rows (T12G)

Main's rule (T12GS06b, `procedures/audit.ts`, `records/src/store/audit-detail.ts`): a row that counts records names its record type. No row of this track counts records; the only numbers are `identitiesRemoved` and `linkCodesRemoved` (links and codes of people). No change needed; pinned by a case of `packages/server/test/scim/delegation.test.ts`.

## 3. Lost connection, tenant on the move

- `refuse` now throws on to the app: a lost connection (`isDbUnavailable`), a tenant on the move (`hostingRefusal`), the cap on database work, a wrong route. Before, the first two ended at `/login?error=sso_error`.
- The confirmation keeps main's rule `afterSpent`: once the mailed code is used up a lost connection is a 500, not "try again", because the same request cannot work. This is the one place where the answer is not 503.
- SCIM already let both errors through; the 503 with `Retry-After` has the API's error shape, not SCIM's.
- Tests: `entry.test.ts`, with a real hosting state and real cut connections at the look-up of the person, the membership and the session.

## 4. What else main asks of this track

- **Delegation rule (T12D), a permission change of this merge.** Without it a lesser admin with `manageMembers` could reach a greater role through this track: by default roles of a connection, by the group mapping, or by a directory token of their own that fills a mapped group. `signin.ssoSave`, `signin.directoryMapSet` and `signin.scimTokenCreate` now refuse roles the caller does not cover (`exceeds_own_rights`). The first map that names a role also counts every role the managed members hold as taken. Test: `packages/server/test/scim/delegation.test.ts` (new).
- **Roles of people who are no member (T12D, `auth/left-roles.ts`).** `removeAccess` clears under the lock and never touches a member; a recomputation writes roles only to somebody who is a member under that lock; a first single sign-on also drops units and groups an unfinished removal left. Same test file.
- `docs/THREAT_MODEL.md`: three rows and two residual risks.

## Renumbered ids

Platform migration `1204_signin_company.sql` is now `1206_signin_company.sql` (T12G holds 1204; 1202 and 1203 are promised to T12H and T12I; 1205 is taken). The file is unchanged; the references in tenancy §1.3, `docs/THREAT_MODEL.md`, `autobuild/FABLE_OWED.md` and `packages/db/test/signin-company.test.ts` follow. In the local `erp_dev` the row of the applied migration was renamed instead of dropping the database. No tenancy clause, finding or HUMAN_TODO item clashes.

## Frozen files changed

- `docs/contracts/tenancy.md`: a merge line, then a change record for §1.3 (the number 1206 only).
- `packages/db/test/contract/client-role.allow.json`: a merge line.
- The two merge lines of the first merge are change records now, with their review `T12Emergemain1.review.md`: main's own merge lines name the same parents, and a hash can be a parent once.
- Taken from main unchanged: `docs/contracts/{configuration,permissions,records}.md`, `packages/config/test/contract/resolve-cases.json`, `packages/db/test/contract/client-role.test.ts`, `packages/db/test/contract/write-path.test.ts`, `packages/server/test/contract/preview-rights.test.ts`.

The review must be `autobuild/reports/T12Emergemain2.review.md` and name `docs/contracts/tenancy.md` by its full path.

## Plan changes needed

T12ES18:
- Item 1: `tools/accept/suites.json` of main adds up to 12,585 s of the 12,600 s cap: 15 s are free, not about 865. Room for the three suites must come from lowering measured suites.
- `scim:server` now also runs `delegation.test.ts`. Consider adding `packages/server/test/sso/entry.test.ts` and `packages/server/test/network/harden.test.ts` to a suite.
- Item 2, K4: platform `1206`, not `1204`.
- `kpi:k1` has a limit of 240 s; main read 234.8 s in T12D's acceptance (T12D-F1), and this track adds isolation cases. Expect it to be met narrowly or missed on time; raising it is not allowed.
- Item 6: add this merge's review and T12Emergemain1's to the list. Full `pnpm verify` takes about 1,950 to 2,100 s here, not 1,300 to 1,700 s.

T12ES19:
- The functions are of platform `1206`.
- `docs/ARCHITECTURE.md`: say where the network list is asked and where not, the 503 answers and `afterSpent`, the delegation rule in the three procedures (rows of the procedure table already name it), and `left-roles.ts`. `policyFeatures` no longer exists (`tenantFeaturesOf`).
- `docs/HOWTO.md`: an admin can save a connection, map or token only for roles they cover. `docs/RUNBOOK.md`: from outside the allow-list a sign-on ends with 403; the directory feed is not bound by the list.
- `docs/THREAT_MODEL.md`: the section already has the rows of this merge.
- The design (3.1, never edited by a step) still says `1204_signin_company.sql`.

UI_DEFERRED (for the trunk, T12E): the page after a provider's answer shows raw JSON for 403 `NETWORK_NOT_ALLOWED` and for the 503 answers, as the hand-off does; `company-sign-on` must show `exceeds_own_rights` at `roleIds.<role id>`.

## For the independent reviewer

1. `packages/server/src/routes/sso.ts`: `signingIn`, `ofTheDatabase`, `afterSpent` in the confirmation.
2. `packages/server/src/procedures/signin-sso.ts` and `saveDirectoryMap` in `scim/mapping.ts`: is the delegation rule asked for everything that hands out a role? Left out on purpose: org units and user groups of the map (finding T12D-F4 must cover them too), and that a token's holder can remove members with greater roles.
3. `last_admin` is not asked of the directory's changes nor of a new map: the last member who manages members can lose that role that way. This is how it was before the merge; written as a residual risk.
4. `packages/server/src/auth/instance.ts` `afterAcceptInvitation` and `procedures/members.ts` `remove`: the order of the two sides' steps.
5. `packages/server/src/sso/membership.ts`: the roles still come before the membership at a first single sign-on, against main's usual order; the reason is in `auth/left-roles.ts`.

Deviations: none beyond the above. Rule 14: nothing generic was built, so no package was searched.
