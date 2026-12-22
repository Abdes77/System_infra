# TADYS09b · The port for the server core, and its registration at start

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it:

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup node autobuild/steps/verify-proof.mjs run TADYS09b > .tmp/run-TADYS09b.out 2>&1 &   # log: .tmp/tady-TADYS09b.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS09b.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS09b packages/server/test/advertising/funds/port.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the local test database (`pnpm db:setup`), run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.

## Outcome

Track TADS can use the money through `FundsPort`: the file is word for word the block of Q41.523, `view`, `setBudget`, `summary` and `bookSpend` do what it says, and `stop` ends collection. The port is registered when the
client app, the staff app and (S10) the jobs start. Registering makes no client, reads no variable and never throws, so no hosted app can fail to start because of it, whether the key is off or Stripe's variables are missing.
The two start-up lines are allowed by the chain session (contract section 0 item 11).

## Read

- autobuild/SPEC.md: Q41.508, Q41.523
- autobuild/steps/TADY-contract.md sections 0 (item 11), 8, 9, 11 (`windDown`)
- packages/server/src/advertising/funds/ (set-budget.ts, book.ts, spend.ts, fee.ts, stop.ts, index.ts)
- packages/server/src/app.ts: `createApp`, its end; packages/server-admin/src/app.ts: `createAdminApp`, its end
- packages/server/test/request-path/one-reporter.test.ts lines 230 to 260 (it reads the text of start-up files)

## Owns

- packages/server/src/advertising/funds/port.ts, index.ts; packages/server/src/advertising/funds-port.ts
- packages/server/src/app.ts and packages/server-admin/src/app.ts: one import and one line `startFundsPort();` each, at the end of what is registered, apart from the lines of TINB2, TS6A, TS7A, T11E, T11F
- packages/server/src/index.ts: `startFundsPort`, `registerFundsPort`, `fundsPort` and the type in the export block
- packages/server/test/advertising/funds/port.test.ts, packages/server-admin/test/advertising/port.test.ts
- docs/DECISIONS.md: a line for the chain session's permission and its commit

## Do not change

The words of the interface `FundsPort` and its comments: TADS holds the same file.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- Provides `createFundsPort(deps?): FundsPort`, `startFundsPort()`, `fundsSummary(db, deps?)`, `budgetInForce(tx)`.
- `stop` ends collection at once by `windDown` (7 days with `refundNow`, else 30) and then `settleVoid` for the unpaid invoices: complete for what exists now. S11b replaces it by `stopFunds`, which also starts what a refund needs.
- `summary` is null only when no fee is set.

## Done when

- `port.test.ts` (server): `funds port: word for word` (the interface text equals the block of Q41.523, kept as a string in the test, without spaces, commas and semicolons, which the formatter moves), `funds port: view` (null before any ledger row; without fee and tax; `received`, `adjusted`, `absorbed` less losses; it holds the row `for share`), `funds port: summary` (the fee before anything was bought; 0 without a budget; null only without a fee; next charge day and amount), `funds port: budget in force`, `funds port: stop`
- `funds port: start` in the same file: `startFundsPort()` twice, with no Stripe variable set and `APP_ENV` hosted, with the key off: no throw, no request, one port; `createApp()` then has a port
- `packages/server-admin/test/advertising/port.test.ts`: `funds port: staff app` (`createAdminApp()` with no Stripe variable set starts, and `fundsPort()` is not null)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS09b packages/server/test/advertising/funds/port.test.ts` passes

## Out of scope

The line in `registerServerJobs()` (S10); refunds (S11a, S11b).

## Review

Start both apps in a test with every variable of `.env.example` unset that is not needed today; compare each member of the port with the sentence of Q41.523 that describes it.

This review would have run on Fable; it runs on Opus at high by an agent that did not see the work (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). The
reviewer appends one line at the end of `autobuild/FABLE_OWED.md`:

`| TADY | TADYS09b | second look at the port and at the start-up lines of both apps (independent review done on Opus at high) | git log --oneline --grep '^TADYS09b' |`

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS09b:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
