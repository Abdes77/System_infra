STATUS: DONE

# TUI19S14b: payment alerts to the end (attempt 2)

Attempt 1 built the pages; the gate refused it because the staff journey took 57.1 s of its 52. This attempt kept that work, found where the journey only waited, and ran everything again. Nothing was skipped, retried or loosened, and no limit was raised.

Verify: exit 0

One full run, 3194 s, begun after the last code change on a new `erp_test`, nothing beside it: 2635 test files and 114664 tests passed.

## Done when

1. **The full verify was run as the gate note says.** Line above; log `.tmp/TUI19S14b-verify.log`.
2. **Component tests on planted rows.** `pnpm test --project browser` with the files of the gate and `apps/admin/test/alerts-real-client.test.tsx`: 6 files, 155 tests passed.
   - `billing-alert.test.tsx`: the four rules with each state and reason, open and closed; unknown state, kind and reason; `none`; the links; "at Stripe by hand" on every cancelled duplicate, open or closed, with an invoice or not.
   - `alerts.test.tsx`: an unknown rule with the server's title and text, its code and its params, open and closed; the tabs, in the address and by keyboard.
3. **Closing with a note: the contract is NOT in the tree.** `packages/api-contract-admin/src` has no `alerts.resolve`, `resolvable` or `closedBy`. As the brief says: no button, no cast, no copy of the contract, and neither field is read. A test proves that only "Acknowledge" is offered, also on a row that says `resolvable: true`. `not_cancelled_yet` and `failed` say why nobody can close them.
4. **The count in the menu.** Tests: 3 and 1 ("Alerts, 3 open"), 0, a failed read, a role without `fleet.read` (no call), 60 s, no reading in a hidden window, nothing waits for it. `shell.test.tsx` passes unchanged. One expectation changed in `apps/admin/test/tenants-health.test.tsx`: one reading of `fleet.overview` (was 0) when the code of the figures cannot be loaded, because the menu now makes it.
5. **The staff journey stays within 52 s.** The gate's own command on a fresh database, twice, straight after the full verify: 37.8 and 37.9 s, "12 states scanned". Before that 41.9, 40.7 and 36.1 s. It left no alert and no upgrade in `erp_e2e`.
6. **The pictures of `alerts`** were taken in attempt 1 after its last change to the page and looked at again now: no cut text, no sideways scrolling; "Alerts, 1 open" stands in the menu. Since then only a comment of the page's code and two catalog keys (same text) changed, so they were not taken again.

Other checks: `views`: "1 views get everything by props". `lazy alerts`: "1 marks outside the first load". `--only typecheck`, `--only lint`, `--only check`: exit 0. No `fc.assert` floats (the two lines without `await` are text inside the test of that rule).

## The browser time

The journey without this attempt's repair took 57.1 s at the gate, then 49.2, 44.7, 47.4 and 55.6 s on the same container: the machine's speed changes that much. I did not measure the tree without this step, so I cannot say what share, if any, the step added. A record of every browser action showed two waits that prove nothing:

- **The server's work on an upgrade in waves** was a new process that needed about 3 s to load while the page stood still. `tools/e2e/rollout-tick.ts -` now loads beside the change sets and gets its id on stdin. It refuses every database but `erp_e2e` before it loads anything (new test in `tools/test/rollout-tick.test.ts`).
- **Axe put its results together in a second, empty page** at each of the 24 readings, which only frames from other sites need. `e2e/care-pages.ts` now runs it in one go on a page without frames. A page with a frame, or with a serious or critical finding, is read by `findings` of `e2e/a11y/scan.ts`, which is unchanged.

Is it as strict?
- Both ways in the same reading, on all 24 readings: rules and nodes that passed, failed, stayed undecided or did not apply were the same, 24 of 24.
- Planted low contrast (taken out again): red at the 7 readings that had it, with the words of `scan.ts`.
- A wrong id for the upgrade (taken out again): the journey fails with the process's own words.

## Every form of this step

The step has no form: closing with a note is not in the tree. The two actions, "Acknowledge" (`{ id }`) and "Run the check" (no input), are proven on the real client with `fetch` faked in `alerts-real-client.test.tsx`, and send once for two fast clicks. The filters send only what is chosen. Nothing is kept on the client but the query cache and the address.

Binding points of S02a's review: 1, the page is a `StaffPage`; 3, there is no `FormDrawer`; 4, the question uses `ConfirmCare`, with a test for two clicks in one turn.

Nothing was copied from elsewhere and no package was added.

## Closing block

Deviations:
- The alerts keep the server's order (severity, then the latest seen), not newest first over all: sorting what is loaded would put rows between those already read at "Load more".
- Three tabs, "Open", "Closed" and "All": "All" was there and links hold it.
- The staff audit log has no page in the console, so the way to it is a sentence with the entry to look for (`alert:<id>`), no link. A signup has no page either: its id can be copied.
- Changed outside "Owns", because the step needed it: `e2e/care-pages.ts`, `e2e/a11y/staff-care.spec.ts`, `tools/e2e/rollout-tick.ts` and its test (browser time); `views/care/figures/figures.tsx` (shares the answer of the count); the catalog keys `alerts.check.askText` and `changeSets.one.askText` are called `askAbout`, because `packages/server/test/ai/model-callers.test.ts` takes `askText` for a call of the AI model.

Plan changes needed: none

Browser seconds: 38 (at most 52)

For the chain session:
- "Close with a note", `resolvable` and `closedBy` are still to be built once TUI08 is in the tree (`autobuild/FINDINGS.md`, TUI19-10b-1). The words per reason follow TUI08's runbook as it stood on its branch on 25 December: compare them again at that merge.
- The staff journey has about 10 s of room more than before for the steps after this one.

Skipped: none
