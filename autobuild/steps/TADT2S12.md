# TADT2S12 · Accounts and identities

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). Read "TADT2: names
  that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1505, Q41.1506, Q41.1578, Q41.1582. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1505 Q41.1506 Q41.1578
  Q41.1582`.

## Outcome

A TikTok account and a TikTok identity belong to one tenant. A connected tenant picks from its own list; a managed one uses the one id staff entered
and TADM proved. Nobody learns of another's.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5.7 5.13 7` (the contract file: short names, gate, rules, what the plan settled)
- `packages/server/test/advertising/platforms/tiktok/speaker-manager.ts` (TADT2S13);
  `packages/server/src/advertising/accounts/{discover,connect,identity,disconnect}.ts` (TADSS11c: `setIdentity`, and that an identity under our own
  Business Center is neither listed nor taken), `packages/server/src/advertising/managed/` (creating, the Page, its proof, as merged); where the route
  `page` is claimed; `namedAs` and `identityRefusal` in `packages/server/src/advertising/binding.ts`
- `packages/server/test/advertising/platforms/tiktok/attacks/identities.json`; `packages/ads-wire-tiktok/src/identities.ts` (`readIdentity`: not
  exported by the package, so its form is written once more here); `packages/server/test/advertising/platforms/shared/cases/`

## Owns

- `packages/server/src/advertising/platforms/tiktok/{identity,index}.ts`
- `packages/server/test/advertising/platforms/tiktok/{accounts,identities,managed}.test.ts`
- `packages/server/test/isolation-inputs/` (a file `advertising-tadt2.ts`, when the isolation suite asks for it)

## Do not change

- `accounts/**`, `managed/**`, `transport/**`: this step adds no procedure and no line there; a gap is `STATUS: BLOCKED` with the exact need
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- The text of an identity is `<type>:<id>` or `BC_AUTH_TT:<id>:<bc>`; anything else is refused. `namedAs(text)` gives `[<id>]`, the bare id.
  `identityRefusal` (asked by the core with origin, parent and our manager's id) answers `identity_not_supported` or null, pure:
  | Account | Allowed | Refused |
  | --- | --- | --- |
  | managed | `BC_AUTH_TT:<id>:<our BC>`, where our BC is the row's `parentExternalId` | everything else, `TT_USER` among it |
  | connected | `TT_USER:<id>`; `BC_AUTH_TT:<id>:<bc>` with `bc` = the row's own `parentExternalId` | `CUSTOMIZED_USER`; another BC; **any** `BC_AUTH_TT` of our BC, also when the row's parent is our BC |
- `accounts.discover` shows none of the refused ones, and stores none. The route `page` is claimed with the bare id (Q41.1519 point 10): `TT_USER:x`
  of one tenant and `BC_AUTH_TT:x:…` of another collide: `account_in_use`, and the answer names nobody.
- **A managed account never asks for a list** (contract section 4, isolation 1 and 2). A test counts the requests of a managed run: none to
  `/identity/get/` through `sendWire` or `sendDiscovery`; through `sendManager` only TADM's, and what it keeps is a yes or a no.
- **A "no" of TADM's identity check means "not linked, or not usable now"**: TikTok leaves out linked accounts that are private or lost a permission.
  Every text and need of ours says both, never "not linked" alone. The need to link the TikTok
  account is one the customer acts on: it carries a name and the address of TikTok's page where it is done, and the report says both under
  `For the screens:`. The core reads it by `linkedIdentity(db, accountId)` (TADMS16a).
- Without a proof that is not older than 180 days (TADM) the account is not opened and no ad is made; a proof that ends while a create waits: the
  create waits.
- Accounts (Q41.1505), with the real wire: all pages, an empty page with a cursor, an account outside every Business Center (`signedInAccounts`),
  closed and suspended (`not_usable`), held by another tenant (`account_in_use`), the stored id is the platform's own answer.
- Managed creation (Q41.1506, Q41.1582 point 5): `trade` is TikTok's industry number from TADM's `tiktokTrades`, else no request; `usable: false`
  until TikTok approved the account; France, Brazil, Mexico, China and Hong Kong are refused by the wire: `not_possible`; the currency is the BC's.

## Done when

- `cases --step TADT2S12` passes: every case of `attacks/identities.json`, the ten of Q41.1578 point 6 among them
- `accounts.test.ts`: the shared cases of Q41.1505 for this platform; `managed.test.ts`: those of Q41.1506; both by the procedures and jobs, never
  past them
- `identities.test.ts`: the table above for generated texts (a part too many, spaces, another case of letters, a colon in the id): refused, stored
  nowhere
- for every request of these runs both `checkAccount` and `staysInAccount` say yes, and with T2's id no
- no answer, log line, task, event or audit row holds an id or a name of another tenant's TikTok account (the test looks for T2's ids in everything
  T1's run wrote)
- K1 passes
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests
  packages/server/test/advertising/platforms/tiktok/accounts.test.ts packages/server/test/advertising/platforms/tiktok/identities.test.ts
  packages/server/test/advertising/platforms/tiktok/managed.test.ts`, `node autobuild/steps/tadt2-checks.mjs cases --step TADT2S12`, `node
  autobuild/steps/tadt2-checks.mjs proof K1`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S12` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S12` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Rule 14:`, `Provides:`

## Out of scope

- TADM's comparison of the one id (its TADMS16a, TADMS17); settling a wrong claim (staff).

## Review

By an agent that did not see the work, on Opus at high effort. An agency's sign-in lists six TikTok accounts of three customers. Play the three
customers. Then look for any place where a managed run could learn that a TikTok account exists. A reviewer does not run the full `pnpm verify`
(contract section 1).
