Moved to TADU1 (TADMS34) / TADU2 (TADMS35, TADMS36) on 25 December 2026 by the chain session of chain E: a screen must not hold the pull request nine tracks wait for, and TADMS36 needs TADY.

# TADMS35 · Staff screens: tasks and accounts

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1266, Q41.1260, and docs/REQUIREMENTS.md section 23. Print them: `node autobuild/steps/tadm-checks.mjs req Q41.1266 Q41.1260`.

## Outcome

Staff open one list, oldest first, see what to do for which customer at which platform, do it and end it with a note; and find for each
customer every managed account with its state, reason, money and Page.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 8`
- autobuild/SPEC.md, "Screens for later"; `autobuild/designs/vanyre/BRIEF.md` and the mock-ups it names for lists, details and forms
- `docs/BLOCKS.md`, "Add a block"; docs/HOWTO.md on catalogs and browser tests; `e2e/README.md`; builder rule 16 of `autobuild/RULES.md`
- `packages/api-contract-admin/src/contract/advertising/managed.ts` and `packages/server-admin/src/procedures/advertising/managed.ts` (TADMS26, 27)
- `apps/admin/src/routes/plans/` and `apps/admin/src/views/tenants/` as the pattern; staff-only code stays in the four staff packages

## Owns

- `apps/admin/src/routes/advertising/**`, one line each in `apps/admin/src/router.tsx` and `apps/admin/src/views/shell.tsx` (the menu entry), the
  staff catalog `packages/i18n/**` or `apps/admin/src/**/locales/**` where the staff app keeps its texts
- `packages/blocks-staff/src/**` (only when a block is reused by two screens)
- `apps/admin/test/advertising/**`, `e2e/admin/advertising-managed.spec.ts`, `e2e/a11y/admin-advertising.spec.ts`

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
- **Tasks**: filter by who, kind, platform, customer; what to do in one sentence, the platform's link, the name to type with a copy button; end
  with a note, or `allow`/`refuse` where the task asks it, always for the trade or Page the task was opened for (what changed meanwhile is
  said, not overwritten).
- **Accounts**: all customers and platforms, state, reason, since; request, hold, enter, close; Pages; deposits with their state; settings and
  places left (`CONFLICT` on an old version keeps what was typed).
- What moves money or cannot be undone (close, `force`, deposits back, settle, write off, settings `deposits` and `slots`) asks once more and
  names the customer, the platform, the account id and the amount in the question. A button for it is not there without the permission.
- A double click sends once. After a call in doubt the screen shows "nobody knows yet" and offers no second try.

## Done when

- `e2e/admin/advertising-managed.spec.ts`: each kind of task ended; an account from request to closed; an id entered for the wrong customer
  refused; money back asked twice and sent once; a staff member with read only; an old version
- the browser test and `pnpm test:a11y` pass; pictures of every state, desktop and phone, light and dark, are looked at by the builder
  and named in the report (`Pictures:`)
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests apps/admin/test`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS35` exit 0; last, **builder
  only**, `node autobuild/steps/tadm-checks.mjs save TADMS35` (the full `pnpm verify`, contract section 1) ends with exit 0, and the report has its line `Verify: exit 0 in
  <s> s` and the lines `Rule 14:`, `Provides:`, `Pictures:`

## Out of scope

- Invoices (TADMS36). Alert rules (TADMS12b). The screens of TADH, TADO and TADY.

## Review

By an agent that did not see the work, on Opus at high effort. Act as staff with read, manage and money rights. Try to do to customer A what the screen shows for customer B: two tabs, an old list, the back
button. A reviewer runs the browser test and the scan, not the full
`pnpm verify` (contract section 1).

## From steps that were built before

- TADMS26b: `managedSettings.set` of `slots` replaces the whole value, and a platform that is left out goes back to its default numbers, which can be higher: always send all five.
