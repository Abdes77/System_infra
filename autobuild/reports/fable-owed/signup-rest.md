# signup-rest: independent review (second look)

The number in square brackets is the row's line in `autobuild/FABLE_OWED.md` of main 2efc83bb8. Findings that are
still open carry no steps here (order 685); chain E's chain session has them.


The three parts of sign-up that the review of billing left unread, read as the code stands in main `2efc83bb8`, with the contract
clauses and design sections they cite and their tests. Done on Fable; the first review ran on Opus. Nothing was repaired.

## Verdict per row

The three names stand for the rows of TUI08 "TUI08S14 (page)", "trial limits" and "sign-in at signup".

- [offer-page] The page of an offer and the code step; what sign-out and a refused session drop: **finding SR-1**, **finding SR-2**,
  and two tests that stay green over a planted fault (SR-4, SR-5). Everything else that was tried holds: nobody sees or finishes
  another person's sign-up, the emailed code cannot be guessed, used twice or sent to anybody but the person who asked.
- [trial-limits] Staff procedures for trials, plans and overrides, migration 5984 and its repair command: **finding SR-3**; the
  rest is sound (permissions, typed storage, retiring a plan in use, one trial per address, the repair command on right rows, run
  twice, stopped half-way).
- [signup-signin] The second step and the sign-in rules at `/signup` and `/signup/done`, and a proven address in every session:
  **sound**. No way was found to a working session without what the deployment or the workspace asks for, nor to a prospect's
  offer or a private plan with an address that was not proven.

## Open findings

| id | area | severity | how |
| --- | --- | --- | --- |
| SR-1 | sessions | medium | reproduced |
| SR-2 | sign-up | low | reproduced |
| SR-3 | staff procedures for plans | low | reproduced |
| SR-4 | a test of the emailed code | low | planted fault stayed green |
| SR-5 | a test of the sign-up pages | low | planted fault stayed green |

None is high. None was in `autobuild/FINDINGS.md` or `docs/THREAT_MODEL.md`.

## What was read

- `apps/client/src/views/signup/`: `signup.tsx`, `trial-code.tsx`, `account-form.tsx`, `signed-in-as.tsx`, `done.tsx`, `asked.ts`,
  `who.ts`, `rules.ts`, `restored.ts`, `offer-terms.tsx`; `apps/client/src/views/root.tsx`, `api.ts`, `outgoing.ts`, `next-path.ts`,
  `host.ts` (the hand-off address).
- `packages/server/src/auth/signup-code.ts`, `procedures/signup.ts`, `middleware/client-ip.ts`, `middleware/session.ts`,
  `middleware/rpc.ts`, `middleware/build-check.ts`, `auth/instance.ts` (the library's settings), `auth/allow-list.ts`,
  `auth/signin-providers.ts`, `auth/signin-hooks.ts` (the hooks of a new person and account), `auth/handoff.ts`, `auth/index.ts`
  (making a person), `sso/identity.ts`, `sso/issuer.ts`, `billing/sale.ts`, `provision.ts` (in parts), the library's linking rule.
- `packages/api-contract/src/contract/signup.ts`, `packages/api-contract-admin/src/contract.ts` (overrides, plans, trials),
  `roles.ts`.
- `packages/server-admin/src/procedures/trials.ts`, `plans.ts`, `overrides.ts`, `tenants.ts` (making a workspace for an owner).
- `packages/db/src/repair-5984.ts`; migrations `5984`, `5986`, and of `0642` and `0643` the offer and trial functions.
- `docs/design/part-06.md` 2.15 and 4.3 (in parts); the tests of all of the above.

## What was run

- The repository's tests, named files only: server sign-up (4 files, 51 tests), staff trials, plans, overrides and stage (4 files,
  77 tests), the repair command (1 file, 9 tests), the sign-up pages (4 files, 199 tests), sign-out and second factor (2 files).
- Throw-away tests: 3 files, 11 tests (staff procedures, the sign-up pages, the server), removed afterwards.
- Planted faults, in TypeScript only, each restored: **41; 39 turned a test red, 2 stayed green** (SR-4, SR-5).
  Server sign-up 9 (8 red), staff procedures and the repair command 17 (17 red), sign-up pages and client 15 (14 red).
- No database function, table or role was changed; no network, no hosted database.

## Not looked at

- Stripe itself and its payment pages; `billing.close` and the billing events (under repair elsewhere).
- The database functions of offers and trials: read, not attacked by changing them.
- Google and Microsoft sign-in, single sign-on and directory sync: read for the proven address only, not run.
- The redeem route of the hand-off: read, not run.
- The browser suites and the admin app's pages for plans, trials and overrides.
- Two saves of one plan or offer at the same moment: read, not raced (`lock-order`, `row-version` tests not run).
- The repair command against a hosted database or a real standby.
