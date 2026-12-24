VERDICT: approved
Reviewed: 0d87da7b15b0edac73326b6879ec69417e12c279
Model: fable

Independent review of the closing merge of track T20B: `46978c6bf` (parents b7b85ece3, 6eb2b25d1)
and `e9d3787b9` (parents 46978c6bf, cc4631227). Judged from the code, by
`git show --remerge-diff` of both merges in packages/config/src, packages/permissions,
packages/server/src and packages/server-admin/src, and by reading what main brought beside it. I did
not see the work being done. No code changed, nothing committed. Finished 07:35 UTC, 24 December 2026.

No MUST. Nothing either side refused or hid is allowed or shown after the merge, and none of the
repairs of the earlier review (T20B-fable.md) is lost. Four SHOULD, the first one stops a check.

## Findings

SHOULD-1: The record line of `docs/contracts/permissions.md` in `docs/DECISIONS.md` line 9768 names
its review as `autobuild/reports/T20BmergeB.review.md`. I was told to write this file to
`autobuild/archive/T20B/reports/T20BmergeB.review.md`, where the other reports of the track are. So
`node tools/checks/frozen.mjs --reviewed` is still red ("autobuild/reports/T20BmergeB.review.md does
not exist"; I ran it). Smallest repair: change the path in that one line of docs/DECISIONS.md to the
archive path, or copy this file to the path the line names. `node tools/checks/frozen.mjs` itself is
green (53 files match the manifest).

SHOULD-2: `packages/server/src/intake-setup/ops.ts:308-322` (`roleSteps`, new from main). The intake
setup gives every role whose body has `grants.customize === true` an allow-everything rule for each
record type it creates, and does not ask the role's audience. Today no portal role is widened, but
only because another file refuses a portal role with a grant that is `true`
(`packages/config/src/format/stack.ts:386-392`, `portal_role_grant`). If that rule ever loosens, every
portal user holding such a role reads and writes all imported records of the new type. Smallest
repair: `if (!isMemberRole(role.body) || role.body.grants.customize !== true) return [];` and one
case with a portal role in the stack.

SHOULD-3: `packages/server/src/portal/rules.ts:147-155` (`movesUnsent`). Main's store now gives a
required `legalEntity` field without a default formula its value on a create, also when the field is
hidden from the creator (`packages/records/src/store/entity-values.ts`, `fillDefaultEntity`;
records.md §6.8), exactly as it gives a number. `movesUnsent` counts only `autoNumber` as moved by a
create. So a rule of the type, or a condition of the role, that reads only that hidden field is
judged on a portal user's create. What a portal user can learn is one fixed answer about the
workspace's default entity; they cannot vary it, so nothing can be read off by trying values, and I
do not call it a leak. It is the one place where the new field type falls through as "moves
nothing". Smallest repair: count such a field as moved on a create
(`creates && (field.autoNumber !== undefined || (field.type === 'legalEntity' && field.required === true && field.defaultValue === undefined))`),
or one line among the residual risks of docs/THREAT_MODEL.md.

SHOULD-4: `docs/contracts/configuration.md` §5.13 still says the portal is shown
`resolveConfig(input, roles, user, { audience: 'portal' })`. The code now gives that result cut to
the user's own policy (`resolvedFor` → `resolveWithin`, `packages/config/src/server/loader.ts:588-611`,
`packages/config/src/server/portal.ts:65-76`). The result is only ever narrower, and main's same cut
for members is not in the contract either (no `resolveWithin`, `withinMember` or "own policy" in
docs/contracts); only docs/DECISIONS.md (the T20BmergeB lines) says it. Smallest repair: one sentence
in §5.5 and §5.13 at the next recorded change of that file. `docs/contracts/permissions.md` §1.7 (b)
says what `portal/references.ts` does.

## What I examined, and what I found

1. The six conflict files.
   - `packages/config/src/resolve.ts`: the audience reaches `rolesOf`, `policyOf` (so `portalPolicy`),
     the grants (none for the portal), `resolveRecordTypes`, pages, navigation, views, roles and data
     sources (none for the portal). `withinMember` comes after the portal's policy and after the
     intersection of a preview. It takes `hidden` and `readonly` from the user's own policy; that
     policy went through `portalPolicy` too (`loadPortalAccess`, and `seen` in a preview as portal
     roles), and it is built from the same roles, so it never hides less than what the store hides.
     The fields `portalPolicy` hides survive. `withinMember` drops `policy.all`, which only
     `systemPolicy()` sets: narrower, never wider.
   - `packages/config/src/server/loader.ts`: the key of a kept result is tenant, version, audience,
     features, held role ids and, only when the own policy is narrower, its shape. Everything
     `withinMember` reads of the own policy (type ids, the allow of each action and named action,
     hidden, readonly) is in `policyShape`, so two users with one key get one result. A shape holds no
     condition: no id of a person or record. `roleShapes` is keyed by the array `heldRolesOf` keeps,
     which is per stack object, audience and role set. `heldRolesOf` has the audience in its key. A
     preview neither reads nor writes the cache. A preview as portal roles hands the intersection
     (member's own policy and `portalPolicy` of the viewed roles with `portalRecord: null`) as `member`.
   - `packages/server/src/delegation.ts`: `memberRoleIdsIn` and `coverageOf` both there; `uncovered`
     still judges a role of the other audience as gone (refused when given, free when taken).
   - `packages/server/src/procedures/members.ts`: `checkRoles` is exported and still refuses a portal
     role (`portal_role`, by the published delegation); `setRoles` keeps its own refusal.
   - `packages/server/src/procedures/records.ts`: main's `accessContext`; `store-errors.ts` maps
     exactly what main's own `mapped` maps (compared line by line).
   - `packages/server/src/workflows/publish-check.ts`: a portal role as `runAs` stays `missing_ref`;
     main's `serviceRoleIssues` is asked only for a member role and is the track's two checks.
2. The three additions.
   - `portal.config` within the user's policy: right. With equal shapes the shared result is what it
     was; with a narrower own policy the type, action or field is taken out. Ran
     `packages/config/test/server/portal-access.test.ts`: 16 passed.
   - No legal entity on the portal API (`packages/server/src/portal/references.ts:69`): right for a
     create and an update; a value the record holds may be sent back, and the store does not check an
     unchanged value, so `archived_entity` and `unknown_entity` are not reachable with a sent value. A
     hidden or read-only field is skipped, as the store drops it and fills a required one itself.
   - Sign-on and directory: `signin.ssoSave` and `signin.directoryMapSet` go through `checkRoles`
     with the published delegation; `scimTokenCreate` leaves a portal role of a stored map out;
     `definedRoles` (`scim/mapping.ts:480`) gives member roles only, so `setUserRoles` at line 336
     never writes one; a stored default role of a connection is dropped at the join
     (`sso/membership.ts:71`, `rolesOf` with the default audience). Ran
     `packages/server/test/portal/member-ways.test.ts`: 4 passed.
   - Siblings in what main brought. Every writer of `tenant.user_roles` is `setUserRoles`
     (`packages/permissions/src/server/index.ts`); its seven callers are the invitation
     (`auth/instance.ts`, refused by `uncovered`), `left-roles.ts` (empties), `provision.ts` (the admin
     role), `scim/mapping.ts`, `members.ts` (two) and `sso/membership.ts`: all closed. New readers of
     roles: API keys (`api-keys/store.ts:164`, `role-access.ts:71`, `api-keys/schema.ts:14`), webhooks
     (`procedures/webhooks.ts:160`), `public-api.ts:37`, `workflows/steps/notify.ts:34`,
     `tenant-admins.ts:40`, `offline/settings.ts:287` and `offline/eligibility.ts:54` all take the
     members' audience or a member's held roles; a portal role is `role_not_found` or nothing.
     `offline.settingsSet` stores a portal role id without refusing it, as the maker says; it opens
     nothing. The portal contract has no new procedure (`packages/api-contract/src/contract/portal-*.ts`
     unchanged); `ResolvedConfig` has no new member; `portalConfigFeatures` is still an allow list, so
     none of the feature keys main added (none starts with `portal`) reaches a portal. The one sibling I found is SHOULD-2.
3. New field types and expression functions. Main brought one field type, `legalEntity`, and the
   number parts `{ENTITY}`, `{FY}`, `{FYY}`; no change in packages/formula and none in
   packages/permissions/src. `portal-policy.ts` and `rules.ts` follow a path only through a field with
   `targetTypeId`; a `legalEntity` field has none, so a path through it is "not known" (fail closed).
   `references.ts` refuses it. A number counted per a hidden field is hidden by `effectivePolicy`
   whatever the type of that field. The one fall-through is SHOULD-3.
4. Contracts: `permissions.md` §1.7 (b) matches the code; §5.6 and `configuration.md` §2.3
   (`legalEntity`) are main's text unchanged; `records.md` equals main's file; `tenancy.md` differs
   from main only by the track's `seedPortalUser` line. The three frozen test files named in the last
   line are byte for byte main's (`git diff cc4631227 HEAD` is empty for them). See SHOULD-4.

## What I did not examine

- No full suite: not `pnpm verify`, not `pnpm test:e2e`, not `pnpm test:contract`, no K1, K2, K4, no
  `accept:run`. I ran two test files only (above); `portal/ways-in.test.ts` with the legal entity
  case and its moved job run was read in the diff, not run.
- `packages/server/test/isolation/world.ts` beyond its place in the diff; point 5 of the maker's list
  is not judged.
- `docs/DECISIONS.md` line by line against both parents (point 4 of the maker's list): I read the
  T20BmergeB lines and the three contract lines only. `tools/accept/suites.json`, the lowered
  limits, `autobuild/FINDINGS.md`, `docs/BUILD_REPORT.md`, `docs/KPI_LOG.md`: not judged.
- The browser side: how a form of the portal draws a `legalEntity` field a portal role may write
  (blocks, runtime, apps/portal client). The server refuses a sent entity either way.
- Main's own new code beyond the places roles are read or written and records are reached: SCIM and
  SSO protocol code, webhooks delivery, assistant screens, schedule, intake files, packs, tax
  providers, offline queue. `packages/server-admin/src` has no conflict and nothing of the merge; its
  `config/upgrade-check.ts` judges a workflow's `runAs` role without asking the audience, which is
  older than this merge and was not followed further.
- A default formula that gives a `legalEntity` field its value from other sent fields: read only. The
  only id-typed values a portal user can send are their own id and ids of records they read, so I
  found no way to name an entity through it; no case run.

Frozen files the merge changed (against b7b85ece3): /home/user/System_infra/docs/contracts/permissions.md, /home/user/System_infra/docs/contracts/configuration.md, /home/user/System_infra/docs/contracts/records.md, /home/user/System_infra/docs/contracts/tenancy.md, /home/user/System_infra/packages/db/test/contract/client-role.allow.json, /home/user/System_infra/packages/db/test/contract/sql-isolation.test.ts, /home/user/System_infra/packages/records/test/contract/field-types.test.ts
