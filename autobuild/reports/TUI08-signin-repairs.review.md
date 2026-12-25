# TUI08: security review of the sign-in repairs (25 December 2026)

**Verdict: SHIP**, with the repairs below (in the working tree, not committed). Independent reading of `7bb0f41bfd` (client) and `91d6a31a6f` (server)
at `6bdc3339aa`. The reviewer did not see the work.

## Repaired, each test seen red without it

1. **SHOULD, "Signed in as B" above A's payment page.** `/signup/done` asked for the session and for the signup side by side. When the session answered
   first, or the question about the signup got no answer (500, offline), the page said "Signed in as B" above A's "Continue to payment", and stayed so
   until the next look at the tab. B would have paid for A's workspace. Two forms of the same fault: A's "payment is being processed" stayed for B for good
   (each poll said "not found" and the old answer was kept), and a late answer to A's question put A's payment page back for B.
   Repair: `useSessionEmail` (`views/signup/signed-in-as.tsx`) remembers whose session it was; when it is another one's, `done.tsx` drops the answer and
   what is on its way in the same tick. It also asks when a poll says "not found" over a kept answer, for a window that stays in sight.
   Change of behaviour: such a page then says "not yours" and goes on only when the tab is looked at again (`docs/DECISIONS.md`).
2. **SHOULD, `signin-answers.test.ts` failed from the sixth run in an hour on one database.** "What is no address is refused as such" sent the fixed texts
   `not-an-address` and an empty one, which are counted like addresses (5 an hour): 429 instead of 400. Both are new in each run now.
3. **Test only.** With repair 1 in place, `forgetFetched()` at the sign-in on `/signup/done` was held by no test any more. It is needed when a session is
   there but the API asks for a new sign-in; that case is a test now.

Six tests are new in `apps/client/test/signup-accounts.test.tsx`: session before signup, late signup answer, late session answer, back button, window
that stays in sight, session that must sign in again.

## The five questions

1. **Client.** After repair 1 nothing of A's was found before B on any of the ways asked. In Chromium, with its real back-forward cache (`pageshow`
   persisted) and the signup API failing, B came back to "Signed in as b@mail.test" and "Try again", without A's payment button. The kept signup is given
   to the user it names only. The line comes from `get-session` alone.
2. **`outgoing.ts`.** 30 addresses tried. Refused: `javascript:` in upper case, with blanks, tab, line break and control character; `//host`, `\\host`,
   `blob:`, `file:`, `intent:`, `capacitor:`; `http://localhost.evil.example`, `http://localhost@evil.example`, `http://localhost.`, a punycode look-alike
   on `http`. Followed: Stripe's domains, a payment domain of one's own, custom workspace domains, `localhost` and `*.localhost` with a port. Any `https:`
   host is followed, also with user info or punycode: decided and written down, only our API answers it. No desktop or mobile shell exists in the
   repository. In `apps/client/src` no other place follows an address of the API.
3. **Server.** No count was found looser than on main in a rightly configured installation (exception: list, 2). A caller's `x-real-ip`, `forwarded` or
   unconfigured edge header gives no address. Behind a proxy that appends, main counted the caller's own first entry; now the proxy's counts.
   **Requests without any address share one count: three card-less trials in 24 hours for all of them. So a stranger can use up the trials of an
   installation without a proxy, and that was so on main** (`no-trusted-ip` there too). Who is refused can still pay. `signup.start` does not count such
   requests per address, only per user; main had neither limit.
4. **Answers and limits.** `/signup`, `/signup/done` and `/login` make the same two calls, so they have the same limits. The titles of
   `signin-answers.test.ts` hold what they say. The strict id form refused none of 2,000,000 ids of `newId()` (several clocks, bursts) and none of 100,000
   of `randomUUID()`.
5. **Text and access.** English and ar-XB at 390 px, three views each, an address of 100 characters: no sideways scroll, "Sign out" 44 px high, the address
   left to right inside the right-to-left line, axe (WCAG 2 A and AA) without a finding.

## Planted faults

- Client, 22: 19 red at the end. `forgetFetched()` in `done.tsx` and three parts of repair 1 were green first and got their tests. Green and left:
  `queryClient.clear()` and `forgetSignup()` in `signOut()`, run against the signup, outgoing and sign-out tests only (the sign-in drops the cache again
  and the kept copy names its user; the stronger reading saw the second one red in `billing-kept`). The third green one was a superfluous line of my own
  repair, which I took out.
- Server, 9: all red (`x-real-ip` counted, main's first entry, no /64, a count of its own without an address, `verify` without the headers, no limit per
  address, `ownSignup` for anybody, the loose id form, no code for an unknown address). The run of the last one was cut off by my time limit; the same fault
  was still in the file for the next five runs and failed 4 of 7 there. It is taken out again: no file under `packages/server/src` differs from the commit.

## List, not changed

1. Two windows side by side: A's window goes on saying "Signed in as A" above A's payment page after B signed in in the other one, until it is looked at
   again. Address and payment page belong together there, and Stripe's page names A. The form of `/signup` does ask at the press.
2. With `CLIENT_IP_HEADER=cf-connecting-ip`, a caller who reaches the host past that edge chooses the header, and so his count. Main read
   `x-forwarded-for` there. It is the documented meaning of the setting: the host must be closed to all but the edge.
3. `packages/runtime/src/data/print.ts:155` follows `outputDownload`'s address without `allowedAddress`. It is outside `apps/client`, and was so on main.
4. `redeemUrl` refuses a hand-off when the app itself is opened over plain `http` on a host that is not local (a company network without a certificate).
   The server names such hosts with `https` as well.
5. The sign-in library's own limit per client address does not count behind a proxy that appends (NOTE 4 of the stronger reading): unchanged, as on main.

## Run

- Client: 48 files, 1022 of 1022. Before my change 1014 of 1016; the two in `shell-other-user.test.tsx` were time limits, alone 5 of 5.
- Server on a database of its own, one worker: `test/signup` and `client-ip.test.ts` 99 of 99 after the last change; `test/auth` 444 of 444 and
  `network/ranges.test.ts` green before the change to the one server test file.
- `tsc` of client and server, biome on the changed code files, `pnpm check`: ok.
- Not run: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`. The browser run was the development server with a faked API, not the real stack.
- Left behind: nothing. Database `erp_rev_si` dropped, development server stopped, `/home/user/tui08-mainref` clean, nothing committed.
