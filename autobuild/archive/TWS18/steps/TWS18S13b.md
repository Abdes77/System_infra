# TWS18S13b · The browser's part moves into @erp/site

## Outcome

`ticket.ts` lies at packages/site/src/client/ticket.ts, where the spec wants it and the forms of TWS8 will find it. Before the move one open finding is repaired (point 0); apart from that not a line of its behaviour changes.

## Read

- packages/server/src/sites/door/browser/ticket.ts; packages/server/test/sites/door/browser.test.ts lines 1 to 40 and from `describe('the file'`; autobuild/steps/TWS18-verify.md
- what TWS7S09 made: packages/site/src/client/modules.ts, tools/checks/site-script.mjs (its head comment), packages/site/client-packages.json, `isBrowserPlace` and `violations` in packages/site/test/imports.test.ts

## Owns

- packages/site/src/client/ticket.ts, packages/site/test/ticket.test.ts, `altcha-lib` (`catalog:`) in packages/site/package.json, pnpm-lock.yaml by `pnpm install`
- packages/server/src/sites/door/browser/ (goes away); the head comment of packages/server/src/sites/door/index.ts; the import lines of packages/server/test/sites/door/*.test.ts and tools/kpi/sites/kws9*.ts; docs/DECISIONS.md (end)

## Do not change

- Everything else of TWS7. Its reviewed step TWS7S09 was merged by the orchestrating session before this step (PLAN_REVIEW.md, procedure 6); the check `merged` looks for it. When it is missing: `STATUS: BLOCKED`, merge nothing yourself. In the two files of probes (`review*.test.ts`) only an import line changes.

## Interfaces

0. **The open finding of autobuild/reports/TWS18S11b.review.md, "1. SHOULD"**: a `repeat` overwrites the kept ticket of other words, which can then be noted twice. The diff there (the change in `ticket.ts` and its case in browser.test.ts) was tested green; apply it at the present place first, see the case red without the change and green with it, then move. The type of a kept ticket and its rules stay as they are.
1. `git mv`. `@erp/site` may not import the server, so the file declares the types it needs of the door itself (`TicketPlace`); `browser.test.ts` proves by an assignment both ways that they are the door's.
2. `packages/site/test/ticket.test.ts` holds what needs no door, with a made-up `fetch`: one ticket for two touches, the wait of 2.1 s, `for` in the address, a `repeat` sent at once and once only, no ticket and no `crypto.subtle` give `plain`, 23 hours. The cases against the real door stay in `browser.test.ts`, by its relative path. Bundled size at most 3 kB gzip, as before.
3. No line in `MODULES`: the form of TWS8 is the first to start it. The check `site-script` therefore does not see it in a bundle yet; that `altcha-lib` is allowed for exactly this file is TWS7's test.

## Done when

- `node autobuild/steps/tws18-checks.mjs merged TWS7S09`, `ticket`, `scope` and `kept` (same file) exit 0.
- `pnpm test packages/server/test/sites/door`, `pnpm test packages/site/test/imports.test.ts` and `node tools/kpi/sites.mjs --only KWS9 --gate --parts abcd` (a trial) pass.
- `git grep -n 'door/browser' -- packages tools apps` prints nothing.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; the full verify as autobuild/steps/TWS18-verify.md says, its line in the report.
- docs/DECISIONS.md has the line `- TWS18S13b: ticket.ts moved to packages/site/src/client/ with altcha-lib, as TWS18S02 announced.` and one line on the repair of point 0.

## Out of scope

Any other change of behaviour, the forms' script, TWS7's loader.
