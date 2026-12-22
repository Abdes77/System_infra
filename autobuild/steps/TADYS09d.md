# TADYS09d · The advertising money of a month, for lead finding

This step is built **after TADYS13b and before TADYS14a**.

**WAIT: the definition of `monthMedia` is replaced by the text the orchestrator sends; do not build from it.** The orchestrator puts the text of part 39 into contract section 17.3 and into "Done when" below, and takes this paragraph out, before the step begins.
A builder that still reads this paragraph changes nothing and writes `STATUS: BLOCKED` with the reason "definition of monthMedia not sent"; the gate refuses the step as well while it is here.

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it:

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup node autobuild/steps/verify-proof.mjs run TADYS09d > .tmp/run-TADYS09d.out 2>&1 &   # log: .tmp/tady-TADYS09d.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS09d.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS09d packages/server/test/advertising/funds/month-media.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the local test database (`pnpm db:setup`, then `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, never with plain `node`), run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.

## Outcome

Part 39 can ask how much advertising money there is for a month (`monthMedia`), to work out lead finding's share of it. This track does not use the answer anywhere.

## Read

- autobuild/SPEC.md: Q41.529
- autobuild/steps/TADY-contract.md sections 8 (budget in force, first, renewal) and 17.3
- packages/server/src/advertising/funds/ (coverage.ts, amounts.ts, charges.ts, book.ts, renewal.ts, index.ts)
- packages/server/test/advertising/funds/coverage.test.ts, support.ts

## Owns

- packages/server/src/advertising/funds/coverage.ts (`monthMedia` only), index.ts (its export, beside `paidThrough`)
- packages/server/test/advertising/funds/month-media.test.ts

## Do not change

`paidThrough` and its tests; the renewal, refunds and staff functions: nothing in this track may use `monthMedia`.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- `monthMedia(tx, month, now?)` of contract 17.3. It locks nothing; the caller holds `ads_funding`. One code with `paidThrough` for which charge counts, and `shareUp`, `daysIn`, `inForce` of `amounts.ts` for days and budgets.

## Done when

- `month-media.test.ts`: `funds readers: monthMedia` (every example of contract 17.3, worked out by hand; a raise; the next budget; an earlier month, an unpaid month, after a stop)
- `grep -rn monthMedia packages/server/src` shows `coverage.ts` and `index.ts` of the folder only
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS09d packages/server/test/advertising/funds/month-media.test.ts` passes

## Out of scope

The share itself and everything behind the port (part 39).

## Review

Work out the month for a tenant that started, raised and renewed late, by the words of contract 17.3 and not by the code.

This review would have run on Fable; it runs on Opus at high by an agent that did not see the work (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). The
reviewer appends one line at the end of `autobuild/FABLE_OWED.md`:

`| TADY | TADYS09d | second look at the advertising money of a month, by which lead finding's share is worked out (independent review done on Opus at high) | git log --oneline --grep '^TADYS09d' |`

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS09d:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
