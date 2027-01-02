# TWS2S06 · The confirmation and its link

First read autobuild/steps/TWS2-COMMON.md.

## Outcome
Who gave an e-mail address gets one confirmation with a link to cancel; the page shows the same. A stranger cannot use it to write to others.

## Read
- autobuild/SPEC.md Q45.205, Q45.207; packages/server/src/email/tenant-mail.ts and an existing job that sends with it; sites/booking/; docs/design/part-45.md section 13 ("A hostile visitor")

## Interfaces
1. The mail needs the token, which is stored nowhere. So the link holds a token of its own for this booking and nothing else, made in the change that finishes the booking: 32 random bytes, or an HMAC of the booking id under a label of its own with the site's signing key. Decide, write the reason to docs/DECISIONS.md, and prove that it opens only this booking, only cancelling, only on this site's host, and ends with the booked time. No new table without asking the track session.
2. `GET /_s/book/cancel` is a page that says nothing of a booking; the link carries its secret behind `#`; the script puts it into the form, and only a press sends it. Without script the page asks for the code by hand.
3. Sent by a job after the commit, once a booking (the idempotency key is the booking's), three a day an address over all sites (`countDoor`), only to the address given. No word a stranger typed stands in subject or body but the name, cut to one line of 80 characters without addresses or links; if it holds one it is left out. Time, zone, company, phone and e-mail of the company.
4. Mail to outsiders held or paused, or the limit reached: the booking stands, the page says that no mail will come and to keep the link, and the company is told once.

## Done when
- Twice the job, a killed job, 50 bookings with one address: at most one and at most three mails (the adapter's log in the tests; nothing leaves). A link of another booking, site or tenant, a changed one, one that is over: the same answer as an unknown one. Cancelling from the mail works in `restricted`.
- `static.sh` green; the tests of packages/server/test/{sites,email}.

## Out of scope
Reminders, moving a booking.
