# More for TWS2S02 (track session, 2 January 2027, 15:55 UTC)

The brief was issued before this was known. It counts as part of the brief, for builder and reviewer.

1. **The day of offers and a sum.** `mayOfferTimes` (`packages/server/src/sites/booking/ceilings.ts`) gives a site 2,000 answers with times a day. Once a quarter of them is taken, the rule `booking-times` is opened with `proofAfter: 0` for the rest of that UTC day, as the form does when its day is over (`entries/form.ts`, `entries/day.ts`): a script then solves a sum for each ask, a person without script is served as long as the address's own numbers hold. The same for `booking` once half of the site's `booking.per_day` is taken. What a process remembers of it is bounded, and a failure of this counting changes no answer. Cases: before and after the quarter, with script and without, the next day, another site.
2. **What S01 left for you**: `bookingPlace`, `callerOf` (routes.ts) and `siteToken` are what you need. The cookie's longer life is yours. `{ state: 'booked' }` has no time zone yet: add it. `slots[].label` is the schedule's English; S04 writes times from `startsAt` and `timeZone`.
3. `packages/server/test/sites/entries/joined.test.ts` ("after the same work") is red now and then by one statement: the queue of the test harness asks for its list of queues once a second. Known, not yours, not to be loosened.
4. Do not run the tests of packages/server/test/sites beside `static.sh`: the machine ran out of memory.
