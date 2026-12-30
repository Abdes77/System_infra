# TUI08S12b · Customer: the read-only banner says why the workspace is read-only

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Depends on: TUI08S12.
Requirements: QU08.10, QU08.15, QU08.16, QU08.17. The checks of the gate, each under ten minutes: `pnpm test --project browser apps/client`; `pnpm test --project browser apps/client/test/read-only-banner.test.tsx`; `pnpm test packages/i18n`; `pnpm bundle:report`; `pnpm test:e2e e2e/nonpayment.spec.ts`.

## Gate note

The gate does not run `pnpm verify` (`autobuild/CHAIN_C.md`, difference 8). It runs this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and looks for the report line. You run the full verify **once**,
when the step's own tests pass; it takes up to 50 minutes on a loaded machine (baseline 3,119 s, `autobuild/specs/TUI08/facts/baseline.md`):

1. `pg_ctlcluster 16 main start; mkdir -p .tmp && rm -f .tmp/TUI08S12b-verify.log && setsid nohup bash -c 's=$(date +%s); pnpm verify > .tmp/TUI08S12b-verify.log 2>&1; c=$?; echo "exit $c in $(( $(date +%s) - s )) s" >> .tmp/TUI08S12b-verify.log' >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s`: `for i in $(seq 1 17); do tail -n 1 .tmp/TUI08S12b-verify.log | grep -qE '^exit [0-9]+ in [0-9]+ s$' && break; sleep 30; done; tail -n 1 .tmp/TUI08S12b-verify.log`
3. `exit 0`: the line `Verify: exit 0 in <n> s`. **One other line is accepted**, when the tests ran to their end and every failed case is a time limit of the test runner, in a file that neither this step nor anything it changed touches, and each such file passes 3 of 3 alone (`pnpm test <file>`):
   `Verify: exit 1, time limits under load only: <files, separated by commas>`, with one line in `docs/DECISIONS.md` that names TUI08S12b and the files.
   One addition is allowed, for `packages/ads-wire-tiktok/test/harden/files.test.ts` alone and only when the failing expectation there is the duration ("less than a second") and nothing else: `; files.test.ts: its own time bound of 1 s` at the end of that same line (`none` for the files when it is the only red).
   Any other file or red assertion: repair what this step caused, prove it with the narrow tests, run the verify again; what it did not cause is `STATUS: BLOCKED` with the proof.

**The reviewer** confirms that line from `.tmp/TUI08S12b-verify.log`. A reviewer who changed code runs the full verify the same way (`.tmp/TUI08S12b-review-verify.log`) and writes the `Verify:` line into the review report, where the gate looks for it; one who changed nothing does not repeat it.

**On this machine:** one run at a time of whatever uses the databases, the ports or a browser (tests of `packages/server*` and `packages/db`, `pnpm verify`, `kpi:*`, `pnpm test:e2e`), and never `--only check` or `bundle:report` beside a browser run. While the verify runs, write the report; start nothing heavy.

**The report ends with a fixed block; later steps read only this.** `## Closing block`, then one line each: `Verify: ...` · `Browser time added: <n> s` (as the gate's check prints it) or `none` · `States: <screen>: loading=<test name>; empty=...; error=...; no permission=...; read-only=...` per screen · `Keyboard: <test name>` · `Deviations: ...` · `Plan changes needed: ...` · `For the chain session: ...` (each `none` when there is nothing).

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, no `playwright install`, no other agent, every server you start is stopped. No limit raised, nothing skipped, retried or loosened. A server procedure proven missing: `STATUS: BLOCKED` with the proof, not built. Each default you take: one line in
`docs/DECISIONS.md`. Every `fc.assert` is awaited or returned (with fast-check 5 a floating one cannot fail); the reviewer greps for a floating one, and in `e2e/` for a `page.`, `locator.` or `expect(locator)` without `await`. Where a page shows success after a call, one test fakes the link under the real client (spec section with the rule for every step). Report: `autobuild/reports/TUI08S12b.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`.

## Outcome

A customer whose trial ended without a card is told that, and never reads "The last payment failed". Ordered by the chain session on 24 December 2026; the banner is of T01A, long closed.

## Read

- apps/client/src/views/billing/{read-only-banner,trial,billing,billing-alert}.tsx, apps/client/src/views/root.tsx (the toast), apps/client/test/read-only-banner.test.tsx, `billing.readOnly` and `billing.trial` in en.json
- packages/db/migrations/platform/0641_billing_state.sql (which state comes from what), packages/api-contract/src/contract/billing.ts, me.ts

## Owns

- apps/client/src/views/billing/read-only-banner.tsx and a small file beside it for the reason; the toast in apps/client/src/views/root.tsx; apps/client/test/read-only-banner.test.tsx; `billing.readOnly` in the catalog
- docs/DECISIONS.md: lines `- TUI08S12b: ...` at the end; packages/i18n/locales/ar-XB.json only through `pnpm i18n:test-language`

## Do not change

- `apps/client/src/views/shell.tsx`, the alert (it is shown only when a payment is overdue), `packages/` but the catalog, `e2e/`. The server tells the reason already: no field is added.

## Interfaces

- The reason comes from `billing.status`, which the banner reads today. `trial_ended`: `trialEndsAt` set and `pastDueSince` null. `payment_failed`: `pastDueSince` set. `unknown`: the status is still loading, failed, or holds neither (an older server). Use `trialOf` of trial.tsx where it fits; one function decides, and the banner and the toast use the same one.
- `trial_ended`: a title and a text of its own: the trial has ended, changes cannot be saved, everything can still be read, on {{date}} the workspace closes unless payment is added. For the billing user the button leads to `/billing`, where "Add payment" is; everyone else reads whom to ask, as today.
- `payment_failed`: today's texts, unchanged. `unknown`: neutral words that name neither a failed payment nor a trial. Without `shutAt` no sentence with an empty date.
- The toast after a refused change ("read-only until the payment is made"): the same three reasons, from the status already in the cache; no request of its own.

## Done when

- `pnpm verify` was run as the gate note says and its line stands in the report
- `read-only-banner.test.tsx` has a named case for each reason, for the billing user and for another member, and for loading, a failed status and an answer without the fields; in none but `payment_failed` does the text name a failed payment (read from the rendered page, in English)
- the toast has a named case for each reason
- when the status arrives, the words change without a second announcement of the same thing; `accessProblems` finds nothing for each reason
- the report lists every other text of the client that shares the wording of T01AS10 and says for each whether it can be reached after an ended trial
- `e2e/nonpayment.spec.ts` passes unchanged, once, alone; first load at most main's own at the merged commit plus 2 kB (`autobuild/specs/TUI08/first-load.json`), never above 350

## Out of scope

- The page `/billing` (TUI08S12), the e-mails, any server code.
