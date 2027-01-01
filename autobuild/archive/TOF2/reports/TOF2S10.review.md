# TOF2S10: review

Read: `autobuild/SPEC.md`, `docs/design/part-42.md` 3, 7, 8 and 10, `docs/design/part-43.md` 10.2, the reviews of S02a to S09, and the diff `git diff origin/main...HEAD` (merge base 5a021f0f7d) with the code around it. Read in full: migration 4220, `billing/{prices,sale-price,checkout}.ts`, `server-admin/src/prices/**`, `procedures/plan-prices.ts`, `apps/admin/src/routes/plans/prices.tsx`, and every change under `packages/*/src`, `apps/*/src`, `tools/standby` and `tools/stripe-mock/server.mjs`. Not read line by line: the run's own files (plan, state, briefs, the failed patch), the generated `ar-XB.json`, `tools/stripe-mock/prices.mjs`, `tools/kpi/plans*`, and the long test files, of which the cases named below were read and the rest only run.

No fault was found in the code. Five places in the documents were wrong or missing and are corrected. No code, test or migration was changed by this review.

## Problems found (all in documents, all repaired)

1. **`docs/RUNBOOK.md`, "Change the price of a plan": said of the refusals "Nothing was changed by any of them" (should).** After "Make a price" a line can stay behind as "Not finished". It says so now. The same section said that only companies that come after a change get the new price; a company that changes to the plan, one that comes back after its subscription ended, and a workspace staff made after the takeover get it too.
2. **The same section did not say that there is no way back to a release before TOF2 once a second price is in use (should).** The older code knows no line and would sell at the price by lookup key. Added under "Before the first change of a plan". Also added: what staff see when `platform.sellers` has none or two active rows (this step's change makes that a failure without a code), and that `plans.sale_currency` is one value for both modes.
3. **`docs/HUMAN_TODO.md` 1.TUI08-8: a restricted Stripe key with the rights listed there could not make a price (should).** The staff app now needs write for Products and Prices. In 5.3, the T06B line asked for a price by lookup key for every plan, against the new text of item 2; it now says `standard` only.
4. **`docs/RUNBOOK.md`, "Make a plan": said that a change of seats is refused when the price is not active at Stripe (should).** Not so since S01. Corrected to what holds: only a first payment needs it.
5. **Old sentences left in the text this step edited (note).** `docs/ARCHITECTURE.md` named `followPlan` and `tenant_set_plan`, which the save no longer uses, and had the own plan found by lookup key instead of `planOfPrice`. `docs/BUILD_REPORT.md`, in the part of S01, still said "S02 to S10: not built".

## The questions of the brief

- **Charged another amount than shown, or moved off a price that is held?** No such path found. The signup compares, stores and charges one answer. A company with a subscription keeps the price on it. One that never paid pays the line of its signup. A change of plan is compared with the price the page sends back. Where nothing is held, the price can change between our page and the click; Stripe's page then shows the new amount before anybody pays.
- **Can an amount change, or two be in use?** No. The trigger refuses it to the owner of the table too, and the unique index stands behind the lock on the plan. The index has the seller in it, as the design says, so two sellers could each have one in use. There is one seller now.
- **A price of one mode in the other?** No. Every read compares the mode. Only the choice among several live currencies can be touched from test mode (point 2), and a second currency is not sold yet.
- **A plan for the price of another?** No. Our line decides, then the lookup key; a signup's payment must be for the line it stored.
- **Who is not staff** learns nothing of prices not in use: no procedure answers them or takes a price id. A client process can read a line by its id and store only a line in use, on a started signup. CF-7 says this correctly.
- **A process that dies.** Making: "Finish" goes on, with one Stripe price. Using and taking over: one transaction each. Signing up: a started signup without a code or a payment page, which can do nothing. Paying: the event comes again.
- **The merges.** The parts settled by hand in the merges on this branch were compared (`--remerge-diff`), and all lines removed against the merge base were read. Nothing of TUI26 or TOF1 is lost; `seatsInForce` only stands at another place in `billing/index.ts`.

## This step's own work

- **The seller** is read from `platform.sellers`; a line that is there keeps its own. Right, and the new test covers one seller, two sellers and a line made before. I did not repeat the builder's run against the old code.
- **The browser file in two cases:** everything the one case proved is still there. The second case reaches its state by the staff procedures; the first still does it by keyboard.
- **O1 to O8:** each stands in the file the brief names. I read the cases of O3, O4, O5, O6, O7 and O8 and compared them with 10.2; they prove their sentences. O3's "a test gives it out" is not built, as the report says. All 22 titles in the table of Q42.201 to Q42.213 exist.
- **The searches** of the report were repeated in substance: no price is shown or charged past `prices.ts`, none is changed or archived at Stripe, and no seller is named in the code outside the default in `packages/db/src/schema/platform.ts`, which mirrors the migration.
- **Copied code:** none found; `THIRD_PARTY.md` needs no row.

## For the chain session

- `origin/main` has moved on (13f5841fd8). A trial merge has conflicts in `autobuild/kpi.json`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `docs/RUNBOOK.md` and `packages/server-admin/test/credits/tools.d.ts`; the list I read was cut at the top, so there may be more. Nothing was merged.
- When a second seller comes, putting its price in use does not take the first seller's out, and the staff page (`soldTo`) and the server (`salePrice`) then order the sellers differently. Both belong to that step.

## Frozen files

Frozen contract files changed by this step or this review: none. Against `origin/main` the track changes none either. (`docs/contracts/tenancy.md` is in the range named for this step only because `main` was merged in it.) This review changed no path of the list the builder was not allowed to change.

## Commands run

On the code as built; the documents were edited while the first test run went on, and were final before `typecheck`, `lint`, `check`, `frozen` and `e2e-gate`.

| Command | Result |
| --- | --- |
| `pnpm test` of `packages/server/test/{billing,signup}/`, `shell/module`, `isolation/{client-functions,platform-api}` | exit 0, 72 files, 2667 tests |
| `pnpm test` of `packages/server-admin/test/{prices,plans,fleet}/`, `packages/db/test/platform/plan-prices`, `tools/stripe-mock/`, `tools/kpi/test/plans.test.ts` | exit 0, 41 files, 699 tests |
| `pnpm test` of `apps/admin/test/{plan-prices,plans,alerts}`, `apps/client/test/billing*` | exit 0, 10 files, 560 tests |
| `pnpm test:e2e e2e/plan-prices.spec.ts e2e/admin/plan-prices.spec.ts` | exit 0, 3 passed: 18.2 s, 6.6 s, 6.5 s (31.3 s together) |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each |
| `node tools/checks/frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`, `findings.mjs --report` | exit 0 each |

Not run: the whole `pnpm verify` (the brief forbids it to the reviewer), K1, K2, K4 to K6, TOF2-KOF3, the slow tests and the rest of the browser suite. Nothing was asked of Stripe. No server was left running; PostgreSQL was running before and still is.

## Note of the track session

The first closing gate failed in `packages/server-admin/ --shard 1/2`: three files that copy the whole test database (`intake-profiles/leaving`, `restore/dry-run`, `logs/restore-both`) ended with PostgreSQL's `out of shared memory` (`max_locks_per_transaction`). This review changed documents only, and the gate of the build had passed the same tests on the same code. Each copy locks some 2,900 objects in one transaction and the local server has room for about 6,400 locks, so copies that run at the same time can go over it. The test database was made anew and the same command then passed (142 files, 2,280 tests); the new database has as many objects as the old one, so its size was not the reason. Before the second gate the local server was started again. No test, limit or setting was changed. Issuing the second try removes the report, so it was put back as the reviewer wrote it; no second reviewer ran.
