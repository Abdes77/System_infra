STATUS: DONE

A visitor of a website can say yes, a part of it, or no, with and without script, at `/_s/c`, and the script learns at `/_s/where` whether to ask. A visitor exists only after that yes, or where no law asks. The code is in `packages/server/src/sites/consent/` (`answers.ts`, `page.ts`, `routes.ts`); the site app takes the three addresses from `apps/site/server/routes/consent.ts`. A refusal by somebody who has a visitor is answered 503 and changes nothing until S06 is built.

## Done when

1. **The step's tests.** `pnpm test packages/server/test/sites packages/server/test/isolation/sites.test.ts packages/server/test/request-path`, on the final code: `Test Files 61 passed (61)`, `Tests 1068 passed (1068)`. The named cases:
   - each answer from a country that asks, one that does not, an unknown one and an own domain, with and without the signal and the script, with the cookies letter for letter and the rows: consent/routes.test.ts "POST /_s/c";
   - no `Set-Cookie` on any other address, over the route list of `apps/site` itself: routes.test.ts "the cookies";
   - the same ticket twice, at once and later, and every order of point 6: answers-order.test.ts;
   - each number and the one above it: answers.test.ts "the numbers", and through the app in routes.test.ts;
   - a flood of `unasked`; a /56 and a /48 until the door marks them; a `suspect` yes both ways; a ticket of 0 s; the door closed, slow and full: routes.test.ts "the door";
   - the audit row, the event and the row of `command_log` read whole: answers.test.ts "what stays behind";
   - the tenants: isolation/sites.test.ts, last describe.
2. **The door without `young`.** No case of test/sites/door was changed; three were added to door.test.ts. They are in the run above.
3. **Checks.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok`, exit 0 each, on the final code.

**Broken on purpose and put back**, 13 ways; each turned at least one case red: no number for a network; the claim by the command alone; a repeated refusal that looks for a token; "not asked" that adds; advertising not taken back; `suspect` that adds; "not asked" over a refusal; the country, the place, the withdrawal, a visitor who is gone not looked at; the cookie not ended; every rule `young`.

Also run: `pnpm test tools/kpi/test packages/site/test/render/consent.test.tsx`: 59 files, 1587 tests passed. `tools/kpi/sites/kws9-double.ts` with 20 cases a way, against `erp_test`: at all five endpoints 0 done twice, 0 lost, 0 unmarked. That is no KPI reading.

Not run, as the brief says: `pnpm verify`, `KWS9 --gate`. No browser was used: the browsers in the tests are a small class that keeps cookies.

How the floods were tested: the counters are in memory and each sending counts for 300, because 19,500 real ones with sums do not fit in a test. The first part passes on trust; from shortly before the door's mark on, every sending solves a real sum.

NOT FROM BLOCKS: `/_s/c`: a public page of a customer's website, drawn by @erp/site (as in TWS3S03)

## Used:

- `openDoor`, `askAgain`, `doorRefusal`, `countDoor`, `senderOf`, `clientIp`; `claimCommand`, `commitChange`; `renderConsentPage`, `readAnswer`, `writeAnswer`, `standing`; `byteMemory`, `readDoc`, `mayBeShown`, `visitsOf`, `siteBase`; `cutLanding`, `consentTakenBack`; `standingOf`, `visitorToken`, `tokenHash`, `countryOf`.
- Writing the cookies: `serialize` of `hono/utils/cookie`, installed already.
- Nothing was searched outside: no other generic piece turned up.

## Deviations:

1. **One number more than the brief.** At most 9,500 new visitors an hour of one IPv6 /48 over all sites of a company. The door lets one network have 19,500 in a window of its own, but its windows and those of the 20,000 begin at different times, so a flood across the end of one would have filled the site's number. The test "across the end of a window of the door" fails without it.
2. **The visitor comes from the cookie's row (`holderOf`, new in visitors.ts), not from `standingOf`.** `standingOf` says `ask` or `none` for somebody who has a row but is hidden by the place or the signal; a yes would then have made a second visitor and left the first behind.
3. **A yes with the cookie of a visitor who is gone ends as the refusal** (Q45.303), with nothing written, since it may have been on its way during the withdrawal. The person reads that it was not saved.
4. **"Not asked" never adds**: a known visitor with statistics alone keeps advertising off, and a browser that still tells of a refusal gets `quiet`.
5. **"Only statistics" from somebody who allowed both** calls `consentTakenBack` with `all: false` in the same change; otherwise the outcomes would still say `granted`. S06 can put `takeBack` in its place.
6. `GivenAnswer.mayAdd` also says whether a refusal's proof may be written. `command_log.result` stays empty.
7. `GET /_s/c` has the limit of `/_s/ticket` too: it draws a page each time.
8. Files outside "Owns": `consent/visitors.ts` (`holderOf`, two exports), `consent/here.ts` (`countryHere`, the country that is stored), `sites/pages.ts` (`shownDoc`, taken out of `makePage`), `sites/visitor.ts` (the comment the brief asks for). In tests: a new `consent/answers-support.ts`, and five support files that import the type `TestTenant` from `@erp/db`: the drivers brought them into the typecheck of `tools`, where the old import is an error.
9. `consentRoutes` takes other laws for the tests (`asks`), used by the three drivers; the app passes nothing.

## Skipped:

None new. Whether the hosting network overwrites a country header a visitor sends stays `docs/HUMAN_TODO.md` 12.TWS3-2.

## For the chain session:

- **S06:** the 503 is `state: 'withdrawal'` in `consent/routes.ts`; `giveAnswer` throws a `TypeError` for a refusal with a visitor. The place where a lost yes is to be taken back is the branch `reused`, before `askAgain`.
- **S08:** a ticket of `consent-back` is asked again once the visitor's cookie has ended, because the rule is then `consent`. `doorClient` then fetches a new ticket and sends the same words again, so a yes whose reply was lost would become a new yes after another tab's no. The script has to read the cookie again before it repeats. A script's yes that may not be stored gets `quiet` without a cookie.
- **A weak point that stays:** whoever holds one visitor can answer again and again, 300 times an hour a lane and address, and each answer is an audit row and a proof. The brief lets an answer of somebody known pass every number, so only the door's lane holds it; from many addresses it is a way to fill a company's audit log.
- At midnight UTC the door gives a network a second part. The 9,500 are not affected by that.
- A person without script is `suspect` once a site has had 5,000 trusted answers in an hour, and reads "could not be saved" until the hour ends. That follows from Q45.304.
- `autobuild/state.json` was changed before this step began and was not touched.
