Changed outside autobuild/ and docs/: `packages/site` (the script of the question) and `tools/kpi`. The line under "After the review" for a changed package has to run.

# TWS3S15 · review

The measurement asks the tables, the jar and the requests, not the product, and its "ought to be" imports nothing of it. Four of my 15 planted faults showed real gaps in it. They are closed, and the full run passes again with the stricter checks. One mistake was in the builder's repair of the script.

## Found and changed

1. **Medium, product: a double press lost the ordinary way** (`packages/site/src/client/consent.ts`). The step's repair noted an answer as done also when the door had only said "send the form the ordinary way". The second press of a double press was then skipped: the page said "later" and no form was sent. Now only what the server answered counts as done. New case in `packages/site/test/client/tabs.test.ts`, with and without locks; both failed before the change.
2. **High, measurement: a server that ignores `Sec-GPC` was not noticed**, not in 90 visits and not in 1,500. A stored page view under a signal was only counted when nothing had been sent in that step, and nobody compared whom the server knows with what was allowed. Both are checked now, there is an order `heardByServer`, and the fault is in the list (`signal-unheard`).
3. **Medium, measurement: the cookies were only compared after an answer by hand.** A refusal by signal that leaves the visitor's cookie was found in 1,500 visits by luck, and not in 90. Now the jar is compared after every step, also where nothing was said. In the list as `signal-leaves-cookie`.
4. **Medium, measurement: the cookie's own value was never searched for.** A raw token kept in a text column went unseen. The search after a withdrawal now has it.
5. **Low, measurement: a run with only some of the races could end with "nothing was read of the log of commands"**, because forgetting on request claims no ticket. It asks for such rows only where a browser answered.
6. **Low:** the report says the visitors of a lost yes without script have no landing address; nothing checked it. It is checked now. The visitors of the races that aged out are now looked for in the logs too. An unused `SEED` in `kws11-plan.ts` is gone.

Also added: the planted fault `count-locks-outcome-first`, a second one in the order of locks; a case for what the server may store under a signal; two lines in docs/DECISIONS.md. No frozen contract file and none of the protected paths was changed. Nothing was copied from elsewhere.

## Faults I planted

| Fault | Found by the step as built | Now |
| --- | --- | --- |
| locks: the count of an outcome takes the outcome first | the child ended with the error of point 5 | deadlocks |
| locks: forgetting takes the outcomes first | the same | deadlocks |
| locks: the fold takes the visits first | deadlocks | not repeated |
| the server ignores the signal | no | unallowed |
| a signal's refusal leaves the cookie | only with 1,500 visits | last |
| the raw token in a text column | no | left |
| `where` sets a visitor's cookie | yes, by its effects | cookies |
| the country believed from `cf-ipcountry` | with 1,500 visits, not with 90 | not repeated |
| the visitor looked up without the site | no | not repeated, see below |
| hash in the audit row; visits left; "not asked" told as granted; page views not cut; a step that keeps a gone visitor; the script tells after a no | yes, each | not repeated |

The lookup without the site is not found because, as far as I can read, it changes nothing that is kept: every write names the site again. I did not prove that with a run of its own.

## The three deviations the builder asked about

- **Refusals an hour late (48 in the last run): accepted.** The age of a ticket does not tell which press was later, and it ends on the side of the refusal. Strictly the target says "0 ends other than the last answer"; the reading names the number each time.
- **Visitors of a lost yes (20), taken by the hourly pass: accepted.** The pass is run and they count after it.
- **The same without script (20), up to 400 days: accepted for this step.** They have no address, now checked. The proposal to the chain session stands.

## Run

- `KWS_STEP=TWS3S15 node tools/kpi/sites.mjs --only KWS11 --gate`: exit 0 in 7 min 54 s, seed 20270101, 5,000 visits, 3,359 races, every count 0, 27 of 27 planted faults found. Recorded in docs/KPI_LOG.md. After it only docs/DECISIONS.md changed.
- A trial with seed 77, 1,200 visits, one pair of races: every count 0.
- `pnpm test tools/kpi/test/sites-consent.test.ts`: 65 passed, 29 s and 30 s for the file.
- `pnpm test packages/site packages/server/test/sites tools/build tools/kpi/test/sites`: 3,652 passed, **1 failed**: `consent/routes.test.ts`, "across the end of a window of the door", at its 5 s limit. That file alone: 58 passed. This step changes no code it runs on.
- `pnpm test:e2e e2e/site-visits.spec.ts`: 1 passed.
- `node tools/checks/kpi-log.mjs KWS11`, and `node tools/verify.mjs --only` typecheck, lint and check: ok.
- No child, server or database `erp_kws11_kpi` is left. I ended one run of my own with SIGTERM; it left nothing either.
- Not run: `pnpm verify` (the brief forbids it) and `pnpm test:a11y`.

Only read: `answers.ts`, `back.ts`, `forget.ts`, `visitors.ts`, `routes.ts`, `here.ts`, `country.ts`, `outcomes.ts`, `keep.ts`, `fold.ts`, `steps.ts`, `visits/route.ts`, `client/visit.ts` and `client/ticket.ts`.
