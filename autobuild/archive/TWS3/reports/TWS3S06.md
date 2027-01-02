STATUS: DONE

Whoever has a visitor at a website can now say no at `/_s/c`, in every mode in which the site can be seen and with `sites.tracking` off. Visitor, visits and waiting page views are deleted in one change, outcomes are emptied, and only the consent rows keep the id. The 503 of S05 is gone. New: `packages/server/src/sites/consent/back.ts`; changed: `answers.ts`, `routes.ts` and `visitors.ts` beside it, `sites/register.ts`, `sites/outcomes.ts`, `sites/index.ts`.

## Done when

1. **The step's tests.** `pnpm test packages/server/test/sites packages/server/test/isolation/sites packages/server/test/request-path apps/site`, on the final code: `Test Files 64 passed (64)`, `Tests 1131 passed (1131)`, exit 0. The named cases:
   - each of six others (an outcome written, a lead set, a second withdrawal, an answer given anew, only statistics, a page view) before, during and after a withdrawal: back-races.test.ts. "During" is both ways round, with one transaction held open at a known place. Then all of them at once, twelve times.
   - **no deadlock**: in back-races.test.ts a change runs once only, so a `40P01` is a rejection or a 503, and either fails the case. None occurred.
   - a yes and a no of two tabs in each order and at once; the yes sent twice around the no: back-races.test.ts "two tabs".
   - accept, reply lost, Back, refuse: gone before the person presses again: answers-order.test.ts. Also with the yes still open as the refusal arrives: back-races.test.ts.
   - "not asked" whose reply was lost, then the same with the signal: answers-order.test.ts.
   - a yes, then the signal, then a yes by hand that stays: back.test.ts "the signal of the browser".
   - killed between commit and answer: back.test.ts.
   - the 21st yes writes nothing, a refusal after it works: back.test.ts "the number of changed answers".
   - the same site id, visitor id and cookie in two companies: isolation/sites.test.ts, last describe.
2. **The search.** back.test.ts "leaves the id in the proof alone, in every column of every table": the columns (uuid, text, JSON, and lists of them) come from the catalog. Before the withdrawal it finds the id in four tables; afterwards in `site_consents.visitor_id` alone.
3. **Checks.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final code.

**Broken on purpose and put back**, 17 ways, with the tests of consent/ and isolation/sites.test.ts. 15 turned a case red at once. One did not (a row read after the visitor was forgotten and before the commit); I added a case, and it is red now. One stays green and is harmless: a memory key without the company only asks the database once more.

Also run: `tools/kpi/sites/kws9-double.ts` with 100 cases a way against `erp_test`: 0 twice, 0 lost, 0 unmarked at all five endpoints. That is no KPI reading.

Not run, as the brief says: `pnpm verify` and the list under "After the review". No browser was used: the browsers in the tests are a small class that keeps cookies.

The session was interrupted once during a test run and the database had stopped. Everything named here was run again after that, but for the cases of "broken on purpose", which ran after it anyway.

## Used:

- `commitChange`, `claimCommand`, `countDoor`, `keyedList`, `ttlCache`, `consentTakenBack`, `cutLanding`, `visitorToken`, `tokenHash`, `askAgain`, `kindOf`, `isDbUnavailable`.
- No place repeats a tenant's change after a deadlock in a way that could be shared, so `withTries` in back.ts is our own, as the brief allows.
- Nothing was searched outside: no generic piece turned up.

## Deviations:

1. **`takeBack` has no `basis`**, which the spec's "Contracts" give it: it would do nothing with it. The basis stands in the consent row, which the caller adds with `addConsent` of back.ts in the same change.
2. **The lost yes is taken back inside `giveAnswer`, in the same change that finds the ticket used**, not by the route in a second one. The route still asks again.
3. **Somebody who has a visitor and refuses with a ticket used for other words is taken back at once** and told so. Only without a cookie is the question asked again.
4. **Advertising alone also cuts the visits and the page views that wait**, not only the visitor's landing. Otherwise a click id would stay, and the fold would copy it into a visit. A page view may not be updated (4522), so it is deleted and written again under its id.
5. **The number of tries is three in all**, the first included.
6. **More failures than a deadlock give the page "could not be saved" with 503**: a statement or a transaction that took too long, and a database that is busy or away. Before, a person saw a bare error page.
7. What the script alone sends under the signal (`unasked`) does not take back a yes given by hand over that signal.
8. Files outside "Owns": `outcomes.ts` (`outcomeLeadsOf`, since back.ts may name no table of another track), `visitors.ts` (`forgetVisitor`, two more fields of `holderOf`), `index.ts` (exports). In tests: consent/back-support.ts (new), consent/answers-support.ts (tries set to one), and test/sites/door/drivers.ts, where each sender now has a visitor of its own: with one for all, KWS9 would have run into the 20 an hour.
9. **Tests of S05 that were changed**, because they held what this step replaces: the 503 of a refusal (two cases), the lost yes that stayed (three), the `TypeError` for a refusal with a visitor, and "no room is needed" for a changed answer, which now has a number.

## Skipped:

None. This step has no live check.

## For the chain session:

- **S11:** call `takeBack(tx, { siteId, visitorId, all: true })` and, when it says true, `addConsent(tx, { …, basis: 'on_request' })`. The table wants a language, and no request of a visitor is there to give one. The process forgets the visitor by itself.
- **S20:** `onTakenBack` gets each lead once, also for advertising alone, and may get an empty list. A lead set after the withdrawal is not told of; its outcome is `denied` by then, and the job has to read that.
- **S08:** above 20 changed answers an hour the script gets `quiet` and no cookie, although the visitor is still there. When a yes and a no of two tabs are answered at the same moment, the browser can keep the cookie of the yes with nobody behind it; its next message ends that.
- **Stays as S05 left it:** a no sent before the yes's cookie arrived, with a ticket of its own, cannot name the visitor of that yes. It waits for the lost-twin cleaning of S11.
- **Low:** the log of commands forgets after 14 days. Whoever then presses "accept" again on a page that old, with the ticket of a yes that was taken back, makes a new visitor. It is a person's own press, so I left it.
- `autobuild/state.json` was changed before this step began and was not touched.
