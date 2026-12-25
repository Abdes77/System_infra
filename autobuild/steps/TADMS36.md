Moved to TADU1 (TADMS34) / TADU2 (TADMS35, TADMS36) on 25 December 2026 by the chain session of chain E: a screen must not hold the pull request nine tracks wait for, and TADMS36 needs TADY.

# TADMS36 · Staff screen: the platforms' invoices

- Mark: after TADS, TADY. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1262, and docs/REQUIREMENTS.md section 23. Print them: `node autobuild/steps/tadm-checks.mjs req Q41.1262`.

## Outcome

Staff put in a platform's invoice line by line, and see at once which accounts differ from our books and which are missing.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 8`
- autobuild/SPEC.md, "Screens for later"; `autobuild/designs/vanyre/BRIEF.md` and the mock-ups it names for lists, details and forms
- `docs/BLOCKS.md`, "Add a block"; docs/HOWTO.md on catalogs and browser tests; `e2e/README.md`; builder rule 16 of `autobuild/RULES.md`
- `packages/api-contract-admin/src/contract/advertising/managed.ts`, the `invoices` procedures (TADMS25); TADY's staff screens for money, if it
  built any: this one stands beside them
- the screens of TADMS35

## Owns

- `apps/admin/src/routes/advertising/**`, one line in `apps/admin/src/router.tsx`, the staff catalog where TADMS35 put its texts
- `apps/admin/test/advertising/**`, `e2e/admin/advertising-invoices.spec.ts`, `e2e/a11y/admin-advertising.spec.ts`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; the shared shell (frame, navigation, Today page:
  track TUI01; what is needed there goes on a line `For TUI01:` in the report); any procedure, contract or rule of an earlier step:
  a screen that needs one says so and stops; what "Owns" does not name, unless it had to change and the report says so
  (`Also changed:`).

## Interfaces and what is settled

- Builder rule 16 of `autobuild/RULES.md` holds in full: the design is `autobuild/designs/vanyre/` (its brief first), built from the parts
  of `@erp/ui`, existing blocks and tokens, nothing invented for this screen. Look first for a list, form, dialog and empty state that
  the app already has, and name what you used in `Rule 14:`.
- Data only through the hooks of `@erp/blocks` on the client side, or the way the staff app already reads its procedures. Never a second
  fetch layer. The screen is behind the feature key of its procedures; a hidden button is comfort, the server decides.
- Texts from the catalog in every language the app has, `start/end`, colours from tokens, amounts and times through the app's own
  formatters, in the zone the row names. A platform's raw message is never shown.
- Loading, empty, error, no-permission and feature-off states; phone width; keyboard; screen reader; right to left; light and dark.
- Platform and month first; then a row per account with the amount without and with tax, typed in the currency's own decimals and sent in
  minor units; the difference and the missing accounts below, each with the customer's name.
- Changing a line that was compared before asks once more. Read rights see everything and change nothing.

## Done when

- `e2e/admin/advertising-invoices.spec.ts`: a month that fits; one that differs; an account of nobody; a currency without decimals; an amount
  with too many decimals refused; read only
- the browser test and `pnpm test:a11y` pass; pictures of every state, desktop and phone, light and dark, are looked at by the builder
  and named in the report (`Pictures:`)
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tady`, `node autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests apps/admin/test`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS36` exit 0; last, **builder
  only**, `node autobuild/steps/tadm-checks.mjs save TADMS36` (the full `pnpm verify`, contract section 1) ends with exit 0, and the report has its line `Verify: exit 0 in
  <s> s` and the lines `Rule 14:`, `Provides:`, `Pictures:`

## Out of scope

- Reading an invoice from a file. Charging a customer (TADY).

## Review

By an agent that did not see the work, on Opus at high effort. Type amounts as people do (comma, point, spaces, a pasted total) and compare what is stored to the last unit. A reviewer runs the browser test and the scan, not the full
`pnpm verify` (contract section 1).
