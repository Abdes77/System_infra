STATUS: DONE

Verify: exit 0 in 1352 s (1573 test files, 60254 tests)

Built in a lane on top of TADSS05c; the full run is that of the reviewed code in the main checkout.

Size: 937 + 1,565 lines (code + tests), 42 lines of attack cases, 12 lines of docs/DECISIONS.md.

## Done when

All commands ran in the lane's own namespace and database. `tests` below is the command of the plan with the four files.

- `node autobuild/steps/tads-checks.mjs tests …/rows.test.ts …/routes.test.ts …/managed.test.ts …/life.test.ts`: 4 files, 78 tests, exit 0.
- `pnpm test packages/server/test/advertising`: 16 files, 424 tests, exit 0.
- `node autobuild/steps/phases.mjs`: typecheck, lint and check each exit 0. `free`, `scope`, `contract`, `attacks --complete` and
  `attacks --step TADSS11a` (9 asked for): exit 0.
- `active` without an `external_id`: refused for a new row (`managed.test.ts`, "required externalId") and for a change of status (`life.test.ts`).
- two spellings of one identity, LinkedIn and TikTok: one tenant gets it; a second account of that tenant with the other spelling keeps
  it; given back at the end of the last, free after 2 minutes (`routes.test.ts`, "two spellings of one identity").
- `closed_at` from the caller's `now` at every closing, null at every other status; `advertising.account.changed` once for a row registered
  `active`, for an activation and for a closing (`managed.test.ts`, `life.test.ts`).
- `routes.test.ts`, claims: 50 rounds of two tenants at once, one holder and one row each; a commit that throws: released, refused to another
  tenant at 0 and 119 s, free at 121 s; ours before: it stays, with the account id of the tenant's row; A1-10 in both orders (in
  `managed.test.ts`); `tidyRoutes` beside a new claim; A1-11 (a stop is a seam that never answers, so the clean-up does not run either).
- the fault seam after the commit, and with the read after it failing (A1-12): row and route stay, another tenant is refused.
- `tidyRoutes`: an open account gets its routes back, or is in `lost`; neither the `page` of a managed account nor anything of an account in
  `lost_access` is claimed or named; wrong account ids are put right after the hour (A1-9); the clearing after 100 days.
- `releaseRoutes`: connected closed; A1-13 (reconnect, and a second account taking the Page); managed closed, before and after `tidyRoutes`
  (A1-14); the tenant's own closed managed account connected and closed again; the Page while a second account uses it; the Page last.
- `managed.test.ts`: every refusal; an id given, given again, twice at once, with other values, none.
- `life.test.ts`: all 16 pairs of statuses; two errors 9, 10 and 11 minutes apart. `rows.test.ts`: tenant B reads and locks none.
- Do the tests bite: ten faults were planted one at a time (a plain read after the throw, a release without asking the rows, no hour in
  `tidyRoutes`, and so on). Nine were caught at once; the tenth (`routeClaims` without the account id) was not, so a test was added
  ("leaves the Page to another account whose claim came before"), and it is caught now.

Rule 14: nothing generic is built here, so nothing was searched for outside; used: `commitChange`, the functions of 4119 through `platformApi`, `lockSettings`, `budgetRow`, `checkedMinor`, `isCurrency` and `isTimeZone` of `@erp/money`, `scrubError`, the pattern of `schedule/calendly.ts`, and the helpers of `test/advertising/limits/setup.ts`. No package, no copied file.

Provides: below `packages/server/src/advertising/accounts/`:
- `rows.ts`: `AdsAccountRow`, `AccountStatus`, `readAccount(db, id)`, `readAccounts(db, { closed? })` (open ones; `closed: true`: all), `lockAccounts(tx, ids)`,
  `lockAccount(tx, id)` (throws `not_found`), `accountsIn(tx)` (all), `ACCOUNT_COLUMNS` with `toAccount(row)`, `isAccountId(id)`,
  `commitUnless(db, change)` with `NoChange(value)`: a `commitChange` whose `apply` may find that there is nothing to write.
- `routes.ts`: `withRoute(db, { platform, kind: 'account', externalId, accountId }, commit)`, for a Page `{ …, kind: 'page', namedAs }`;
  `AccountInUse` (`code` `CONFLICT`, `reason` `account_in_use`); `NamedAs = (platform, id) => readonly string[]`; `routeText(kind, { platform, externalId,
  namedAs })`; `checkAccountId(platform, externalId)`; `routeClaims(db, accountId): Promise<RouteClaim[]>`; `releaseRoutes(db, { accountId, claims, now,
  namedAs })`; `tidyRoutes(db, { now, namedAs }): Promise<{ lost: string[] }>`; `routeSeam.at` (test seam: `claimed`, `committed`, `reading`).
- `managed.ts`: `registerManagedAccount(db, actor, ManagedAccountInput): Promise<AdsAccountRow>`.
- `life.ts`: `ACCOUNT_LIFE`, `AccountLifeError`, `setAccountStatus(tx, { accountId, to, needs?, by, now }): Promise<AccountMove | null>` (`{ before, after, by }`; `by` is
  `tenant`, `staff` or `platform`), `setManagedFacts(tx, { accountId, identityId?, usable?, payable?, openedAt?, now })`, `accountEvent(row)`,
  `accountAudit(move)`, `needsExternalId(status, externalId)`, `noteAccessError(db, actor, { accountId, class, now })`, `noteAccessWorked(db, actor, { accountId, now })`.
- `test/advertising/support.ts`: `tenant`, `putAccount` (with its routes), `externalId`, `claim`, `routeOf`, `routesBack`, `eventsOf`, `gate`, `purgeAll`.

For the next steps:
- Every `commit` given to `withRoute` takes `lockSettings` first (11b, 11c): only then does the clean-up wait for a commit whose connection broke.
- TADSS11b: call `checkAccountId` on an id a person typed, and write the id the platform answered. TADSS10b or 14: after an answer that worked call
  `noteAccessWorked`; it only reads when there is nothing to clear.
- TADSS11c: for a changed identity read `routeClaims` before, and after the commit call `releaseRoutes` with them while the account is open: only the old
  Page goes.
- TADI and TADM look a route of the kinds `account` and `page` up with `routeText`; `tidyRoutes` and `releaseRoutes` leave `form`, `hook` and `target` alone.
- TADM: (1) a Page claimed for a managed account whose row does not name the identity within an hour is let go by the next `tidyRoutes`; so
  `setManagedFacts` with `identityId` follows soon. (2) **No function gives an id to a row registered as `requested` without one**, because the brief
  lists none: such a row can only be closed. Register once the platform has given the id, or ask for that function.
- `tidyRoutes` also names an account in `lost` when the other tenant gave the route back less than 2 minutes ago; the next day it has it back.

Deviations: these points; the reasons stand in docs/DECISIONS.md.
- `releaseRoutes` also takes `namedAs` (the brief's signature leaves it out): it must know whether another account uses the Page.
- `noteAccessWorked` is a function of its own; it does not make an account active whose route another tenant holds.
- An account id in another spelling (hyphens, spaces, a leading zero, `act_`) is refused before a claim.
- The rows are read after a throw under the tenant's lock, not with a plain read.
- Three new attack cases for the holes found while building: A1-24, A1-25 and A1-26 in `attacks/routes.json`, with their lines in `cases.test.ts`.

Faults found in TADSS12a or TADSS05c: none.

Skipped: nothing but the full run named at the top; the step needs no account or key and has no screen.
