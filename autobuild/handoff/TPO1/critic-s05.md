# TPO1: reading of S05, S14, S11 and S12b (tree at dfca13fd4, S04b unfinished)

**Verdict**
- **S14** is ready as it stands.
- **S05**, **S12b** and **S11** need the sentences below first.
- There are eleven findings: four MUST (1, 5, 6, 9) and seven SHOULD.

I edited nothing and ran no test, server or database command. Every order of events comes from reading, not from a run. Paths are relative to `/home/user/System_infra`.

## TPO1S05

**1. MUST · A Google sign-in can have an end, and the brief says it has none.**
- **Where:** `autobuild/steps/TPO1S05.md:32` and `:43-44` ("Only `linkedin_social` says so … Google's refresh token has no fixed end"); `docs/research/posts-sign-in.md:99`. `docs/research/advertising-sign-in.md:28` already says otherwise.
- **What goes wrong:**
  1. A person grants access for a limited time.
  2. Google's code exchange names `refresh_token_expires_in`, and we drop it.
  3. `refresh_ends_at` stays null, so the 30-day and 7-day warnings never come.
  4. On the last day the renewal gets `invalid_grant`, and planned posts fail without warning.
- **New sentence:** "`google_business` has a dialect with one member, `refreshEnd: true` (PKCE stays on): Google names `refresh_token_expires_in` when a person grants time-based access, in the answer to the code exchange; a renewal without it keeps the stored end. Without the member the column is null. Correct the row 'Refresh token' of docs/research/posts-sign-in.md. `google_ads` stays without a dialect."
- **Basis:** documentation, fetched today.
  - https://developers.google.com/identity/protocols/oauth2/web-server: "This value is only set when the user grants time-based access."
  - https://developers.google.com/identity/protocols/oauth2: "The user granted time-based access to your app and the access expired."

**2. SHOULD · Nobody is told to give `google_business` a revoke address.**
- **Where:** `TPO1S05.md:32` does not name `revokeUrl`. `TPO1S08b.md:80` expects one request to `/revoke`, but S08b does not own the connector file.
- **What goes wrong:** a builder who follows the table leaves it out. After a removal the grant then lives on at Google, or S08b has to change a file it does not own.
- **New sentence:** "`google_business` has `revokeUrl: 'https://oauth2.googleapis.com/revoke'` as `google_ads` has (TPO1S08b decides when it is used); `meta_social` and `linkedin_social` have none, and the comment says why."
- **Basis:** read in both briefs and in `types/google-ads.ts`.

**3. SHOULD · Two rules disagree about a second sign-in with a broken end.**
- **Where:** `:42` ("a stored end stays") and `:83` ("at the sign-in … the stored end unchanged") against `:45` ("a new sign-in replaces it, also with null").
- **What goes wrong:** somebody signs in again and the answer holds a broken value. Under `:83` the new sign-in keeps the end of the old one. S09 then shows and warns of a wrong date.
- **New sentence (replaces both):** "At a sign-in a value that counts as not named stores null, also when an end stood there; only at a renewal does the stored end stay. The test has a second sign-in with 0 over a stored end: null."
- **Basis:** read. That LinkedIn ever sends 0 at a fresh sign-in is not shown.

**4. SHOULD · The vendor's `scope` text goes into the audit row word for word.**
- **Where:** `packages/server/src/connectors/oauth/flow.ts:418` keeps any well-formed words, up to 4,096 characters. `oauth/store.ts:264-268` writes them into the audit row. `TPO1S05.md:86` promises no vendor text there.
- **What goes wrong:** a test with a needle in `scope` fails on right work; without that needle the promise is unproven.
- **New sentence:** "For the three posting connectors the row and the audit entry hold only scopes the connector asked for: what the answer names beyond them is dropped (LinkedIn may give one text with commas: split it for these connectors only). A needle in `scope` is in the test; the other connectors stay as they are."
- **Basis:** read in code. The harm is small, since scopes are no secret.

## TPO1S14

No finding. I checked these against `start.ts`, `callback.ts` and `routes/oauth-callback.ts`:
- All refusals of `finisherOf`, the outcomes after the take, and the box's three members.
- The two product callers of `startOAuthFlow`: `procedures/connections.ts:160` and `schedule/calendars/link.ts:199`. I found no caller in advertising's own code.

## TPO1S12b

**5. MUST · In production the staff process will know no kind, and nobody hears of it.**
- **Where:** `TPO1S12b.md:38` and `:41-43`.
- **What the code says:**
  - The tick runs in `apps/admin/server/worker.ts`, which calls `registerStaffJobs()` and never `registerServerJobs()`.
  - S08 hangs `registerPosts()` only into `registerServerJobs()` and `createApp`.
  - `packages/server/package.json` has no export for `posts/expiry.ts`, and the brief's "Owns" does not name that file.
- **What goes wrong:**
  1. TPO6 registers `comments` where posting registers everything else.
  2. All its tests pass, since they register in their own process.
  3. In production the sweep finds no function, counts the entry in `detail`, and leaves `errors` empty.
  4. The comments outlive their legal hour in every closed company and every company without the feature.
- **New sentence:** "Owns also `packages/server/package.json` (one export, `./posts/expiry`) and one function `registerExpiryKinds()`, called by the staff worker and by the admin app before the first tick (empty in this track); a test starts from the staff side's own entry and compares the kinds it knows with the keys of `EXPIRY_TABLES`. `Plan changes needed:` tells TPO2, TPO6 and TPO7 to register there, not in `registerPosts()`."
- **Basis:** read in code and briefs. That TPO6 would use `registerPosts()` is inferred.

**6. MUST · `answerOf` cannot go around each slice, because the slices are inside `empty`.**
- **Where:** `TPO1S12b.md:53` ("around each slice and each read, never around the visit") against `TPO1S12.md:36` (`empty(db, { all, left })` empties "in slices, each its own `commitChange`"). S12b may not change S12's file.
- **What goes wrong:**
  1. The sweep can only wrap the whole call.
  2. A company with 8 s of work gives `NoAnswer` after 5 s.
  3. Its database counts as silent. On a shared database every other company there is passed by in that tick.
  4. The first `empty` goes on in the background without the lease.
- **New sentence, in S12 and S12b alike:** "One call of `empty` does at most one slice, one `commitChange` of at most 500 rows, and answers `{ more, earliest }`; the sweep calls it again while `more` is true and `left()` allows, with `answerOf` around each call."
- S12b's own test functions must follow the same rule. S12 is built first, so its brief has to change now.
- **Basis:** read. The effect on neighbours follows from the pattern in `experiments/walk.ts:107-113`.

**7. SHOULD · One look at `deletionRunning` for each visit is too early.**
- **Where:** `TPO1S12b.md:54` and `:90`.
- **What goes wrong:**
  1. The sweep asks, the answer is no, and it empties for several seconds.
  2. The lifecycle loop, which runs beside it in the same worker, claims the deletion, keeps the tail of the audit log and purges.
  3. A late slice commits an audit row for a company that no longer exists.
- `staffTenantDb` guards the same race with a second look (`packages/server-admin/src/tenant-access.ts:137` and `:160`).
- **New sentence:** "`deletionRunning` is asked before each slice, not once a visit, and once more after the last one; a yes ends the visit without touching the entry. The test claims the deletion between two slices: no further slice begins. A slice already under way can still commit: say so in the comment and as a `For Fable:` line."
- **Basis:** the pattern is read in code; the race itself is inferred.

**8. SHOULD · What is overdue for hours raises no alert.**
- **Where:** `TPO1S12b.md:41-43` and `:53`. A kind without a function shows only in `detail`; a failing company leaves a log or error report. No brief has a rule for entries that stay due.
- **What goes wrong:** a dedicated database is unreachable for days, or finding 5 happens. The legal hour passes and staff see nothing in their alerts.
- **New sentence, best in S11**, which already owns `posts/alert.ts` and the list of rules: "A second rule, `post_expiry_overdue` (critical, tenant, 300 s): entries with `due_at` more than 6 hours ago whose `put_at` is more than an hour old, with company and kind; a busy company whose entry stays fresh is not covered, say so in the comment."
- The condition needs `put_at`, because a busy company's `due_at` is never raised although its rows are gone.
- **Basis:** read. The two times are my proposal.

## TPO1S11

**9. MUST · X charges a read for each post returned, not for each request.**
- **Where:** `TPO1S11.md:27-28`, `:63` ("a paged answer writes one row a page") and `:68` ("the network's own bill is at most `used`"). The value is in `packages/posts/src/rules/x.json` (`read: 5000`).
- **What goes wrong:** a look reads a page of 100 posts. We reserve 0.5 US cents and X bills up to 50, so the bill can pass the ceiling a hundredfold. KPO15 still reads 0 if its pretended network bills per request.
- X has no connector before TPO15, so no customer is hit yet. This step fixes the form of the reservation, though.
- **New sentence:** "`price.read` is the price of **one resource returned**: a read reserves it times the most rows that request can bring, from a closed table in costs.ts by network and operation; without a row there the operation is `cost_unknown`. The test network has 1, and 100 in one case. `Plan changes needed:` tells TPO15: X bills 5,000 a post but 10,000 a user (probably `accounts` and `facts`) and 10,000 a delete, which the rule file does not hold; and TPO1S09b: its pretended network bills by rows."
- **Basis:** documentation, https://docs.x.com/x-api/getting-started/pricing: "Charged per resource returned in the response"; post read $0.005, user read $0.010, "Interaction: Delete" $0.010. That `accounts` and `facts` are user reads is inferred.

**10. SHOULD · `post_cost_end` has no time limit, and the answer of a sent post waits for it.**
- **Where:** `TPO1S11.md:29-31` limits only `begin`. The sender awaits `afterAttempt` (`connectors/send/send.ts:117`), and the platform pool sets no statement timeout (`packages/db/src/platform-api.ts:145-168`).
- **What goes wrong:**
  1. The post is public and the network has answered with its id.
  2. The platform database hangs in `end`.
  3. The job is killed at its limit before it stores the id.
  4. The post counts as unsure although we had the answer.
- **New sentence:** "`end` is waited for at most 2 s, in `afterAttempt` and in `beforeAttempt`; then the call goes on, one log line with our id, not repeated, and it counts as booked in full. Test: an `end` that hangs: the answer is `answered` within 3 s."
- **Basis:** the missing limits are read in code; the order is inferred.

**11. SHOULD · The alert about an excess would never close.**
- **Where:** `TPO1S11.md:36` gives the condition `excess_micro_usd` above 0 without a period.
- **What goes wrong:** settled rows stay in `post_costs`. The engine closes an alert only when its rule no longer returns the key (`packages/server-admin/src/fleet/alerts.ts:736-742`). One excess therefore stays open for good, and each later month adds another.
- **New sentence:** "One condition for each purpose and month, the month now and the one before it only (UTC), with the sum of the excess; the key is `<code>:<purpose>:<month>`. An excess of two months ago raises nothing, and its alert closes."
- **Basis:** read in code.

## Points that hold
- **S05:** the files, functions and tests I looked up exist. `oauth-golden.test.ts` goes by the keys of its file, so new connectors do not break it. LinkedIn's refresh page confirms the brief on the end, the sample numbers and `invalid_request` for a dead token.
- **S11:** the order of row, reservation and switch fits `send.ts`. A 401 followed by a repeat gives two reservations. Unit and month agree with S04b's brief.
- **S12b:** the race of put, write and sweep is closed as described, given S12's limits. The sweep sees all four ways a feature goes, since `tenant_runtime` reads plan and overrides live. The lock order holds against `post_expiry_put` and `deleteTenant`.

## Not read
- S04b's unfinished code; I took its brief as the truth.
- In full: the briefs S06, S08, S08b, S08c, S09, S09b, S09d, S13 and S15 to S21, which I only searched. The `critic-*.md` files I searched for these four steps and did not read whole. The two attack test files S14 names I did not read.
- Meta's pages: I took its facts from `docs/research/`. LinkedIn: only the refresh-token page.
- Any restore of a whole database from a backup, which could bring back rows whose entry is gone. No brief I searched speaks of it.