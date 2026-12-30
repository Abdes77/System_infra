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
  6.10 6.18 6.22 6.27 6.39 7.identity-store 7.identity-rules 8`
- with `req`: Q41.1230 to Q41.1233, and Q41.1234 for what the next step adds
- `packages/server/src/advertising/accounts/{identity,routes,life,managed}.ts`; `packages/server/src/advertising/changes/stop.ts`
  (`stopIn`, `endSystemStop`)
- `packages/server/src/advertising/managed/{request,open,job,door,tasks}.ts`;
  `packages/server/test/advertising/managed/attacks/pages.json`

## Owns

- `packages/server/src/advertising/managed/identity.ts`, `packages/server/src/advertising/managed/index.ts`,
  `packages/server/src/advertising/managed/{job,open}.ts`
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
- **The route's id is `routeText`** (contract section 6, point 27), at TikTok and LinkedIn too, in every claim, release and
  comparison.
- **Built already (TADMS16d), used unchanged:** `identity-store.ts` and `identity-rules.ts`. This step claims the routes, asks the
  platform, puts the tasks and stops the account as they say.
  - Every answer of a look goes through **`takeAccess`**, with `proved: (row) => proofOf(row, now) !== null`: it reads the facts
    in the only right order, and nothing here calls `accessStep` or puts its facts together. Null: the answer is dropped.
  - `ask_once`: the request is noted by `noteAccess` with `askedByUs: true`, also when its answer was lost; one that was `not_sent` is
    not. At TikTok nothing can be asked: the tasks `link_tiktok` and `tiktok_link`.
  - **One worker per tenant looks and asks**, from the look to the note of the request: two at once would ask the owner twice.
    The lease `identity_lease_until`, taken in its own short transaction, as TADMS16b does for its lists; a worker that is
    killed gives it up by time.
  - `use` speaks of access only; `prove` also after an owner agreed to our request, at the first use too. `withdrawn` and
    `page_check` come again with every read, so stop, status and task are written so that a repetition does nothing. After a
    first `none` the next read is due in 60 minutes, after staff's `allow` at once.
  - `identity_state` `asked` does not say that we sent a request; `identity_asked_at` does.
  - **The same Page named again after its route had gone**: `clearIdentity`, then `setIdentity`.
- `identity_wanted` holds a Page whose route was refused; the job tries it once more after 2 minutes, and once after a new round. **It stays,
  with the Page's name, when the route is claimed and the Page taken**, also at the first try: the customer's and the staff's screens read the
  name there while its `id` is `identity_id`. Such a one is not tried again.
- `registerPageHolders(provider)` in TADS's `routes.ts`: `tidyRoutes` counts the Pages of our requests that are not `refused` or
  `left` as in use (contract section 6, point 4). The provider is `pageHolders(db)`, made here with the shape of Q41.1234; TADMS16b
  hands the same function to TADI.
- What `withdrawn` asks for, in this order: `stopIn` for the account with cause `system_page_access`, then
  `lost_access`, then the task.
- `prove`: nothing proves now whose the Page is. Nothing starts; a stopped account stays stopped until TADMS16b has a proof
  that is later than `identity_changed_at`; until that step exists the test ends there. `staffAllowed` is their answer to
  `page_check` for this very Page.
- **`linkedIdentity(db, accountId)`**, exported from `managed/index.ts` for TADT2 (contract section 6, point 34): for the ONE
  identity that is stored for this tenant's managed TikTok account, `linked`, `not_linked` or `unclear`, and when it was read. It
  uses the same single function as below and takes no id of an identity from its caller. `not_linked` means "not linked, or not
  usable now" (private, a scope lost), and the texts of `tiktok_link` and `link_tiktok` say both.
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

- `identity.test.ts`: both ways in; two tenants name one Page at once; the holder has only `staff`; a Page changed gives the
  old route back, also at TikTok and LinkedIn; two spellings of one TikTok account are one route; the Page's name is still
  known after it was taken, and nothing is claimed twice for it; `tidyRoutes` leaves a claimed Page
  of a waiting request alone
- `an unpaid account asks nobody for access` and `loses withdrawn access all the same` (contract section 6, point 39; through the
  runner), in `restricted` and `shut`
- `identity-access.test.ts`: `granted` or `pending` before we asked; asked once in a round; withdrawn, back, 30 days; **`two
  workers ask the owner once`**: 50 rounds of two looks at once, and one killed between the request and its note; `agreed is not
  proved`; the Page released by staff and named again: nothing of the old hold counts
- `identity-tiktok.test.ts`: the list holds other tenants' accounts, none is taken by itself and none leaves the function; without
  a named identity no list is asked for; a list that breaks off; every kind but `BC_AUTH_TT` with our center refused before
  anything is asked; `linkedIdentity`: `yes or no about the one stored identity`, `not_found` for tenant B's account, one request
  at most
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

- Proofs, chain, "Lost", `pageProof`, TADI (TADMS16b). "I have done it" (TADMS16e).

## Review

By an agent that did not see the work, on Opus at high effort. Bring the Page of tenant A to tenant B: by naming it first, by an old
access, by staff, by the two minutes after a release. A reviewer does not run the full `pnpm verify` (contract section 1).
