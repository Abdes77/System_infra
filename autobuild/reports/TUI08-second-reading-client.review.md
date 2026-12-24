# Review: the second reading's repairs of the customer pages (commit 5d060a16c)

Items M1, M3, S1, S2, "Usage page" and "Joined text" of `apps/client`. The repairs of the commit are right; four
faults were left or new and are repaired here. No frozen contract file changed.

## Found and repaired (`apps/client/src/views/signup`)

1. **Should. An open form still showed A's entries to B (M1).** The commit checked the user when the form opened and
   when it was sent, not when B came back to a tab left open, nor when the browser restored the page from its
   cache. B saw the offer code, plan, seats and workspace name, and in the steps after it A's payment link or code step.
   Now the page asks again when its tab is seen or restored; for another user everything is emptied and said. With the
   same user, nobody signed in, or no answer, nothing changes (`signup.tsx`).
2. **Should. Two answers could cross.** With that second check a press by A could have gone on for B: the entries are
   now compared with the user they were typed for, and an answer of `signup.start` that comes after the change is not followed.
3. **Should, new with the commit. An old page no longer asked for the refresh.** The new `get-session` call gets the 409 of
   the build check before `signup.start` does, so the visitor read "Something went wrong" for ever. `who.ts` now raises
   `refresh-required`.
4. **Should, new with the commit. A dead end on `/signup/done` (S1).** For an unknown signup id or another user's the
   server answers NOT_FOUND; the page offered only "Try again", which can never help, and asked twice a second for ever.
   Now it says that the signup is not this account's, offers "Sign out" (to `/login`) and stops asking. No way to a
   second signup.

`signup.userChanged` lost "so nothing was sent" (not always true any more); new text `signup.notYours`; both locales.
Two lines at the end of `docs/DECISIONS.md`. Tests: 9 new cases in `signup-offer.test.tsx` (8 written with the repairs, plus
the case for an unknown user and the cache, which two faults showed to be missing; `it.each` rows counted as cases).

## M3: the state does not exist (RUN on a real database, erp_rev_us, now dropped)

Payer and plain member, through the test app:

| Trial | `billing_state` | `billing.status`, `me.get`, `checkout` |
|---|---|---|
| running; also with a lock date in the past | trialing / ok | 200, `locked: false` |
| ended 1 or 29 days ago | restricted | 200, `locked: false`; checkout 200 for the payer, 403 for the member |
| ended 40 days ago, staff's lock date still to come (also with a past grace date) | restricted | the same |
| ended 31 or 90 days ago; ended with a lock date that passed; a later grace date only; an unfinished checkout | closed / shut | 404 for everything, both people |

`locked: true` never came without `pastDueSince`. The builder's reading is right and no sentence is needed.
`packages/server/test/billing-stage/states.test.ts` already holds "closed is not found".

**Finding, open (not repaired, other pages): the customer of a closed trial is told nothing.** Opening the
workspace shows "Something went wrong" and "Sign out". `tenants.mine` still lists the workspace, and the hand-off
answers 200 into that same error. No page says that it is closed, since when, or whom to ask, and the customer cannot pay.
That it closes after 30 days and that paying does not open it is what `docs/REQUIREMENTS.md` section 9 (line 132) and design
part 6, 2.13 want; saying nothing is asked for nowhere. Staff can give a later lock date only until the closing job has run
(every 10 minutes); after it the status is `closed` whatever the dates, and `trials.extend` refuses. Suggested: the picker and the
workspace's error page say "closed", with an address to write to. That needs the server to say it.

## The other points

- **M1, one honest user (RUN, tests and browser):** offer link, mailed code, form, cancelled payment, reload: all values are back.
  Blocked storage: read only, both accesses are in `try`; the values then live in the form alone.
- **M1, by design:** what the address itself names (`/signup?offer=...`) is shown to whoever opens it. `?cancelled=1`
  also tells B that "the payment did not go through"; it names nothing of A.
- **`GET /api/auth/get-session`:** on the allow-list for every host; `pnpm check` is green; plain `fetch` with the build id is used
  elsewhere in the client. RUN: 200 with `cache-control: no-store`, `null` without a session, 409 for an old build. The service worker
  never answers `/api`. Cost: one request when the form opens, one per sign-in, per send and per return to the tab; the
  library's limit is 100 a minute per address. The answer also carries the session token, which was reachable
  before; the page reads only the user id and keeps nothing else.
- **S1:** server down: "Try again" stays, and the page goes on asking by itself. There is no cancelled status of a signup: an unpaid
  one is `started` and waits. "A paid signup is never judged again" is right in `createCheckout` (READ).
- **Usage (RUN, every limit set to 0):** only seats are answered as 0. The tenant had 2 members: "2 of 0", and
  `members.invite` answers SEAT_LIMIT, so the page's words are true. Records, storage and AI tokens become "no limit"; rates,
  database work, webhooks and data sources take their defaults; `email.external` is not listed.
- **S2 and joined text:** right, and each has a test that goes red.
- **Records:** the DECISIONS lines cover the change; the FABLE_OWED line "TUI08S14 (page)" names `apps/client/src/views/signup`
  and `api.ts`, so it covers `who.ts` and these repairs. The repairs of this review were read by nobody else yet.

## Planted faults: 25, all red at the end

M1: owner check, user in the copy, check before sending, no answer, name kept, copy kept at the change, form opened for an unknown
user, cached session. Repairs of this review: no second look, none when restored, later steps kept, nobody counted as another user,
late owner, late payment page, 409, "not yours" text and polling. S1: way back always, never. S2: the key. Usage: words, colour,
note. Module settings: both button names. "Unknown user" and "cached session" were green first; the case written for them turns both red.

## Run

- `pnpm check` ok, `pnpm lint` no errors, typecheck of `apps/client` ok.
- Component tests of `apps/client` and `packages/i18n`: 906 passed, 4 failed, all in `navigation.test.tsx` while other builders
  used the machine; alone it passes 5 of 5.
- Chromium with a faked API, 1440 and 390 px. English: all 12 views at 1440; at 390 too. ar-XB: the signup views at both widths, right to
  left; the "not yours" and error pages have no language switch and were seen in English only. No serious axe finding, no
  sideways scrolling. The return to the tab was sent as an event by the script, not made by a real tab change.

Not run: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, and a real return through the browser's page cache.
