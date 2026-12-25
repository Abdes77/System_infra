STATUS: DONE

# TWS18S13b: the browser part moves into @erp/site

`ticket.ts` lies at `packages/site/src/client/ticket.ts`. The open finding 1 of TWS18S11b.review.md was repaired at the old place first; apart from that no line of its behaviour changed (the move adds its own `TicketPlace` and a changed head comment).

Attempt 2: the gate of attempt 1 failed only because no report quoted the line of the full verify. The code is unchanged since that run.

## Full verify

Verify: exit 0 in 1615 s

Record: `autobuild/reports/TWS18S13b.verify.json` (tree `10b5176885b992c3f1b64dc6e026812e2d3a5c85`, 63,961 passed, 0 failed, tree unchanged while it ran). The run is the one of attempt 1 and was not repeated: the tree of the content outside `autobuild/` and `docs/`, computed again in this attempt after all other checks, is the same hash. It ran `node autobuild/steps/tws18-checks.mjs verify TWS18S13b`; its log ends `Test Files 1636 passed | 26 skipped`, `verify: ok in 1615.1 s`.

## Point 0, red and green

In this attempt, with the repair taken out of the moved file for one run and put back, `pnpm test packages/server/test/sites/door/browser.test.ts`:

- without it: 1 failed, 27 passed; `a repeat of the first words leaves the ticket of other words sent meanwhile alone`, expected `['one','two']`, received `['one','two','two']`
- with it: 28 passed

The attempt 1 work applied the diff of the finding at the old place and then moved the file.

## Done when

| Item | Command | Output |
| --- | --- | --- |
| merged | `node autobuild/steps/tws18-checks.mjs merged TWS7S09` | exit 0, `tws18-checks merged: ok` |
| ticket | `... tws18-checks.mjs ticket` | exit 0, `ticket.test.ts` 7 passed, `tws18-checks ticket: ok` |
| scope | `... tws18-checks.mjs scope` | exit 0, `tws18-checks scope: ok` |
| kept | `... tws18-checks.mjs kept` | exit 0, `tws18-checks kept: ok` |
| door tests | `pnpm test packages/server/test/sites/door` | exit 0, 10 files, 180 passed (with the 3 kB gzip case and the two-way assignment of `TicketPlace`) |
| imports | `pnpm test packages/site/test/imports.test.ts` | exit 0, 59 passed |
| KWS9 trial | `node tools/kpi/sites.mjs --only KWS9 --gate --parts abcd` | exit 0, `KWS9, a trial, nothing recorded: passed`; (a) 0 of 10000 stored, (d) done or noted twice 0 of 5000 |
| old path gone | `git grep -n 'door/browser' -- packages tools apps` | prints nothing |
| parts of verify | `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | each exit 0 (lint: warnings and infos only; check: `check ok`, with `site-script`, `licences`, `pins`) |
| DECISIONS | end of `docs/DECISIONS.md` | the line `- TWS18S13b: ticket.ts moved to packages/site/src/client/ with altcha-lib, as TWS18S02 announced.` and one line on the repair of point 0 |

## Notes

- Rule 14: no search; the step moves existing code, and `altcha-lib` was already a dependency (catalog).
- UI deferred: nothing.
- `docs/HOWTO.md` (the line on forms and the script) and `docs/BUILD_REPORT.md` (the first build's section) still name the old place. They are outside this step's Owns; the `docs` check of `tws18-checks.mjs` (TWS18S15) already asks for both to change.

Deviations: none.

Skipped: none.
