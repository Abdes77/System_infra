Moved to TADU1 (TADMS34) / TADU2 (TADMS35, TADMS36) on 25 December 2026 by the chain session of chain E: a screen must not hold the pull request nine tracks wait for, and TADMS36 needs TADY.

# TADMS34 · Screen: we need something

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1265, Q41.1215, Q41.1232, and docs/REQUIREMENTS.md section 23. Print them: `node autobuild/steps/tadm-checks.mjs req Q41.1265 Q41.1215 Q41.1232`.

## Outcome

An admin of a customer sees the one thing we need next for the advertising accounts, does it in a minute, and is told what happens
after; when nothing is needed, the screen says so and shows how far each platform is.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 8`
- autobuild/SPEC.md, "Screens for later"; `autobuild/designs/vanyre/BRIEF.md` and the mock-ups it names for lists, details and forms
- `docs/BLOCKS.md`, "Add a block"; docs/HOWTO.md on catalogs and browser tests; `e2e/README.md`; builder rule 16 of `autobuild/RULES.md`
- `packages/api-contract/src/contract/advertising/managed.ts` (TADMS11b), the identity procedure and `advertising.status` as TADS and TADMS16a
  left them; `packages/server/src/advertising/managed/{tasks,members}.ts`
- `apps/client/src/views/settings/` as the pattern

## Owns

- `packages/blocks/src/blocks/advertising/**`, one line each in `packages/blocks/src/{standard,index}.ts`, or `apps/client/src/views/advertising/**`
  with one line in `apps/client/src/router.tsx`: where TADS or TADA already put advertising screens, there
- `packages/i18n/**` (added texts), `docs/BLOCKS.md` (added section)
- `e2e/advertising-need.spec.ts`, `e2e/a11y/advertising-need.spec.ts`, `packages/blocks/test/advertising/**`, `apps/client/test/**` (new files)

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
- **One thing at a time**, the oldest open task for the tenant first: complete your data (already filled in as far as known, each value
  with its source; the five address members are sent together); choose your Page; accept our request; link your TikTok account. The last
  two are steps at the platform: a link, what to press there, and "I have done it", which asks for a look and promises no time.
- A value that Google can never change (zone, currency) is said so before it is saved. `laterOnly` is said in plain words.
- Only an admin can act; another member with the read right sees the state and who can act. Never a trade number, a staff note, or
  anything about another customer.
- The names of missing members are those of `members.ts`; every one has a label, tested against the list.

## Done when

- `e2e/advertising-need.spec.ts` with the simulated platforms: each of the four needs, from the task to its end; nothing needed; a member who
  may not act; the feature off; a refused value next to its field
- the browser test and `pnpm test:a11y` pass; pictures of every state, desktop and phone, light and dark, are looked at by the builder
  and named in the report (`Pictures:`)
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests packages/blocks/test/advertising apps/client/test`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS34` exit 0; last, **builder
  only**, `node autobuild/steps/tadm-checks.mjs save TADMS34` (the full `pnpm verify`, contract section 1) ends with exit 0, and the report has its line `Verify: exit 0 in
  <s> s` and the lines `Rule 14:`, `Provides:`, `Pictures:`

## Out of scope

- The advertising overview, budget and stop switch (TADS, TADA); paying (TADY). Sending the customer a message.

## Review

By an agent that did not see the work, on Opus at high effort. Use it as an admin, as a member without the right and as an admin of another tenant, on a phone width, with the keyboard only. A reviewer runs the browser test and the scan, not the full
`pnpm verify` (contract section 1).

## From steps that were built before

- TADMS11b: an entry of `admins` is a name and never an address; `''` is an admin without a name, and the screen says so. `currency` in `fixedForever` comes as its code alone: its label is a text of this screen.
