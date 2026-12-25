# T12E merge of main review (independent, section 12; Opus at high in place of Fable)

Reviewed: merge commit `5dfd6c665` (track `39b392004`, main `6befe96fa`), its hand-made parts and what
git merged by itself. The resolution of the conflicts is right. Three problems found and fixed. All
three come from what main brought (the cap on database work, the hostname cache) meeting this track's
sign-on code; none is a wrong resolution.

Verify: exit 0 in 1580 s

That is one full `pnpm verify`, run to its end after the last change to code, tests and
`docs/DECISIONS.md` (1513 test files and 58,047 tests passed; 26 files and 48 tests skipped). While it
ran, only the row in `autobuild/FABLE_OWED.md` was added; `--only check` ran again after that.

## Frozen files changed on both sides

- `docs/contracts/tenancy.md`
- `packages/db/test/contract/client-role.allow.json`

## Found and fixed

1. **Medium: a refused database place could leave a member without their roles.** `ensureMembership`
   wrote the membership first and the default roles after it. With T06C the second write can fail with
   `TenantBusyError`. The next sign-on then finds a member and never gives the roles; roles an
   unfinished removal had left behind (admin, say) would count again. Many people signing on for the
   first time at once is when this happens. The roles are now written first
   (`packages/server/src/sso/membership.ts`). Test in `packages/server/test/sso/session.test.ts`.
2. **Low: the same refusal could leave a session row.** The session hook reads the policy again once
   the row exists. When that read failed, the row stayed. Nobody got its cookie, so it opened nothing,
   but it was a half-made session. The hook now deletes the row and passes the error on, for every way
   of signing in (`packages/server/src/auth/signin-hooks.ts`). Test in the same file.
3. **Low: company sign-on on a workspace that was just closed.** Main's host stage now keeps a
   hostname's tenant for two seconds. `ownTenant` read the tenant again but not its status, so for that
   time the sign-on routes still answered for a workspace closed by another process. They now answer
   404 (`packages/server/src/routes/sso.ts`). Test in `packages/server/test/sso/oidc-flow.test.ts`.

Each of the three tests failed on the merge commit's code and passes now. Three lines
`T12E merge of main (review, ...)` in `docs/DECISIONS.md` record the choices. `autobuild/FABLE_OWED.md`
has its row.

## The 429 on the sign-on routes

- Session: with 2 fixed, none is left. The last look at the connection already deleted the row on any error.
- Identity and link: each is one transaction with its audit row, the SAML assertion and the code, so it is
  whole or absent.
- What can still remain: a new person without an identity, when the place is refused between the two
  databases. The next sign-on then mails them a code instead of signing them in at once. That was so
  for any database error before, and it is safe. A membership whose `member.add` audit row was refused
  also stays, as for every membership change (tenancy §7.3).
- After the provider's answer was used, a repeat of the same request is refused; the person starts again.
- The answer holds only the code and the wait. It names no person or tenant.
- Every other error ends as before: `refuse` changed for this one class only, and the confirm route
  already passed unknown errors on.

## Left as it is

- `/api/auth/*` (main's sign-in library) answers a `TenantBusyError` with 500, not 429. I read this in the
  library and did not test it. It is so on main without this track.

## Checked, no problem found

- **Nothing lost:** a script compared every line of the files both sides changed with the base and both
  parents. Only counts, joined lists, hashes and lines both sides had added alike differ. Outside those
  files the merge changed only `routes/sso.ts` and its test.
- **Tenancy contract:** §1.3, §6.1, §6.5, §6.6 and §6.8 are the track's text, §1.4, §3, §4.1 and §6.7 main's,
  and they do not contradict each other.
- **Allow-list:** the base plus the track's two `signin_sessions_*` functions and main's six
  `portal_domain_*` functions. All eight are created by a migration of their side.
- **Record lines:** the two `- CONTRACT` lines are merge lines with both parents' hashes, as
  `docs/HOWTO.md` step 3 asks; the manifest matches.
- **Migrations:** no function or table is made or replaced by both sides.
- **Main's new paths:** imports, legal entities, limits, portal names and the AI builder make no member
  session and no membership, and none reads directory data. A portal host is no workspace host, so
  sign-on answers 404 there. No quota covers seats; the seat limit of a first sign-on is its own check.
- **Jobs:** the three `sso.*` handlers are registered and a refused place queues them again.
- **Restore:** the ten tables are `keep`, main's five `restore`; the counts 53 and 48 are right.
- **Lock file:** exactly both sides' packages. **Pins, isolation world and inputs:** both sides whole.
- **Tests and limits:** none removed, skipped or loosened; no limit or timeout raised.

## Commands

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok. Lint failed once on the
  layout of one import in my test; corrected, then ok.
- `pnpm test packages/server/test/sso packages/server/test/auth packages/server/test/scim`: 662 passed after
  fixes 1 and 2. `packages/server/test/sso` again after fix 3: 243 passed.
- `pnpm test:contract packages/db/test/contract packages/server/test/contract`: 1557 passed.
- `node tools/checks/frozen.mjs`: 53 frozen files match.
- `node tools/checks/frozen.mjs --reviewed`, run before this report existed: fails on three merge lines of
  9 December (`docs/DECISIONS.md` lines 1281, 1442 and 1649), whose merge commits it cannot find. This
  clone is shallow, which is the likely cause. It names neither line of this merge.
