STATUS: DONE

Closing merge of main into claude/final-build-t20b, in two merge commits, not pushed. The scope was changed by the coordinator while it ran (deadline 07:45 UTC, 24 December 2026): main cc4631227 instead of 6eb2b25d1, and no full verify, no browser suite, no K1, K2, K4 here.

- `46978c6bf`: parents b7b85ece3 (track) and 6eb2b25d1 (main). 18 conflicts.
- `e9d3787b9`: parents 46978c6bf and cc4631227 (main). One conflict, `docs/DECISIONS.md`.
- The commit with this report only adds this file.

## Not run (read this first)

- The full `pnpm verify` and `pnpm test:e2e`: left to GitHub, as told.
- `pnpm test:contract` as a whole (about 32 minutes, no room before the deadline). It was started on the first merge's tree and stopped by me after about two minutes, no result. Run instead: all seven `packages/*/test/contract` folders with the same command.
- `pnpm kpi:k1`, `kpi:k2`, K4: the coordinator runs them. `autobuild/kpi.json` holds main's entries, without a reading of the merged code.
- `pnpm accept:run --only portal:matrix,portal:signin,portal:containment`: not run. `docs/acceptance/suites.json` is main's file and has no entry for `portal:matrix`; the row in `docs/BUILD_REPORT.md` is the reading of T20BS10a. Its limit of 40 s was not measured on the merged code.
- `pnpm check:deploy-build` on its own: not run (`check` includes `deploy-build`, which passed).
- Tests of packages/{blocks,api-contract,builder} and packages/server/test/{files,workflows,network} ran on the first merge only, not after cc4631227.

## Commands

On e9d3787b9 (typecheck, lint and check on its tree just before the commit):
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm test packages/config packages/permissions packages/server/test/{portal,isolation,procedures,scim,sso}`: exit 0 by its summary, 287 files, 23399 passed, 0 failed, 425 s.
- `pnpm test:contract` on the seven contract folders: 36 files, 3783 passed, 0 failed, 39 s.
- `node tools/checks/frozen.mjs`: 53 frozen files match the manifest.
- `node tools/checks/frozen.mjs --reviewed`: red for one reason, `autobuild/reports/T20BmergeB.review.md` does not exist yet. It turns green with the independent review.
- `node tools/checks/e2e-gate.mjs --reviewed`: ok.

On the tree of 46978c6bf, but for a comment in `packages/api-contract/src/contract/signin-sso.ts` and two documents changed after it:
- `pnpm test` of packages/{config,permissions,blocks,api-contract,builder} and packages/server/test/{portal,isolation,permissions,procedures,files,workflows,network}: 422 files, 24825 passed, 2 skipped, 0 failed, 515 s.

Also: `pnpm install` (nothing to change), `pnpm db:setup`, `pnpm db:migrate` (16 files, local), `pnpm contract:record`, `node tools/checks/findings.mjs --report --write`, `pnpm api:openapi`.

## Conflicts

1. `packages/config/src/resolve.ts`: main resolves within the member's own policy (`resolveWithin`, `withinMember`) and exports `resolveRecordTypes`; this track has the audience and `portalPolicy`. Both: `resolveRecordTypes(effective, roles, policy, schemaOf?, audience = 'members')`, `resolveWithin` takes `{ audience }`. Main's cut by the member's policy comes after the portal's policy and the intersection of a preview.
2. `packages/config/src/server/loader.ts`: the key of a kept result is tenant, version, audience, features, held roles and, only when the own policy is narrower, its shape. A preview as portal roles hands the intersection, `portalPolicy` included, to `resolvePreview` as `member`.
3. `packages/server/src/delegation.ts`: `memberRoleIdsIn` (track) and `coverageOf` (main) both stay; `coverageOf` now also answers the delegation, so its callers know the portal roles.
4. `packages/server/src/procedures/members.ts`: `checkRoles` is exported (main) and takes the delegation (track).
5. `packages/server/src/procedures/records.ts`: main's `accessContext`; the error mapping stays in `store-errors.ts`.
6. `packages/server/src/workflows/publish-check.ts`: main's `serviceRoleIssues`, asked only for a role members may hold; a portal role stays `missing_ref`.
7. `packages/server/test/isolation/world.ts`: main's fingerprint and plan rows, this track's portal role and record, and `asBuildOwner` beside `asTableOwner`. Main's `whole.ts` came with the second merge.
8. `docs/DECISIONS.md`, `BUILD_REPORT.md`, `KPI_LOG.md`, `BLOCKS.md`, `HOWTO.md`, `autobuild/FINDINGS.md`: both sides, the track's section last. No line of either parent is missing from DECISIONS except this track's two old merge lines (next point).
9. `tools/contract-frozen.json`: rebuilt. Merge lines for `configuration.md` and `tenancy.md`; a full record line for `permissions.md`, whose §1.7 (b) changed. This track's merge lines of the first merge for `permissions.md` (09a93ac7e41e) and `tenancy.md` (c7d832bfd72e) are written as changes of their own, because main's later merge lines name the same parents and a hash is a parent once (docs/HOWTO.md). Their review is `T20BmergeA.review.md`, which names both files.
10. `autobuild/kpi.json`, `docs/acceptance/suites.json`, `docs/acceptance/k3-vs-base.json`: main's.
11. `tools/accept/suites.json`: below.

## Silent problems found and closed

- **`portal.config` could name what the store refuses.** A policy built with the linked record can be narrower than one built from the roles alone (more link branches than a rule may hold). Main closed this for members; `loadPortalAccess` now hands its policy over too. New case in `packages/config/test/server/portal-access.test.ts`; it fails with the repair taken out.
- **Main's new field type `legalEntity`.** `portal/references.ts` let it through, so a portal user could name any legal entity of the tenant, and the store's answer told an archived one from an unknown one. Now refused like an org unit; what the record holds may be sent back, and the store still gives a required one itself. Clause permissions.md §1.7 (b), case in `portal/ways-in.test.ts`.
- **Directory map.** `definedRoles` of `scim/mapping.ts` counted portal roles, so a stored map naming one would have written it to a member's `user_roles` (it would have given no right). Now only roles for members. `signin.scimTokenCreate` skips a portal role in a stored map, as it does a role that is gone.
- **Default roles of a sign-on connection and `directoryMapSet`** did not know portal roles; `checkRoles` answers `portal_role`.
- `portal/ways-in.test.ts`, "a workflow that runs as the person who wrote ...": timed out at 5 s in one loaded run after the merge (3.8 s alone). Its first job run, which works off what earlier cases left, stands in a `beforeAll` now; no assertion and no limit changed; the case takes 0.4 s.

## Access decisions, read and needing no change

- API keys, outgoing webhooks and `roleAccess` go through `rolesOf` with the default audience: a portal role is `role_not_found` or no access. New tests in `packages/server/test/portal/member-ways.test.ts`.
- `caller-holder.ts`, `publishedHolder`, `sso/membership.ts`: the members' audience.
- `command_log`: a portal write has a user id, so it is never taken for an API key.
- `portal/rpc.ts`: main moved the error mapping to `procedureErrors`; same mapping.
- `underCeiling` of T20C is not in main; nothing to place.
- Left as it is: `offline.settingsSet` stores a portal role id without refusing it. It opens nothing, because `config.heldRoleIds` of a member holds no portal role.

## What portal.config gained

Nothing. `ResolvedConfig` has no new member, no block changed its `audiences`, and `PORTAL_BLOCK_FEATURES` is still `core`. A shown field may now have the type `legalEntity`, whose value is an id, as an org unit's is. The result can only be narrower than before.

## Suites and times

`portal:matrix` (core, 40 s) added. This track's two old lowerings are gone, main lowered both further. New: `kpi:fleet` 100 to 70 s (39.8 and 39.6 s), `rehearse:restore` 70 to 60 s (32.7 and 31.3 s), each run twice alone. Core 12,600 s of 12,600, all 16,120 s of 16,200. No cap, command or `minPassed` changed. The next suite in core needs room again.

## Findings

- T20B-F18: updated, 0 s are left in core. T20B-F23: closed, main's file holds the later `test:split` run and the extra row is gone. F1 to F23 keep their ids; no new one.

## For the independent reviewer

Write `autobuild/reports/T20BmergeB.review.md` and name `docs/contracts/permissions.md` by its full path.
1. `packages/config/src/resolve.ts` (`resolve`, `resolveRecordTypes`) and `src/server/loader.ts` (`resolvedKey`, `ownShape`, `resolvedFor`, the preview) and `src/server/portal.ts`: hidden fields of `portalPolicy` survive `withinMember`; no id of a person or record in a shape or a kept result.
2. `packages/server/src/portal/references.ts` and permissions.md §1.7 (b).
3. `packages/server/src/procedures/{members,signin-sso}.ts`, `delegation.ts`, `scim/mapping.ts`: portal roles refused or ignored on every way to a member's roles, and nothing main refuses is allowed.
4. The two record lines in `docs/DECISIONS.md` that were merge lines, and `configuration.md` and `tenancy.md` against both parents.
5. `packages/server/test/isolation/world.ts` and the moved job run in `portal/ways-in.test.ts`.
