# Independent review, subject "sso-scim" (rows 314 to 331)

The number in square brackets is the row's line in `autobuild/FABLE_OWED.md` of main 2efc83bb8. Findings that are
still open carry no steps here (order 685); chain E's chain session has them.


Second independent look, on Fable, at company sign-on (OpenID Connect and SAML), verified
domains, the sign-on policy, and the directory feed (SCIM), as the code stands in main `2efc83bb8`. The
reviewer did not see the work being made. Nothing was repaired in this review.

## Verdict

No finding of severity high or medium. Four new findings, all low. The tests of this subject can be
believed: of 151 faults planted in the product code, 139 turned the right test red.

## Verdict per row

- [314] T12ES03: sound as far as judged: the tables of `packages/db/src/schema/tenant.ts` agree with the
  migration, the database tests were read in part and run green. No fault was planted (the functions live in
  the shared test database, which a review may not change). `tenant-rows.ts`,
  `isolation-inputs/platform-api.ts` and `isolation/client-functions.test.ts` were only searched here; the review
  of the request path ran that suite and planted faults in it (`request-limits-records.md`).
- [315] T12ES04: sound.
- [316] T12ES05: sound. `email/union.test.ts`, `isolation-jobs/sso.ts`, `api-contract/test/contract.test.ts` not read.
- [317] T12ES06a: sound. `billing-stage/matrix.test.ts`, `isolation/world.ts`, `isolation-inputs/types.ts` not read.
- [318] T12ES06b: sound.
- [319] T12ES07a: sound. `auth/emails.test.ts` ran green and was not read; `email/union.test.ts` not read.
- [320] T12ES07b: sound. `request-path/route-limiter.test.ts` read only for its sign-on lines; no fault planted there.
- [321] T12ES08: finding SSOSCIM-R2.
- [322] T12ES09: sound.
- [323] T12ES10: sound.
- [324] T12ES11: sound; one limit not judged (its only test is a slow test, outside the usual run).
- [325] T12ES12a: finding SSOSCIM-R1. `packages/server/src/scim/discovery.ts` lines 61 to 149 read: sound.
- [326] T12ES12b: sound.
- [327] T12ES13: findings SSOSCIM-R3 and SSOSCIM-R4.
- [328] T12ES14: sound.
- [329] T12ES16: sound; its unread part of `discovery.ts` is read.
- [330] T12ES17: sound. `adapters/fake-inbox.test.ts` not read.
- [331] merge of 22 December (`5dfd6c665`): sound for the frozen files and the sign-in path among the merge's
  own resolutions; its other 32 resolved files not read: the row stays owed for them.

## Open findings

| Id | Area | Severity | Proof |
| --- | --- | --- | --- |
| SSOSCIM-R1 | company sign-on and directory | low | reproduced |
| SSOSCIM-R2 | SAML, a missing test | low | reproduced |
| SSOSCIM-R3 | directory roles, a missing test | low | reproduced (a planted fault stays green) |
| SSOSCIM-R4 | directory feed, missing tests | low | reproduced (a planted fault stays green) |

Four further things the reviewer reached independently are in `autobuild/FINDINGS.md` already (T12E-F3,
T12E-F5, T12E-F8, T12E-F10) or are admitted residual risks in `docs/THREAT_MODEL.md`; they are not counted.

## What was read

- Whole: `packages/server/src/sso/` (14 files), `packages/server/src/scim/` (10 files),
  `packages/server/src/routes/sso.ts`, `routes/scim.ts`, `procedures/signin-sso.ts`, `procedures/signin-shared.ts`,
  `jobs/sso-domains-recheck.ts`, `delegation.ts`, `auth/signin-policy.ts`, `auth/unmet-rules.ts`.
- In part: `auth/handoff.ts`, `auth/signin-hooks.ts`, `auth/signin-apply.ts`, `auth/left-roles.ts`,
  `auth/instance.ts`, `procedures/signin.ts`, `procedures/members.ts`, `procedures/org.ts`, `cron.ts`,
  `email/sender.ts`, `packages/api-contract/src/contract/signin-sso.ts`.
- `packages/db/src/schema/tenant.ts` (the ten tables of company sign-on and the directory) against
  `packages/db/migrations/tenant/1210_signin_company.sql`.
- `docs/contracts/tenancy.md` sections 6 and 7, `docs/design/part-12.md` 2.16 to 2.23 and 5.4.
- Of the two protocol libraries, the installed versions and the part of the SAML library that chooses a
  subject confirmation.
- Tests: `sso/oidc-flow.test.ts`, `sso/saml-flow.test.ts`, `scim/delegation.test.ts`, `scim/support.ts`,
  `packages/db/test/signin-company.test.ts` and `isolation-inputs/signin-company.ts` in part; of every other
  file of `packages/server/test/sso` and `packages/server/test/scim` the list of its cases and what each
  planted fault made fail.
- Since 22 December: the clone begins on 24 December, so single commits of 22 and 23 December could not be
  walked. Against the merge the first review read (`f186e9d70`, still in the object store) the code of this
  subject differs by 498 added and 197 removed lines in 17 files, and the sign-in code beside it by 1,212
  added and 218 removed lines in 16 files. The reviews' own repairs could not be told from later changes, so
  the present text was read, not the difference. Of the merge `5dfd6c665` the resolutions of the frozen files
  and of the sign-in path were read.

## What was run

Named test files only, through the lock of the shared test database; never the whole suite. No function,
table or role of the database was changed.

- Clean main, all green: 35 test files in six runs (782 cases, one file run twice), among them all of `packages/server/test/sso`
  and `packages/server/test/scim` but the slow and the library-fact files, and
  `packages/db/test/signin-company.test.ts` and `tenant-tables.test.ts`.
- 91 runs with planted faults: 53 with one fault, 38 with two to five faults of different guards at once.
- Two throw-away tests, removed again; the worktree is clean.

## Planted faults

151 in TypeScript, each taken back after its run.

| Area | Planted | Red | Green | Not shown |
| --- | --- | --- | --- | --- |
| OpenID Connect, routes, state cookie, identity and link code | 26 | 26 | 0 | 0 |
| SAML | 20 | 17 | 3 | 0 |
| Sign-on policy, hand-off, session hook | 17 | 17 | 0 | 0 |
| Verified domains and their recheck | 14 | 13 | 1 | 0 |
| Connections and the client secret | 13 | 12 | 1 | 0 |
| Membership on first sign-on | 8 | 8 | 0 | 0 |
| Directory tokens and the gate | 12 | 10 | 1 | 1 |
| Delegation of roles (connection, map, token) | 9 | 9 | 0 | 0 |
| Deprovisioning and directory users | 16 | 16 | 0 | 0 |
| Directory groups, the map, changes by hand | 16 | 11 | 2 | 3 |
| Total | 151 | 139 | 8 | 4 |

Of the eight that stayed green, three are held by a second layer that was proven or read (the same rule in
the database statement, the row-level rule of the table, the output schema of the contract) and are no
finding; five are the findings R2, R3 and R4. Of the four not shown, one has only a slow test, and three
were planted beside other faults and not run again alone, to give the shared database back.

The checks of nonce, audience, issuer and expiry of an OpenID Connect token are made inside the protocol
library; there is no code of the product to change. Their tests ask for the library's own reason per case.

## Not looked at

The whole isolation suite and `pnpm verify`; the slow tests and the library-fact tests; the client pages of
sign-on; the staff side; a real identity provider or directory; live DNS. `scim/patch.ts`, `filter.ts`,
`list.ts` and `errors.ts` were read through their callers only.
