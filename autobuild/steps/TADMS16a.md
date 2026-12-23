# TADMS16a · The Page: where it comes from, asking for access

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1230, Q41.1231, Q41.1232, Q41.1233. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1230
  Q41.1231 Q41.1232 Q41.1233`.

## Outcome

A tenant's Page is taken from its own sign-in or from staff, access is asked for once, a Page that was open to us before we asked is
not used without a person, and withdrawn access stops the account.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.3 6.4 6.5
  6.10 6.18 6.22 6.27 8`
- with `req`: Q41.1230 to Q41.1233, and Q41.1234 for what the next step adds
- `packages/server/src/advertising/accounts/{identity,routes,life,managed}.ts`; `packages/server/src/advertising/changes/stop.ts`
  (`stopIn`, `endSystemStop`)
- `packages/server/src/advertising/managed/{request,open,job,door,tasks}.ts`;
  `packages/server/test/advertising/managed/attacks/pages.json`

## Owns

- `packages/server/src/advertising/managed/{identity,identity-store}.ts`, `packages/server/src/advertising/managed/{job,open}.ts`
- `packages/server/test/advertising/managed/{identity,identity-access,identity-tiktok}.test.ts`
- `packages/server/src/advertising/accounts/identity.ts` (one call of `registerIdentityTaker`),
  `packages/server/src/advertising/accounts/routes.ts` (one port, `registerPageHolders`),
  `packages/server/test/advertising/accounts/routes.test.ts`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `takeIdentity(tx or db, …)` as Q41.1230; the route `page` with `withRoute`, claimed before the row is written; refused: once more
  after 2 minutes, then `account_in_use`, which tells the caller nothing.
- **The route's id is `routeText(platform, identityId)`** (contract section 6, point 27), at TikTok and LinkedIn too, in every
  claim, release and comparison.
- `identity-store.ts` is the one place that writes identity columns of a request: `setIdentity`, `clearIdentity`, `noteAccess`. The
  first two write **every** column of contract section 6, point 18, `identity_state` and `identity_proof` among them, in the
  caller's transaction, so that TADMS16b only adds the proofs; `noteAccess` clears `identity_none_at` on any answer but `none`.
- `identity_wanted` holds a Page whose route was refused; the job tries it once more after 2 minutes, and once after a new round.
- `registerPageHolders(provider)` in TADS's `routes.ts`: `tidyRoutes` counts the Pages of our requests that are not `refused` or
  `left` as in use (contract section 6, point 4). The provider is `pageHolders(db)`, made here with the shape of Q41.1234; TADMS16b
  hands the same function to TADI.
- Access: Q41.1231 as a table of state, "asked in this round" and proof. Two reads that say `none`, 60 minutes apart
  (`identity_none_at`): `stopIn` for the account with cause `system_page_access`, then `lost_access`, then the task.
- **TikTok's list of linked accounts** (Q41.1233; contract section 6, point 22) is read only for the ONE id that staff entered for
  this tenant's request (`identities.enter`) and whose route `page` is free or already this tenant's: at the first link the identity
  is not owned yet, so "owned" cannot be the filter. One function asks `askManager` for `listLinkedIdentities`, compares the list
  with that id and gives back `linked`, `not_linked` or `unclear`, nothing else. Nothing of the list is kept, logged or returned:
  not to a row, task, event, audit row, log line or staff answer. `not_linked` for an identity just named stores nothing and gives
  the route back; for one that stands in the request it is the `none` of Q41.1232. `unclear` (a list that breaks off) changes
  nothing.
- `identityReady(request)`, the function `open.ts` asks: `granted` **and** what TADMS16b requires; until then it is false for
  platforms that need an identity, and this step's tests end in `made`. `refuse` on `page_check` calls `losePage`, which TADMS16b
  builds: until then the answer `refuse` is not accepted.

## Done when

- `identity.test.ts`: `setIdentity` and `clearIdentity` on a row in which every column of the Page is filled and the state is
  `granted`, one check per column (a new Page starts with state `none` and its own proof); `none`, `granted`, `none` 50 minutes
  later is not "two reads"; both ways in; two tenants name one Page at once; the holder has only `staff`; a Page changed gives the
  old route back, also at TikTok and LinkedIn; two spellings of one TikTok account are one route; `tidyRoutes` leaves a claimed Page
  of a waiting request alone
- `identity-access.test.ts`: `granted` or `pending` before we asked; asked once in a round; withdrawn, back, 30 days
- `identity-tiktok.test.ts`: the list holds other tenants' accounts, none is taken by itself and none leaves the function; without a
  named identity no list is asked for; a list that breaks off; `CUSTOMIZED_USER` refused
- TADS's tests of `accounts/` pass unchanged but for the added case; `attacks --step TADMS16a` passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/identity.test.ts packages/server/test/advertising/managed/identity-access.test.ts
  packages/server/test/advertising/managed/identity-tiktok.test.ts packages/server/test/advertising/accounts`, `node
  autobuild/steps/tadm-checks.mjs attacks --step TADMS16a`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS16a`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS16a` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- Proofs, chain, "Lost", `pageProof`, TADI (TADMS16b).

## Review

By an agent that did not see the work, on Opus at high effort. Bring the Page of tenant A to tenant B: by naming it first, by an old
access, by staff, by the two minutes after a release. A reviewer does not run the full `pnpm verify` (contract section 1).
