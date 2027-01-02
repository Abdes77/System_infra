# TWS2S06 · The confirmation and its link

First read autobuild/steps/TWS2-COMMON.md.

## Outcome
Who gave an e-mail address gets one confirmation with a link to cancel; the page shows the same. A stranger cannot use it to write to others.

## Read
- autobuild/SPEC.md Q45.205, Q45.207; packages/server/src/email/tenant-mail.ts and an existing job that sends with it; sites/booking/; docs/design/part-45.md section 13 ("A hostile visitor")

## Interfaces
1. **The link departs from Q45.205** (docs/DECISIONS.md): it cannot hold the visitor's token, which is stored nowhere. It holds the booking's id and an HMAC over a label of its own, tenant, site and booking id with the sites' signing key, both behind `#`. It opens this booking, only cancelling, only on a host of this site, and ends with the booked end. One new function in `packages/server/src/schedule/booking-callers.ts` cancels by booking id **only** a hold of kind `website_visitor`; the caller has checked the HMAC and that the site has the outcome of that booking. The website and the job make the same link from the row.
   The job runs in the worker, which has no `SITES_SIGNING_KEY` today (`.env.example`, docs/HUMAN_TODO.md): name it there as a new variable of the worker. Without it the mail goes without a link and says how to reach the company; nothing stops. Another key later: an old link is an unknown one, the cookie still works.
2. `GET /_s/book/cancel` is a page that says nothing of a booking; the script puts what stands behind `#` into the form, and only a press sends it. Without script the page asks for the code by hand.
3. Sent by a job after the commit, once a booking (the idempotency key is the booking's), three a day a mailbox over all sites: counted by the normalised mailbox (`same`, S02), so that `a+1@` and dots give no more. Counted once a booking: the job looks for the mail row of its key first, and a run that was killed after counting does not count again. Only to the address given. No word a stranger typed stands in subject or body but the name, cut to one line of 80 characters; if it holds an address or a link it is left out. Time, zone, company, phone and e-mail of the company.
4. Mail to outsiders held or paused, or the limit reached: the booking stands, the page says that no mail will come and to keep the link, and the company is told once.

## Done when
- Twice the job, a job killed between counting and sending, 50 bookings with one mailbox written in many ways: one mail a booking, at most three a mailbox (the adapter's log in the tests; nothing leaves). A link of another booking, site or tenant, a changed one, one that is over: the same answer as an unknown one. Cancelling from the mail works in `restricted`.
- `static.sh` green; the tests of packages/server/test/{sites,email}.

## Out of scope
Reminders, moving a booking.
