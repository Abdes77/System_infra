# TWS2S01 · Times, cancelling and the token

First read autobuild/steps/TWS2-COMMON.md.

## Outcome
On a page with the part `booking` a stranger can ask for free times and cancel their own booking, through two real addresses. The part is the thinnest one that makes this true; S04 finishes it.

## Read
- autobuild/SPEC.md: "Where the track starts", Q45.201 to Q45.203, Q45.206, Q45.207
- packages/server/src/sites/door/index.ts ("What a caller owes", points 1 to 9), door/rules.ts; sites/serve.ts (`SiteRoute`, `goesOn`, `siteMode`); sites/entries/{form,place,answer-page,refusal-page}.ts; middleware/host-cookie.ts
- packages/server/src/schedule/booking-callers.ts; packages/site/src/part.ts, parts/form/, parts/contact/, parts/index.ts
- packages/server/test/sites/door/drivers.ts, test/sites/serve-support.ts, test/schedule/support.ts

## Tests first
Write these before the code: a token of visitor A never reads, changes or cancels what B has (by cookie, by booking id, by slot, on another site, on another tenant's host: the same bytes as for a token nobody has); no audit row, event, log or header holds token or hash.

## Interfaces
1. Feature key `sites.booking` ("off unless granted"), in the lists the checks name.
2. Part `booking` (`packages/site/src/parts/booking/`), feature `sites.booking`, variant `simple`, `script: null` for now. Content: `title`, `intro` nullable, `meeting` (what is booked; the title of the booking, at most 200), `button`. It draws a plain `POST` form to `own('book/times')` with the hidden place and the trap field, as the form part does; in `presentation` and `pages`, and without `schedule.core`, the ways to reach the company (data from the server, never guessed). Words in ar, en, sv.
3. `DOOR_RULES`: `booking-cancel` (10 an hour an address, 500 an hour the site, proof after 30, `usedBy: 'door'`) and `booking-times` (20 a minute an address, 600 a minute the site, proof after 60, `usedBy: 'door'`), each with its driver. Every times answer writes an offer (an audit row that is kept for years), so a site also has a ceiling of offers a day by `countDoor` (default 2,000); above it: "call us", and nothing is written.
4. `packages/server/src/sites/booking/`: `token.ts` (read, make, set the cookie `__Host-vs_b` through `hostCookie`: `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, 24 hours; a malformed one counts as none; plain `localhost` as `hostCookie` does it), `place.ts` (the section with the part `booking`, by the rule of `formPlace`; take the general half out of `formPlace` instead of copying it), `routes.ts` with `bookingRoutes(deps)`.
5. `POST /_s/book/times` (`needs: 'live'`, feature `sites.booking`): door, place, mode `open` only, then the token (made here and nowhere else), then `offerTimes` with `count` 12 over at most 31 days, optional `from` (a day, never in the past; anything else is ignored). JSON `{ state: 'times', timeZone, slots }`; a visitor with a booking gets `{ state: 'booked', booking }`; no times `{ state: 'none' }`; not usable `{ state: 'closed' }`. A person without script gets the same as a page (the part with its data; plain is enough here).
6. `POST /_s/book/cancel` (`goesOn: true`, and it works in `presentation`): door, token from the cookie only, `cancelBookings` with the booking id sent. `{ state: 'cancelled' }` or `{ state: 'nothing' }`; sent twice: `nothing` or the first answer, never an error. It does not look at the place's part, so that a page that changed still lets a person cancel.
7. apps/site/server/routes/book.ts and its line in routes/index.ts.

## Done when
- The tests above, and: 20 asks at once by one address make one cookie's worth of offers each and stop at the limit; `restricted` refuses times and lets cancel through (a test with the key `schedule.core` kept in the tenant's features; S05 makes it kept); the two drivers pass `rules.test.ts`.
- The website's bundle still builds and does not load the queue's library (`node tools/build/functions.mjs site` or the check that guards it); its size before and after is in the report.
- `static.sh` green; the tests of packages/server/test/sites, packages/site/test, and every test that lists feature keys, parts or door rules.

## Out of scope
Booking (S02), jobs (S03), script, looks and the no-script pages in full (S04), mail (S06).
