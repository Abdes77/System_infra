# TUI08S12d · Server for staff: close a payment alert by hand, with a note

Depends on: TUI08S12c. Ordered by the chain session on 24 December 2026 for the staff's alert screen of TUI19, which builds its button against this contract. It builds no screen.

## Gate note

The gate does not run `pnpm verify` (`autobuild/CHAIN_C.md`, difference 8). It runs this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and looks for the report line. You run the full verify **once**,
when the step's own tests pass; it takes up to 50 minutes on a loaded machine (baseline 3,119 s, `autobuild/specs/TUI08/facts/baseline.md`):

1. `pg_ctlcluster 16 main start; mkdir -p .tmp && rm -f .tmp/TUI08S12d-verify.log && setsid nohup bash -c 's=$(date +%s); pnpm verify > .tmp/TUI08S12d-verify.log 2>&1; c=$?; echo "exit $c in $(( $(date +%s) - s )) s" >> .tmp/TUI08S12d-verify.log' >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s`: `for i in $(seq 1 17); do tail -n 1 .tmp/TUI08S12d-verify.log | grep -qE '^exit [0-9]+ in [0-9]+ s$' && break; sleep 30; done; tail -n 1 .tmp/TUI08S12d-verify.log`
3. `exit 0`: the line `Verify: exit 0 in <n> s`. **One other line is accepted**, when the tests ran to their end and every failed case is a time limit of the test runner, in a file that neither this step nor anything it changed touches, and each such file passes 3 of 3 alone (`pnpm test <file>`):
   `Verify: exit 1, time limits under load only: <files, separated by commas>`, with one line in `docs/DECISIONS.md` that names TUI08S12d and the files.
   One addition is allowed, for `packages/ads-wire-tiktok/test/harden/files.test.ts` alone and only when the failing expectation there is the duration ("less than a second") and nothing else: `; files.test.ts: its own time bound of 1 s` at the end of that same line (`none` for the files when it is the only red).
   Any other file or red assertion: repair what this step caused, prove it with the narrow tests, run the verify again; what it did not cause is `STATUS: BLOCKED` with the proof.

**The reviewer** confirms that line from `.tmp/TUI08S12d-verify.log`. A reviewer who changed code runs the full verify the same way (`.tmp/TUI08S12d-review-verify.log`) and writes the `Verify:` line into the review report, where the gate looks for it; one who changed nothing does not repeat it.

**On this machine:** one run at a time of whatever uses the databases, the ports or a browser (tests of `packages/server*` and `packages/db`, `pnpm verify`, `kpi:*`, `pnpm test:e2e`), and never `--only check` or `bundle:report` beside a browser run. While the verify runs, write the report; start nothing heavy.

**The report ends with a fixed block; later steps read only this.** `## Closing block`, then one line each: `Verify: ...` · `Browser time added: <n> s` (as the gate's check prints it) or `none` · `States: <screen>: loading=<test name>; empty=...; error=...; no permission=...; read-only=...` per screen · `Keyboard: <test name>` · `Deviations: ...` · `Plan changes needed: ...` · `For the chain session: ...` (each `none` when there is nothing).

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, no `playwright install`, no other agent, every server you start is stopped. No limit raised, nothing skipped, retried or loosened. A server procedure proven missing: `STATUS: BLOCKED` with the proof, not built. Each default you take: one line in
`docs/DECISIONS.md`. Every `fc.assert` is awaited or returned (with fast-check 5 a floating one cannot fail); the reviewer greps for a floating one, and in `e2e/` for a `page.`, `locator.` or `expect(locator)` without `await`. Where a page shows success after a call, one test fakes the link under the real client (spec section with the rule for every step). Report: `autobuild/reports/TUI08S12d.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`.

## Outcome

An alert that only a person can settle (a refund made in Stripe) can be closed by staff with a note of what was done. No other alert can be closed by hand.

## The fault

`alerts.acknowledge` takes only `{ id }` and leaves the alert open; nothing closes one by hand and nothing keeps a note. A `billing_duplicate` in state `cancelled` "stays open: a refund is a person's decision", so it would stay open for ever.

## Read

- packages/server-admin/src/fleet/alerts.ts and the alert half of packages/server-admin/src/procedures/fleet.ts, with their tests; packages/api-contract-admin/src/contract.ts (`alerts`), packages/server-admin/src/audit.ts (one transaction with the change)
- The three alert kinds and how they are written: packages/db/migrations/platform/598*.sql, packages/server/src/billing; docs/HOWTO.md "Add a migration"

## Owns

- packages/api-contract-admin/src/contract.ts: the new procedure, and optional additive fields of the alert; packages/server-admin/src/fleet/**, the alert half of procedures/fleet.ts, the wiring of a new procedure
- packages/server-admin/test/fleet/alerts-resolve.test.ts (new) and the lists of procedures and grants that existing tests hold
- if the rule on opening again needs it: ONE additive platform migration, 5982, that replaces only the functions of 5980 and 5981 that write these alerts; no new column. docs/ARCHITECTURE.md where a test asks for it; docs/DECISIONS.md: lines `- TUI08S12d: ...` at the end

## Do not change

- Who holds `alerts.manage`; `alerts.acknowledge`; the alert engine for every other rule; packages/server, apps/. What the step's `protect` list holds.

## Interfaces

- `alerts.resolve({ id, note })`, existing grant `alerts.manage`, answers the alert. The alert may say additively whether a person can close it, so that the page does not guess.
- Allowed ONLY for what a list in code names as "closed by a person": `billing_duplicate` in state `cancelled`, `billing_unattached`, `billing_unprovisioned` with reason `address_taken`. Everything else, an unknown code included: `not_allowed`, so nobody can close an isolation or health alert by hand.
- `note`: 3 to 500 characters after trimming. It is stored in the staff audit row of the SAME transaction (action `alerts.resolve`, target `alert:<id>`); it stands in no log and in no e-mail.
- An alert already resolved: `already_resolved`. An unknown id: as `acknowledge` answers. The state is read under the lock that writes it: an alert whose state changed meanwhile is judged by the new state.
- Closed by hand, the same key firing again for the SAME subscription and state does not open it again; a new state (for example `not_cancelled_yet` again) opens a new one.

## Done when

- `pnpm verify` was run as the gate note says and its line stands in the report
- `alerts-resolve.test.ts` has a named case each for: every allowed kind; every refusal (not allowed for each other state or reason and for a kind of the engine, note too short, too long, only blanks, already resolved, unknown id, malformed id, no grant); the audit row with the note and no row after a refusal; two staff at once, one wins and one audit row stands
- fired again with the same state: stays closed; with a new state: opens anew; the engine's reconcile of other rules is unchanged
- if the audit row cannot be written, the alert stays open (a forced case)
- the tests of fleet, audit, grants and isolation that stood before pass; no expectation is loosened

## Out of scope, only reported

- The screen (TUI19), a refund, mail for these alerts.
