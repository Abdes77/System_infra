VERDICT B (may ship after the one MUST). I found no way for a stranger to get in as the payer or to see the payer's signup, workspace or payment, and no new way to learn whether an address has an account. The MUST is a test, not a code change. The database part was NOT run (see the end), so everything about the server's answers is READ.

Tree: `git write-tree` printed 1c63cf252eeb0a71e7de2346e2af12007017fd4e, before and after my work. Baseline: the two signup test files 122 of 122. All of apps/client/test is 43 files and 927 tests; I saw them all green in the runs with the green faults below, and did not run them once more without a fault.

## MUST

1. **The protection "nothing A fetched is shown to B on /signup/done" is held by no test.** apps/client/src/views/signup/done.tsx:154 (`forgetFetched()` at the sign-in) and apps/client/src/views/root.tsx:99 (`return forgetFetched()` after a 401 on the two pages). The query is keyed `['signup', signupId]` (done.tsx:64), not by user, so these two lines are all that drops A's answer.
   RAN: each line taken out alone, and both together, against all 927 client tests: green every time. With both out, my own case through the real router, root.tsx and API client (rev-own.test.tsx, R1): A has a refused trial, A's session runs out (plain 401, reachable today), B signs in on the page: B is shown "The free trial cannot be started for this signup. You can go on by paying. [Continue to payment]", A's payment page (Stripe's page carries A's address, plan and price: `customer_email`, packages/server/src/billing/checkout.ts:94), and after the answer "We could not check your signup. Try again" instead of "not yours" (that last text seen with done.tsx:154 out alone, where the same happens after a SIGNIN_REQUIRED answer).
   Why no test sees it: signup-offer.test.tsx:42 replaces `forgetFetched` with nothing, and the fake of signup-offer-link.test.tsx:86 answers every session as user `u-a`, so no test has two users and a real cache at once.
   Smallest repair: add the two R1 cases of /tmp/claude-0/s/270679771557/scratchpad/rev-tui08si/rev-own.test.tsx to apps/client/test (they pass on the tree as it is and go red on either fault). No product code needs to change.

## SHOULD

1. **`clientAddressHash` now counts a caller-chosen `x-real-ip` when no `x-forwarded-for` arrives** (packages/server/src/auth/signup-code.ts:232, through packages/server/src/middleware/client-ip.ts:95). RAN (addr-cases.mts, no database): no header: `no-trusted-ip` on main and now; `x-real-ip: 1.2.3.4` alone: main `no-trusted-ip` (one shared count), now `1.2.3.4`; another value, another count. Looser than main there, so the three trials without a card per address (procedures/signup.ts:361) and the offer tries (:261) can be passed wherever the API is reached without the host's proxy. Everywhere else the change is stricter and right: behind an appending proxy main counted the entry the caller wrote (`1.2.3.4, 203.0.113.7` gave 1.2.3.4), now the proxy's (203.0.113.7); hops 2, a short chain, two header lines, IPv6 by /64 and IPv4-mapped forms all come out as documented. Repair: in `clientAddressHash` (and at :261) use the address only when `x-forwarded-for` has a non-blank entry or `CLIENT_IP_HEADER` is present, else `no-trusted-ip`; add the case to signup-code.test.ts.
2. **No test holds "the same server calls as /login".** apps/client/src/views/signup/account-form.tsx:43-45. RAN: code sent twice per press, `verifyCode` with its arguments swapped, address and code written to sessionStorage and localStorage, the button not disabled while it waits: all green against 927. My R3 compares the real requests of /signup with those of /login (same two routes, methods, bodies, one each) and checks storage and address bar; it passes on the tree and goes red on the first three. Repair: add R3.
3. **Two more lines without a test:** signup.tsx:281 (`forgetFetched()` at the sign-in on /signup) and done.tsx:149 (the sign-in is drawn before A's payment button). Both green when removed; I found no view that shows A's data through the first one today (READ). Repair: the R1 cases cover :149; one more case for :281.
4. **The payment and hand-off addresses are followed as the API gives them** (done.tsx:95, :199; signup.tsx:354, :367, :448; host.ts:108). RAN (R5): an answer `checkoutUrl: "javascript:alert(document.domain)"` is passed to `location.assign` unchanged; a foreign `handoffUrl` host is followed. Only our own API can answer, so nothing outside steers this, but nothing checks it. Repair: one helper that lets through only `https:` (`http:` on localhost), used at the five places.

## NOTE

1. Nothing of the address steers (RAN, R5): with `next`, `redirect`, `returnTo`, `handoffUrl`, `checkoutUrl` and a hash in the address nothing is followed and none is drawn. `signupId` only goes to the API. No `window.open`, no `href` from data.
2. A stranger at /signup/done (RAN, R2, R8): signed out, any id (real, unknown, nonsense) gives the same page, the title and "Sign in with the address you signed up with"; signed in as somebody else, A's id and an unknown id give the same HTML ("not yours", Sign out); after Sign out the payer signs in there and the hand-off is followed once. No view shows the payer's address, name, plan, amount or workspace name; the page never names the account at all, also not to the payer, so somebody at a shared browser can pay into the account still signed in there (as on main).
3. Enumeration on the page (RAN, R2): 400, 403, 429 and 500 to "send" all give "The code could not be sent. Try again."; a refused code gives one text. Server (READ, not run): instance.ts:734 `disableSignUp: false`, so a code is made for every address, and rate-limit.ts:163 counts an unknown address as a known one.
4. Limits (RAN, R3 and lib-ip.mts): the form adds no call. One send and one verify per press, no retry, no resend button; ten refused codes are ten tries; looking at the tab ten times while signed out sends ten `signup.status` (401 each) and no sign-in call. But the limit per client address that /login and this form share is the library's (instance.ts:574-575, :616): it reads `x-forwarded-for` only when it has exactly one entry. `1.2.3.4, 203.0.113.7` gives no address, key `no-trusted-ip`, which rate-limit.ts:54 never counts. Behind any proxy that appends (the `TRUSTED_PROXY_HOPS=2` setup) sign-in is not limited per client address at all; what holds is 5 codes an hour per mail address and the tries per code. Not this change, the same on /login; it is the fault this track repaired in `clientAddressHash` and left here.
5. Locked out (RAN, R4): a 200 without a session (authenticator, or cookies blocked) gives on /signup/done the address field again with the same notice, on /signup "The page could not be loaded", "Try again", then the address field: no reason said, as the builders report. Paid and unable to get in for good: nobody I can find (READ). Paying needs a session, so cookies worked; the workspace is made by Stripe's event without this page; the 5 codes an hour (shared with the trial codes, and anybody can use them up for another address) hold a returning payer for at most an hour, with "could not be sent" and no reason.
6. root.tsx (RAN, R6): signed out, `/`, `/billing`, `/settings/members`, `/builder`, `/p/x` all end on /login; `/signup` and `/signup/done` stay and show the sign-in in `AuthLayout`, nothing of the shell. Both routes were outside the signed-in layout on main already; only the 401 handler changed. The kept copy (`signup.asked`: offer, plan, seats, user id) now outlives a 401 on these pages, for the user it names.
7. Cross-site (READ): same `fetch` POSTs with JSON as /login, no secret in a GET here (the one-time hand-off token in the address is main's), `type=email autocomplete=email`, `inputmode=numeric autocomplete=one-time-code`, fields without `name`, the code in no live region.

## Planted faults (one at a time, restored after each)

| # | Fault | Tree's tests | My cases |
|---|---|---|---|
| 1 | done.tsx:154 `forgetFetched()` out | GREEN 927 | R1 red |
| 2 | root.tsx:99 stays without dropping the cache | GREEN 927 | green |
| 3 | 1 and 2 together | GREEN 927 | both R1 red |
| 4 | signup.tsx:281 `forgetFetched()` out | GREEN 927 | none |
| 5 | done.tsx:149 payment button before the sign-in | GREEN 927 | R1 red |
| 6 | account-form.tsx:43 code sent twice | GREEN 927 | R3 red |
| 7 | account-form.tsx:45 `verifyCode` arguments swapped | GREEN 927 | R3 red |
| 8 | account-form.tsx:40 address and code into storage | GREEN 927 | R3 red |
| 9 | account-form.tsx:102 button not disabled while waiting | GREEN 927 | none |
| 10 | root.tsx:99 out (signup pages to /login) | red 2 | |
| 11 | root.tsx:99 for every page of the app host | red 1 | |
| 12 | account-form.tsx:45 refused code taken as right; no call at all | red 1; red 10 | |
| 13 | who.ts:5 `SIGNIN_REQUIRED` overlooked; signup.tsx:117 403 as signed in | red 1; red 1 | |
| 14 | done.tsx:66-68 asks on while signed out | red 5 | |
| 15 | done.tsx:110 no look when the tab is seen again | red 4 | |
| 16 | signup.tsx:314 no hand-over at the press; :237 look ignores another user | red 1; red 7 | |
| 17 | rules.ts:63 kept copy given to anybody; who.ts:15 session from the cache | red 3; red 1 | |
| 18 | trial-code.tsx:112 new code without the 30 s wait | red 1 | |
| 19 | api.ts sign-out keeps the kept copy; root.tsx:30 `forgetSession` keeps it | red 1; red 1 (billing-kept) | |
| 20 | signup-code.ts:232 main's first entry put back | its own 8 assertions by script: 4 fail | |

Two more were green and protect nothing (done.tsx:104 without `!status.data`; :93 without the `followed` ref).

## The builders' report

- "A guard without a test" (Fourth look, list 2) names one line. There are four (rows 1, 2, 4, 5), and it says the leak needs a SIGNIN_REQUIRED answer "that does not come there". True for done.tsx:154 alone; with root.tsx:99's drop gone too, a session that simply ran out is enough (row 3).
- "Same server path as /login (READ)" and "address bar, sessionStorage and localStorage held neither": both true when I ran them, neither held by a test (rows 6 to 8). "Parts taken out one by one: 21, all red" (Third reading) does not cover these nine.
- "The limit on codes ... decided on the server": incomplete, see NOTE 4. Nothing is said about `x-real-ip` (SHOULD 1) or that the addresses are followed unchecked (SHOULD 4).
- Their table "Who gets through" and list 3 to 5 match what I saw (R4); I found nothing they report having seen that is false.

## What I ran, read, did not look at, could not verify

- RAN (no database): the tree's two signup files; 27 planted faults (26 in the client, one of them a pair, and one in the server file), 11 of them against all of apps/client/test; 14 own cases through the real router (rev-own.test.tsx, all pass on the tree); addr-cases.mts (26 header cases, tree against main); addr-owntest.mts (the function's own assertions: tree 8 of 8, main's body 4 fail); lib-ip.mts (the library's address reading). All under /tmp/claude-0/s/270679771557/scratchpad/rev-tui08si/, with the outputs batch1.out to batch4.out.
- READ: the seven changed client files, login.tsx, router.tsx, host.ts, api.ts; procedures/signup.ts, auth/signup-code.ts, rate-limit.ts, client-ip.ts, route-limiter.ts (`addressKey`), instance.ts 500-760, middleware/session.ts; both test files; the report's two sections.
- NOT RUN, because /tmp/claude-0/s/270679771557/scratchpad/timpvg-fable-s10a.md never appeared (start 23:40:39 UTC, last look 00:20:52; the other reviewer's vitest was still running): no database dropped, made or migrated; no server test (signup.test.ts:195 "is not offered to another user" and trial-cardless.test.ts:282 exist and READ right: `ownSignup`, procedures/signup.ts:227-231, unchanged from main, one 404 for a stranger's, an unknown and a malformed id); signup-code.test.ts through vitest; the server's answers, statuses and times for known, unknown, limited and malformed addresses; a code for A tried for B; Chromium against a real stack. My cases for all of these are written and never ran: rev-tui08si/rev-server.test.ts (to be put into packages/server/test/signup/).
- NOT LOOKED AT: the rest of the track (billing, the other changes in procedures/signup.ts, admin), accessibility beyond question 7, languages other than English, e2e.
- Left behind: nothing. Worktree removed, every file restored, no server started, PostgreSQL not touched, nothing committed or pushed.
