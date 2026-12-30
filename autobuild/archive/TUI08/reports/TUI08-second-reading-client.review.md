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

# Second look (24 December 2026)

Looked at `5d060a16c..946681e78` (the four repairs) on top of `5d060a16c`, by the reviewer of TUI08S14. The four repairs are right in what
they set out to do. Six faults around them, two of them older than the four repairs, are repaired here. No server file, contract or
frozen file changed.

## Found and repaired (`apps/client/src/views/signup`)

1. **Serious. A paid page could stand still for ever** (`done.tsx`, new with repair 4). The page stopped asking after any NOT_FOUND. When another
   tab signed somebody else in for a moment, "Your payment is being processed" stayed, with nothing to press. It now stops only while it has
   had no answer at all.
2. **Should. The one who paid could read "not yours" although signed in again** (new with repair 4). Paid as A, page opened while B was signed in,
   A signs in again in another tab: the sentence stayed. The page now asks once when the tab is looked at again, and changes only on an answer.
3. **Should. "Sign out" on that page answered a press with nothing** (new with repair 4): up to 10 s without a sign, and after a failure too. It
   now says "Loading…", runs once, and says when it failed.
4. **Should. Typed text of an honest user was lost** (older). With the session ended at the press, the refusal led to `/login` and then to the
   picker; the entries and the offer link were gone. The visitor now signs in on the page itself (new text `signup.signedOut`) and finds the
   entries; another user finds an empty form, and not the address typed before.
5. **Should. The offer was lost when the session ended during the payment** (new with 5d060a16c). `/signup?cancelled=1` with nobody signed in threw
   the kept copy away. It is now not shown, but kept for the user it names, and dropped as soon as another one is known.
6. **Should. Answers could still cross** (left by repair 2). A late "it is A" passed the check after B had taken over: A's entries were sent in B's
   session. Two returns to the tab could also be answered in the wrong order and empty B's form. Only the newest question counts now, and the owner
   is compared again after the answer.

The expectation of one test changed with 5 ("not shown, and dropped" is now "not shown; back for the same user, dropped for another"). Three lines in
`docs/DECISIONS.md`.

## The questions

- **Does the page empty itself only for surely another person?** Yes: only for a user id in a good answer that differs. A slow, failed or empty answer, a
  return to the tab, a sleep, or the same person signed in again (same id) change nothing.
- **Sent twice?** Not by a double press or a return to the tab. After a lost answer of `signup.start` a second press makes a second signup row, as
  before; nothing is paid by that.
- **Paid person and a slow server:** "Sign out" appears only after NOT_FOUND, never for a slow or failing server; there it is "Try again", and the page asks by itself.
- **Loop, flicker, focus:** one question per return, none by itself after it; for the same user nothing is drawn and the focus stays (tested with a watch on the page).

## Taken out one by one: 21, all red

The four repairs (7 parts), M1 (2 parts), and the repairs above (12 parts). One of mine, emptying the email field, was green first; the case now covers it.

## Run

- `signup-offer`, `signup-offer-link` and `packages/i18n`: 114 of 114. Typecheck of `apps/client` and biome on the changed files: ok.
- `e2e/signup.spec.ts`: 3 of 4, twice. **The first test was red both times**: the sign-up, the payment and the hand-off went through, then the heading of the
  new workspace took longer than 5 s; the picture of the page taken at the failure shows it. With 20 s to wait, by a temporary configuration that is removed again, 4 of 4.
  I take it for the loaded machine (load 6 to 13); the same run without my changes was not made, so the full verify must confirm it.

Not run: the whole client suite, `pnpm check`, `pnpm verify`, `pnpm test:a11y`. The new states were seen in component tests only, not in a browser at phone width or right to left.

## Open

- A session that ends on `/signup/done` or at the code step still leads to `/login` and then to the picker, which does not know the signup: until the workspace is made
  it says that there are no workspaces, and does not ask again by itself. The paid workspace appears there later. A way back to the page needs the sign-in page (not this step's).
- The repairs of this second look were read by nobody else yet.

# Third reading (24 December 2026)

**This is more than small things.** Signing in on the page became a file of its own (`views/signup/account-form.tsx`), both signup pages use it, and
`views/root.tsx` no longer leads them to `/login`. That touches the way to sign in on the client, so it needs one more independent look
(CLAUDE.md); the FABLE_OWED line "TUI08S14 (page)" does not name `views/root.tsx` yet. No server, contract or frozen file changed.

**Verdict:** with these repairs I found no state without a way on, except a request that never answers (see Open). The page as I found it had one
repair of the second look that did not work in the app (1), and a paid person without a session was sent to "no workspaces" (2).

## Found and repaired

1. **Should. Repair 5 of the second look did nothing in the real app.** After signing in, `forgetSession()` threw the kept offer, plan and seats away just
   before they were read. The test was green because it replaced `forgetSession` with nothing. The pages now call `forgetFetched()`; the copy names its user
   and `readAsked` gives it to nobody else. Proven through the real router and API client.
2. **Serious. Paid, back without a session: `/login`, then "You do not belong to a workspace yet"** (the open point). Both pages now sign in on the
   page: `/signup/done` goes on with the same signup, the code step comes back with the same code, and "Sign out" on "not yours" shows the sign-in there.
3. **Should. "Send code" and "Continue" without a network said nothing.** The error was not caught. Now "could not be sent" / "Something went wrong".
4. **Should. A's payment page stayed for B on `/signup/done`** (a refused trial). It is asked for again when the tab is looked at again; paid
   meanwhile, it goes away too.
5. **Small. Two crossings on `/signup`:** a refusal of A's entries ("subdomain taken") was said to B; a code sent late took the form away again and showed A's address.
6. **Small. Focus:** it was lost after "Send code", after a refused code and after signing in. It now goes to the field that comes next.

## 1. States

| State | Leads to |
|---|---|
| asked (checking) | form; sign-in; no answer: "Try again" |
| sign-in: email, code | form, code step or `/signup/done` for the same user; empty form for another; "Use another email" for a new code |
| form | payment, terms, code step; refusal at its field; session ended: sign-in, entries kept; other person: empty form |
| terms or offer gone | payment page, or back to the entries |
| code step | done; new code; back to the entries; session ended: sign-in, then the same step |
| self-signup off | final, and said |
| done: waiting, processing, setting up | workspace; keeps asking; no answer: "Try again", never a second signup |
| done: refused trial | payment page; refused plan or seats: back to the signup |
| done: not yours | "Sign out", then the sign-in on the page |
| done: nobody signed in | sign-in on the page, or signed in again in another tab |

## 2. Who is signed in: left as it is

I took the question counter out and used the comparison with the owner alone. All tests were green, but a late answer about B, who was signed in only for
a while, then emptied A's form. The counter is back, with two tests for what it guards. `signedIn` and `sessionUser` are also two questions: whether the API accepts
the session, and whose it is. Simpler now: the email and code left `signup.tsx` and are gone with their form, so nothing has to empty them.

## 3. How often

Not measured. A session lasts 30 days (READ), so it seldom ends during a payment. More likely is a phone whose bank app opens the way back in another
browser, which has no session. The page asks only the signup's own user, so the address alone shows nothing.

## 4. In Chromium

Faked API, 1440 and 390 px, English and ar-XB, 11 views each (44), by keyboard alone except the language switch. Right to left, no sideways scrolling, controls at least
44 px high at 390, no page error, axe: only the moderate "no level-one heading" of the shared `AuthLayout`. I looked at the pictures of nearly all 390 px views and five views at 1440.
After signing in on `/signup/done` no field follows, so the focus is on the page; the text is an alert or a status. The last change (the sign-in on `/signup/done`
goes away when signed in again in another tab) came after this and has component tests only.

## Run

- Parts taken out one by one: 21, all red at the end. Four were green first and got a case. The fake API client of
  `signup-offer-link.test.tsx` skipped the client's interceptors, so no test there could see the way to `/login`; it runs them now.
- One expectation changed: "Sign out" on "not yours" no longer goes to `/login` but shows the sign-in.
- 13 test files (signup, sign-out, api limits, billing-kept, i18n and those around root, login and picker): 366 of 366. After the last change the two signup files again: green.
  Typecheck of `apps/client` and biome ok. `pnpm check` ok, run again at the very end.

Not run: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the whole client suite, a real return from Stripe or through the browser's page cache.

## Open

- A request that never answers keeps its button waiting until the browser gives up; no page of the client sets a time limit there.
- `/login` and the invitation page have fault 3 too (READ); they are not this step's.
- Who closes the tab after paying and later opens the app address still reads "no workspaces" until the workspace is made (the picker).
- After a cancelled payment the offer, plan and seats are back, but the workspace name and subdomain must be typed again, as before.

# Fourth look, sign-in (24 December 2026)

Independent review of commit `35224c975`: the sign-in inside `/signup` and `/signup/done`, and `views/root.tsx`. I read the code before this report.

**Verdict: SHIP.** I found nothing that must be repaired, so no code changed. One condition comes later: do not switch `totp` on (`docs/HUMAN_TODO.md` 12.T05-1)
before the client has a page for the second step (list, 1).

## 1. Security

- **Same server path as `/login`** (READ). `AccountForm` calls the same `sendCode` and `verifyCode` of `api.ts`, with the same routes, bodies and headers. No server,
  contract or database file is in the commit. Second factor, enrolment-only and support sessions, methods, the limit on codes and the hand-over are decided on the server.
  A page address decides nothing there.
- **Same answers.** Known, unknown and limited addresses get the same two texts as before: "could not be sent" and "code refused".
- **Nothing newly open.** Both routes were outside the signed-in layout already. After a 401 they now stay, with everything fetched dropped and the device copy
  still wiped. Every other page still goes to `/login` and drops the kept copy.
- **No steering.** The page goes only to the `checkoutUrl` and `handoffUrl` the API answers. A foreign signup id gives "not yours". An offer in the address only fills a field, as before.
- **Code and address** are in the memory of the form only. After a sign-in through the real router and API client, address bar, `sessionStorage` and `localStorage` held neither; no log line writes them.

## 2. Who gets through

| Person | What happens |
|---|---|
| with an authenticator | **Not through, and not told why.** The server answers 200 with a challenge, the page takes it for a sign-in and asks again. `/login` does the same, and so did both pages before. Nobody can enrol while `SIGNIN_METHODS` is empty (the default). |
| on a workspace's own host | "Not found" on both pages, as before. |
| without cookies | **Not through, and not told why.** `/signup`: "could not be loaded", "Try again", then the email again. `/signup/done`: the email again. Before, `/login` came back the same way. |

## 3. Nothing of A to B, nobody stuck

Holds. Tried through the real router with a faked API: "not yours", sign out, the right person goes on; A's payment page, session over, B signs in: "not yours".
For a late 401, see list, 3.

## 4. Existing tests

One expectation changed, and rightly: "Sign out" on "not yours" expected `/login`; it now expects the sign-in, no further question and the hand-off. No other
expectation was lost. The fake API client of `signup-offer-link.test.tsx` is stricter than before.

## Planted faults: 15, of which 13 red

- Security, 7, 6 red: 401 stays on any page; signup pages to `/login`; refused code taken as right; 403 taken as signed in; `SIGNIN_REQUIRED` overlooked; email in the address bar.
  Green: `root.tsx` without its `appHost` condition. Harmless: on a workspace's host both addresses are "not found" and ask nothing.
- A and B, 8, 7 red: kept copy given to anybody; no hand-over; the user not asked for; A's payment page left to B; kept copy dropped; late answer used for B; sign-out leading nowhere.
  Green: `forgetFetched()` taken out of the sign-in on `/signup/done` (list, 2).

## List (nothing of this was changed)

1. **Before `totp` is switched on:** the client needs the second step, on `/login` and in `AccountForm`. Until then somebody who has enrolled cannot sign in with a code. Not new here.
2. **A guard without a test:** without that `forgetFetched()`, B saw A's payment button after a `SIGNIN_REQUIRED` answer (seen with the fault planted). The code is right. The platform address
   never requires a second factor today, so that answer does not come there. A test through the real `root.tsx` would hold it.
3. **New, small:** on `/signup/done`, a 401 to the question asked on coming back to the tab, if it arrives after the sign-in, shows the form again. Looking at the tab again, or signing in again, goes on.
4. **New, small:** if the server answers the sign-out with an error (not: no answer), `/signup/done` shows the sign-in although the session lives on (READ). `signOut()` does not look at the status;
   before, `/login` led back to the picker, which showed it.
5. Without cookies, one sentence ("allow cookies") would help, on all three pages. Not new.

## Run

- All of `apps/client/test`: 43 files, 926 of 926. That includes the signup, sign-out, root, shell, host and api tests.
- An earlier run of 11 of these files had 10 red, all in `design-switch.test.tsx`, at machine load up to 16. Alone it was 13 of 13, and it was green in the full run; I take it for the load.
- `tsc` of `apps/client` and biome on the changed files: ok.
- Not run: `pnpm verify`, `pnpm check`, e2e, `test:a11y`, the server's sign-in tests (no server file changed), a real browser.

# Corrections after the stronger reading (25 December 2026)

- **Four lines had no test, not one** (Fourth look, list 2): `forgetFetched()` at the sign-in on `/signup/done`, the drop after a 401 in `views/root.tsx`,
  `forgetFetched()` at the sign-in on `/signup`, and the sign-in drawn before the payment button on `/signup/done`. And a `SIGNIN_REQUIRED` answer was not
  needed for the leak: with the first two gone, a session that simply ran out showed A's payment page to B.
- **"21 parts taken out one by one, all red" (Third reading) does not cover nine others**, which were green in all 927 tests: those four (one of them
  also as a pair), and in the sign-in form the code sent twice, the arguments of `verifyCode` swapped, the address and code written to the storage of the
  browser, and the button not disabled while it waits. "Same calls as `/login`" and "nothing kept" were true and held by nothing.
- **What holds them now:** `apps/client/test/signup-accounts.test.tsx`, through the real router, root, API client and cache with two users. Each of the nine
  was taken out again and is red there. The drop in `root.tsx` matters alone: without it B, signed in in another tab, read A's list of workspaces at `/`.
- **Not said before:** the payment and hand-off addresses were followed unchecked. They now pass `src/outgoing.ts` (`outgoing.test.tsx`).
