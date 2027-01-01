# Portal: independent second look

The number in square brackets is the row's line in `autobuild/FABLE_OWED.md` of main 2efc83bb8. Findings that are
still open carry no steps here (order 685); chain E's chain session has them.


One independent reader who did not see the work, on the code as it stands in main (`2efc83bb8`). Subject: the
customer portal: which host belongs to which company, sign-in by code, the portal session, what a portal session
may reach, the portal's settings and user administration, the portal's access policy, public links, and the
isolation suite that proves it.

Verdict: sound. No high and no medium finding. Two low findings are open, both about availability, neither gives
anybody data, rights, an account or money.

## Rows

- [263] sound
- [264] sound
- [265] sound
- [297] sound
- [299] sound
- [301] finding P-1, finding P-2; the rest sound
- [302] finding P-1; the rest sound
- [303] sound
- [304] sound
- [305] sound

Also judged, as asked, though they have no row of their own: the access policy of portal roles (sound) and public
links (sound).

For rows 297, 304 and 305 the three merges of `docs/contracts/tenancy.md` were made again by hand from their
parents and compared with what was committed, and the record lines were read against the files. The check
`frozen.mjs` passes. Its mode `--reviewed` could not be run: this copy of the repository holds history from
24 December only.

## Open findings

| Id | Area | Severity | How found |
|---|---|---|---|
| P-1 | portal domains | low | reproduced |
| P-2 | portal domains | low | read |

## What was read

Whole: `packages/server/src/portal/` (`access`, `app`, `context`, `data`, `domain`, `host`, `link`, `procedures`,
`references`, `rpc`, `rules`, `session`, `signin`, `state`, `routes/index`, `routes/signin`, `client-network`),
`packages/server/src/custom-domains.ts`, `domain-rules.ts`, `adapters/hosting.ts`, `middleware/host.ts`,
`procedures/portal-domains.ts`, `portal-links.ts`, `portal-settings.ts`, `portal-users.ts`,
`packages/config/src/portal.ts`, `portal-policy.ts`, `server/portal.ts`, `server/portal-link.ts`,
`packages/permissions/src/portal.ts`, `vars.ts`, `packages/db/migrations/platform/2002`, `2003`, `2004` and the
bodies the test database holds for `provision_tenant`, `domain_request`, `domain_activate`, `domain_deactivate`,
`resolve_host`, tenant migrations `2000` and `2001`, the portal contract and its metas, `docs/contracts/tenancy.md`
§3 (portal rows), §6 and §7.4, `docs/contracts/permissions.md` §1.7, §2.1, §3.10 and §5.9.

In parts: `packages/config/src/resolve.ts` (the portal audience), `server/loader.ts`, `link-config.ts` (its lists),
`packages/permissions/src/policy.ts`, `middleware/common.ts`, `client-ip.ts`, `files/held.ts`,
`auth/left-roles.ts`, `packages/server/src/share/` (heads, and how a shared screen opens).

After the reading: `docs/THREAT_MODEL.md` (the portal sections) and `autobuild/FINDINGS.md`, to tell known from new.

## What was run

All through the shared lock, named files only.

- 25 test files, 1,659 tests, all green: the three portal isolation suites; the procedure suites of portal
  settings, users, roles, domains and links; the job's portal rules; the database's portal-domain and contract
  tests; the portal's host, session, custom-host, ways-in, containment, link and link-attack suites; the link and
  access suites of the configuration and permission packages; the client role's function cases.
- 1 throw-away test (the reproduction of P-1), removed again.
- `node tools/checks/frozen.mjs`: ok, 54 files.
- Read-only catalogue queries on the local test database (owners, grants, row security).

## Planted faults

13 planted, 13 turned a test red; each was restored. They covered: the host a session is bound to; the status of
the portal user; a revoked link; the type gate; what a write may point at; the end of sessions on activation, on
removal, by the job and when the portal is switched off; the feature of a custom name; the roles kept when a user
becomes somebody else; the creator's cover of a link; and the hostname lock in `provision_tenant` (changed in the
test database under the lock and put back, same body, owner and grants).

One note: the check of what a write may point at is held by the portal's own suite, not by the isolation files.

## Not looked at

- `packages/server/src/share` beyond its heads: it is the members' shared screens, which open only for a signed-in
  member through their own rights. It is no public link and was not judged further.
- `link-config.ts` beyond its lists, `resolve.ts` outside the portal audience, the portal's request limits and
  mails, the portal's screens (none exist yet), `pnpm verify`, `pnpm kpi:k1 --gate`, the browser suites, anything
  on a live host or at the hosting provider.
- `frozen.mjs --reviewed`, for want of the full history.
