# Plan review, track TPO1

Two rounds, four critics, all Opus at high, none of whom had written the plan. Written by the planning agent, which checked each finding against the code before applying it. Nobody ran a test: every statement about code comes from reading.
Round 1: A = architecture, C = model, effort and cost, D = step design. Round 2: R, one critic over the corrected plan. Step names are those of the plan after round 1: S12b went into S12, S19 into S18; S08b and S09c are new.

## Round 1, architecture

| Finding | Weight | Done | Where, or why not |
| --- | --- | --- | --- |
| A1: a living sign-in that no longer covers a page leaves its channel active for ever | MUST | applied, then changed by R5 | S09: `account_missing`; S06: `test` answers for every channel of the connection; S09c: histories |
| A2: a dead token turns only the channel that met it; a notice per channel | MUST | applied | S08: `channelsDown` by connection; S09: one notice for each turn |
| A3: the moved sender has no place for a reservation per attempt; a 401 whose renewal fails would be booked as 0 | MUST | applied | S01: `beforeAttempt`, `afterAttempt`; S07: the switch in the first; S11: begin and end, and the case of the 401 |
| A4: the door does not know the operation, so it cannot price it | MUST | applied | S07: `op`, and `plan` for the price with a link |
| A5: the recording that proves advertising unchanged is not kept | MUST | applied | S01: `moved-golden.json` is committed and protected in every later step (same as D5; one name) |
| A6: the frozen test expects both roles as `grantees`, and these functions are for one | MUST | applied | S04, S04b: third answer in `grantees`, named as a changed clause; the gate looks for the five names in the test and in tenancy.md |
| A7: missing permissions are refused in the offer only | MUST | applied | S06: `permission_missing` in `add` and `test`; S07: the one list `needs` in networks.ts |
| A8: revoking before the change can kill a sign-in that is kept | MUST | applied | S08b: decided and deleted under the lock, revoked after the commit |
| A9: the old notice to over 200 admins rolls the turn back | SHOULD | applied | S09: the same cap in `markRefreshFailed` |
| A10: nothing says where posting hangs in its hook | SHOULD | applied | S08: `registerPosts()`, called by the worker's and the app's start, with a test of both |
| A11: nothing enforces `withExpiry` | SHOULD | applied | S12: `EXPIRY_TABLES` and a scan with planted writes |
| A12: the question that names how many companies a switch touches | SHOULD | applied | S10: the count in `posts.status`; S17: the question |
| A13: the event `posts.channel.lost` is missing | SHOULD | applied | S08 writes it, S18b searches it |
| A14: `sendForSignIn` has no pace key | SHOULD | applied | S07: `post:sign-in:<connection id>` |
| A15: `connections.remove` stops revoking without telling | SHOULD | applied differently | S08b: the second form (only where a posting connection is involved, the kept grant in the audit row), widened to both directions: else removing `google_business` would end `google_ads` |

## Round 1, model, effort and cost

| Finding | Weight | Done | Where, or why not |
| --- | --- | --- | --- |
| C1: the last Fable review is pointed at its own step's diff | MUST | applied | S18: the subject is the whole branch, with the command; the gate looks for the lines `Q1:` to `Q14:` |
| C2: its questions miss half of sign-in, permissions and isolation | MUST | applied | S18: fourteen questions, each with steps and files |
| C3: S06b, S07, S10, S14 change permissions, isolation or sign-in with an Opus review only | MUST | applied | the four are reviewed on Fable at high; every other review writes `For Fable:` lines |
| C4: S19b may repair code nobody reviews | MUST | applied | S19b is read-only; a wrong change is `STATUS: BLOCKED`; `autobuild/RUN.md` says who repairs it |
| C5: S13 and S02 on a cheaper model than the table allows | MUST | applied | both Opus at high (same as D12) |
| C6: S14 and S18b on a dearer model than needed | SHOULD | **not applied** | the coordinator's decision: S14 is sign-in and S18b is the proof that nothing leaks |
| C7: move `posts.costs.set` and the costs of `posts.status` to S10 | SHOULD | applied | S10, S11, S17 depends on S10 only |
| C8: Fable reads 5804 twice | SHOULD | applied | S04b is reviewed on Opus; S11's Fable review takes 5804 and its attack list over |
| C9: merge the attack step and the review step | SHOULD | applied | leak test (S18b) first, then S18: cases, repairs, review of the whole branch |
| C10: merge S12 and S12b | SHOULD | applied | S12 |
| C11: S08 holds two subjects | SHOULD | applied | S08 (going down), S08b (reuse, removing, revoking) |
| C12: "side by side" cannot happen: one builder at a time | MUST | applied | the sentences are gone; only quick suites run together inside a step |
| C13: K1, K2, KPO11, KPO15 run too often | SHOULD | applied | K2 in S13; all four in S18's gate and once in S20 |
| C14: repeated verify work; `RULES.md` says four minutes | SHOULD | applied differently | S20's gate runs one full verify and no typecheck, lint, check or licences beside it (with D1); `RULES.md` is build tooling and stays, so each brief says how long a run takes here and that its own rule for reviewers holds |
| C15: unbounded reading lists | SHOULD | applied | every report has the lines `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`, checked by the gate; S18, S20, S21 read them by one named `grep` |

## Round 1, step design

| Finding | Weight | Done | Where, or why not |
| --- | --- | --- | --- |
| D1: the acceptance gate never runs `pnpm verify` | MUST | applied | S20's gate runs it (3,600 s, alone); its builder does not |
| D2: S20's brief asks for what its gate forbids | MUST | applied | S20 repairs nothing and writes no DECISIONS line; choices go to S21 through `Open points:` |
| D3: the browser suite may hit its time limit | MUST | applied | S15 to S17: at most 50, 30 and 40 s, measured and checked; S20 runs the suite directly and counts (`autobuild/steps/tpo1-e2e.mjs`); the limit in suites.json stays |
| D4: the rule for a K1/K2 time miss has no effect and invites a wrong pass | MUST | applied | the sentences are gone; 1,800 s only stops a hang; the plan's notes say what the readings are judged by; the track session's rule is in `autobuild/RUN.md` |
| D5: the recording has no file | MUST | applied | as A5; `wire-types.ts` stays word for word |
| D6: `@erp/server` may not import `@erp/posts` | MUST | applied | S07: dependency, lockfile, import rule, and who may import the stand-in |
| D7: the pretended networks cannot pass the door | MUST | applied | S07: `hostsOf`; S07c adds the fake's hosts under its three conditions; only the four networks with a connector |
| D8: no seam for priced tests and planted faults | MUST | applied, partly differently | S07: `setPostNetworkForTests`, `postSeams`; S08, S09, S11 add points by name; the faults of the lock and of the null ceiling replace the SQL function in the measure's own database, since they sit there |
| D9: the acceptance readings never reach docs/KPI_LOG.md | SHOULD | applied | S21 writes six rows, checked |
| D10: test filters leave out tests that pin the change | SHOULD | applied | checks of S03, S09, S13 |
| D11: S12b does not depend on 5804 | SHOULD | applied | S12 depends on S04 and S04b |
| D12: S13 and S02 below the table | SHOULD | applied | Opus at high; S13 not split, it keeps the size rule |
| D13: S09b is too much for one session | SHOULD | applied | S09b (runner, KPO15), S09c (KPO11) |
| D14: state files and steering function without owner | SHOULD | applied | S07c: tools/e2e/reset.mjs and `e2e/posts-networks.ts` with its functions |
| D15: S09 changes files it does not own | SHOULD | applied | S09's Owns; opening the list writes the row of 5806, once an hour |

## Round 2

| Finding | Weight | Done | Where, or why not |
| --- | --- | --- | --- |
| R1: the hooks' contract lacks the reasons posting needs, and says nothing of the read of a Page's token | MUST | applied | S01: `reason: string` in the neutral half, a refusal comes back unchanged, the read is an attempt of its own |
| R2: hosts, `asksForPageToken` and the rule for `me/accounts` stay in advertising, and S07 needs them | MUST | applied | S01: hosts become an argument, the two rules move; S07 reads them there |
| R3: a 401 after our own renewal looks like a new sign-in for ever | MUST | applied | S01: `tokenSince`; S09: compared with `connected_at` and `refreshed_at` under the row lock, with both cases |
| R4: the priced test network cannot send: `x` has no rate | MUST | applied | S07: `vendor` in the seam, with a case; S11 and S09b use it with a pace scope of their own |
| R5: one short list would stop a good channel; the period is too long for two answers | MUST | applied | S09: `blocked` at once, missing twice 10 minutes apart; the period 10 hours in place of the design's "daily" (DECISIONS line in S09); S09c; SPEC Q58.107. For a network with a price the due time of 19 hours is an open point for TPO15: none can have a channel yet |
| R6: no step turns posting on in a browser workspace | MUST | applied | S07c: overrides in the seeded workspace `gallery`, checked by the gate; S03, S15, S16 say so |
| R7: the browser figure is out of date | SHOULD | applied, the figure only | S15 to S17: 1,961 s with 199 tests; the faster ways through other tracks' files stand in `autobuild/RUN.md` as something to ask those tracks |
| R8: the count's floor is five tests too low; a split byte can lose a line | SHOULD | applied | `tpo1-e2e.mjs`: 196 (confirmed with `playwright test --list`), UTF-8; RUN.md: read it again after each merge of `main` |
| R9: leftovers in S04b, S10 and SPEC | SHOULD | applied | S04b's last line, S10 protects 5804, SPEC: 5800 to 5807 and the period |

The critic of round 2 judged that S07 and S12, the two largest build steps, can each be built whole; both stay whole.

## The suspicions about existing code, tested

Results: `autobuild/reports/TPO1.proven.md`. What lies outside this track: TPO1-F1 to F6 in `autobuild/FINDINGS.md`.

| Result | Done | Where |
| --- | --- | --- |
| H-P7: an unknown platform name silences the wrong-account alarm of every platform once 5801 opens the names | in the brief, with a test | S02: the rule changes in the same step and commit as 5801 |
| H-P1: over 200 admins a refused renewal is never marked | in the brief, with a test | S09: the notice of `markRefreshFailed` is cut at 200 |
| S-P3: a 401 can arrive while a new token is already stored | in the brief, with a test | S09: the refused token is compared under the row lock |
| S-P6, S-P7: twenty live sign-ins, unfinished connections without bound | in the brief, with tests, for posting only | S06: at most 5 a network, nothing left behind after a refused start; the limit of twenty stays |
| S-P1, S-P2: a revoke reaches further than one connection | S-P1 only where a posting connection is involved; the rest stays open | S08b says what it does not repair (TPO1-F1, F2); S18 knows the findings |

## The vendors' own pages, read on 24 and 25 December 2026

Facts and keys: `docs/research/posts-sign-in.md`. Not reviewed again by a critic.

| Fact | Where it changed the plan |
| --- | --- |
| Meta: 190 with subcode 492 is a lost role on one Page, not a dead sign-in; missing rights and throttling are neither, at no network | S07d decides what a dead sign-in is (`deadSignIn`), whatever a wire says; S09 turns only that channel; S09c |
| A list can be short for hours (a hint, no official page) | S09: the account itself is asked by its id before it counts as missing; without an answer nothing is turned. This replaces R5's "twice, 10 minutes apart"; the period stays 10 hours |
| Only Instagram, TikTok and X have `facts` in the pretended wire | S07c adds it for the other three; S09's test asks it of every real wire; TPO10 to TPO12 have to bring it |
| Nobody can untick one permission in our three sign-ins; whether a system-user token may ask Meta for its rights is not on any page | S05, S06, S07, S08b: only Meta is asked; when it refuses the question, our own sign-in relies on the listing, a reused `meta_ads` does not |
| `business_management` belongs into Meta's configuration, "required" or "may be required" | S05, S07 (`wanted`), S21: wanted, never a reason to refuse |
| LinkedIn lists a page once per role; Google's place needs its account | S06: pages merged before judging; S09: the parent refreshed; S05: three API hosts in a fixed order |
| LinkedIn does not promise a refresh token | S05, S09, S09c: 60 days, warnings count from there |
| Google's `hasVoiceOfMerchant` is false during a review too | S09: a note, no turn; S16 shows it |

## Two adversarial readings of the briefs, 25 December 2026

One read the sending (S05, S07, S07b, S07c, S10, S11), one the database (S02, S03, S04, S04b). Each gave 14 findings with an order of events. All were checked against the code and the design; each that held has its test in "Done when". Not read again by a critic.

| Finding | Where it changed the plan |
| --- | --- |
| The door believed its caller: wire, request, operation, features | S07d (new): the server builds the request from a closed list and reads the account itself, unknown is refused. S07: network, switch and feature from the channel's row |
| Status, switch and seal were asked once, minutes before the request | S07: again before every renewal and attempt; S10, S11: the switch last, ten seconds to the moment of leaving, two clocks |
| An upload box fitted another channel of the same company; a file could add a member to a form | S07b |
| The fake could answer a developer's real sign-in and write its token | S07c: only values it invented itself |
| LinkedIn's end of 0 seconds marked a good sign-in as failed | S05: counts as not named |
| Change of the month: a ceiling set to 0 was lost, a settled id was a free pass | S04b, S10, S09b: one lock for each purpose before the month is read; a settled id raises; the change names its month |
| A price above the reservation | the design reserves the most it can cost and says nothing of more: booked as it is, the excess in a column of its own, S11's alert names it |
| `rev` started at 1 again after a deletion; a switch of one company could carry another's id | S04 |
| Pinned lists and counts that break when a table or a key comes | S02, S03, S04, S04b: the files are in "Owns", with the reason |
| `'removal'` for `look` | the decision said "only the removal operation"; design section 6 also needs the look for a removal. A look can only read, so S07 takes both and refuses every other |

S07 grew too large for one session: S07d (pure rules, no request leaves) comes before it, so that no door without these checks exists in between. The Fable review of S07 takes S07d with it.

A fresh reader then checked the changed briefs: ten findings, each checked against the code, all applied (S02, S03, S07, S07b, S07d, S09, S10, S11, S18). Two went further than proposed: an upload can also be the step that publishes (`lastPartPublishes`), and `readPrepare` needs the same opened addresses as `prepare`, so the door opens them for both and reads the answers itself (S07b); the refused read of a Page's token hands on the status too, since a 401 without a code must not look like a field left out (S07, S07d). The briefs are frozen from here on, except for what a build proves wrong.

What TPO1S01 found while it was built (six lines `Plan changes needed:`) is in the briefs of S02, S07, S07b, S09 and S11 and in every brief's time for the full verify. Every file a check of `plan.json` demands was compared with its brief: `connectors/send/index.ts` (S01) and `routes/posts/page.tsx` (S17) were not named, and TPO1S20 did not ask for the review of TPO1S07d.

A reader of its own read S07b (uploads): three MUST and five SHOULD, all checked against packages/posts and connectors/send and applied. `done` and box became one value (a digest in the box), what the door answers is written out, the upload hosts are a table of ours (Facebook's Reel and YouTube would have been shut out), a 401 without a token is `address_gone` and no dead sign-in, and `bytesOf` is asked for files of the plan only. The box is a step of its own, S07e, before S07b. The change to `checkMetaMembers` planned before was not needed and is out: no wire of Meta sends bytes.

A reader of its own read milestone 3 before its build (TPO1S06 to S09, S12, S13): 14 findings and 7 small ones, all checked against the code and applied. The largest: a refused renewal comes while the access token still lives, so a listing brought the dead channel back without a word; answers were written over what happened since the question. One function (`channels/answer.ts`, S06) now writes every status that follows an answer. S06 and S09 were full, so `connect` became S06c and the notices S08c. Decisions of the coordinator: `customize` for `connections.*` on sign-ins of posting (S13), pausing and removing with `posts.core` alone (S13, against the design's table), no old consent after a removal (S06, S08b), unused sign-ins go after 7 days (S08b, S09; the design names no time).

A last reading of the rewritten briefs: four MUST and five SHOULD, all checked against the code and applied. `check_due_at` (S03) keeps "asked at" apart from "due at"; `add` no longer ends a pause (S06); a take-over raises the connection's version, since the audit row comes too late (S06c); the signatures of S08 carry the actor and whom to tell; the roles are read in one read (S08c); two `add` at once leave no unused sign-in (S08b). S09 was too large: S09 decides what an answer turns, S09d is the job. The briefs are frozen: later changes only from what a build proves.

A reading of S03, S09 and S09d after the split: S03 ready, four MUST and one SHOULD, checked and applied. An answer is due again after 2 hours, not 9, else a channel added between two ticks could wait 29 hours; `again` is read from the rows; `checkConnection` writes both columns after every outcome and gets the end of the run. Decision of the coordinator: the door gives reads 5 s and everything else 15 s, from its own table (S07).

Five readings on 25 December, all checked against the code and applied. (1) The door (S07d, S07, S07e, S07b): the host of the request decides whose token goes along, a network that is not ready is answered before its wire is looked at, an upload address may leave in no value of an answer. (2) S06, S09, S09d and S09c, four MUST and four SHOULD: an answer no longer revives a channel that another call turned meanwhile; Facebook and Instagram are asked each for itself; the check knows the real end of its run and keeps one chain a company; taking unused sign-ins away became S09e. (3) The corrected briefs, no MUST, five SHOULD: a dead sign-in also raises `version` of paused and lost channels; `account_missing` without a channel turns nothing; `not_built` counts as answered; a wanted look that starts a moment early is not lost; the 7 days are asked again under the lock. (4) The built sender, five repairs before posting uses it: S01b, reviewed on Fable. It is the only step besides S01 that changes `moved-golden.json`: five rows "401, then the seal", where a token request used to leave under a seal; the gate compares every other row with the recording of S01. One proposal was changed: asked in `exchange`, the seal would also have replaced the 401 of tokens that have no renewal, so it is asked where the token request leaves. (5) S01b and the last edits, one MUST and three SHOULD, applied: what is answered while another process holds the lease; the policy is checked before the read of a Page's token too; the seal holds the renewals a send starts, not those of the jobs.

Read against `main` 8a8fd3a7b on 25 December, before the merge. No step falls away and none is new. S03: the pinned counts are 66 and 64, and `version` of a `keep` table needs no entry in the lists of a restore. S04, S04b, S10, S12: `main` has one lock order for a tenant, its row first; the deletion already removes our kind of rows after it, `posts.switch` calls `lockTenant`, and the order of tables in 5801 (`ads_alarms`, then `ads_pace_tenants`) is still that of the deletion, which touches neither `ads_pace` nor `ads_holds`. S04: `post_network_note` takes no id and needs its own isolation case. S10: both lists `OWNER_BY_DEFINITION`, now in the step's gate. S13: `posts` in `NAMESPACES`; no earlier step writes texts there (the notices of S08c have a catalog of their own on the server). S15 to S17: late answers after a change of user; the browser seconds fell from 180 to 120, because the suite would stand at about 2,090 s before this track and has differed by 200 s between containers. S18: its new isolation file asks for the whole self-test of K1 once.

Orders 871, 874 and 877 of 25 December: one review on Fable a change, before the merge. For this track that is TPO1S18, over the whole branch. S01b, S06b, S07, S10, S11 and S14 are reviewed on Opus at high (this replaces rows C3 and C8 above), and what they were to look at stands in the questions of S18. S08c no longer builds the notice to more than 200 administrators (TPO1-F3, chain F). 5808: S06 never writes an empty name, S06b bounds `org_unit_ids` and refuses an unknown unit instead of leaving it out, S06 and S08b clear the consent in one statement, S08b counts the uses of a connection by its own query under the lock.

Read against `main` 1a94b9df1 on 25 December. S04: `deleteTenant` moved (lines 223 to 308) and can be undone whole (`SHELF_BUSY`); new rows of the threat model are `CF-TPO1-<n>`. S04b: nothing. S10, S17: `main` refuses a text typed by one staff member under the session of another (`other_staff`), so `posts.switch` and `posts.costs.set` take `staffId`, and each `CONFLICT` names its reason. S12: a deletion has a waiting state and a mark for the begin of the removal; the sweep goes by `deletionRunning` as before, and opens a sleeping dedicated database only for work that is due.

Second half against `main` 1a94b9df1 (25 December). S09, S09d, S09e: `again`, `loop`, `endsAt`, the 20 s, the 12 s of the drain, one place a company in `bulk` and the lost claims are as the briefs say; new is that a dedicated database sleeps, so both schedules go without `mayWait` and wake it. S12: the 30 s of a worker hold, but a frozen process could write a row 5 minutes after its entry, since its monotonic clock may stand still: `withExpiry` now asks the wall clock too, and refuses where the transaction limit is off or over 180 s. S07c: the features of `gallery` stand in `tools/seed/gallery.mjs`, pinned by a test. S13: `posts` comes after `imports`, and 15 codes of a failed sign-in have their sentence already. S15, S16: built on the settings pages of TUI06 (`PageFrame`, `useReturnFocus`, `ConnectButton`, `e2e/journey.ts`). S06, S06b, S08b, S21: 5808 as committed; `automatic` stands apart from the consent, so TPO5 must ask for it.

A critic of the briefs changed for `main` 1a94b9df1 and 5808 (25 December): three MUST and five SHOULD, all checked against the code and applied. S18 adds the cases (F3) or is blocked, with a check in its gate, and Q8 asks for S08c, S09, S09d and S09e. S06b, S13, S16: `set` takes `'everybody'` or at least one branch, never an empty list, and an archived branch may stay but not be added. S09d: nothing through `ctx.commit`, which would end a wanted look as `skipped`. S12: both clocks are read before the put is sent and compared at the start and the end of `apply`; the highest transaction limit is 60 s, not 180, since a process that stands still adds the limit once more before Postgres ends it. S12 is two steps again, the writer (S12) and the sweep (S12b): this replaces row C10 and the word of round 2 that S12 stays whole, since the brief has grown to the longest of the plan and its two halves live in two packages with a race of their own each; the sweep takes only kinds it has a function for. S17: *on* asks for a reason too, and the component test is in the gate.

The briefs were read again against TPO1S04 as built (fdc83e19a). S04b: month and times are read after the last lock (an insert that waited stores what was computed before); the row in the isolation world is settled and of a past month; five names answer `erp_client` alone. S10: a failed call of `post_switch` throws and is off. S12: only the client's process can put. S12b: `settled` decides about the entry only, never about the rows (CF-TPO1-2), one look a tick, `looked_at` is the time of the read. S18: Q7 asks for the order of the locks of 5805 and 5804, Q11 for repeated puts. S11 needed nothing.

A critic of S05, S14, S11 and S12b (25 December): S14 ready, four MUST and seven SHOULD for the others, all checked against the code or the vendor's page and taken. S05: a Google sign-in can have an end (`google_business` gets a dialect of `refreshEnd` and `onlyAsked`, PKCE stays), its `revokeUrl` is named, a new sign-in always replaces the stored end, and only scopes we asked for are kept; S06 writes the end with `add`, S08c knows sign-ins that are short from the start. S12 and S12b: one call of `empty` is one slice, the staff side registers the kinds itself (the critic wanted a call in each entry; a call inside the part cannot be forgotten), a deletion is asked for before each slice. S11: a read is reserved by the row, `end` waits 2 s at most, the alert on an excess closes, and a second one tells of overdue entries. 5804 needs no change: it takes a reservation of up to 1,000,000,000. S10 bounds the time its transaction may hold the lock of a ceiling. Restores: one company is held by the restore kind of the tables, whole databases by a command and a line in the runbook.

`main` a6d7bb39b (25 December) against S06 to S21: TPO9's package is final and changes two of our rules, both in S07d: a body that is no JSON is `unclear`, never a dead sign-in, and the pretended networks' codes are a closed list our table has to hold. The new shell makes the channels page a file of `screens/` with an entry in Settings; S15 registers it with one call on the server and may change nothing else there. S15 and S16 stay two steps on Sonnet: the route, the table of addresses and the hand-made pictures fall away, one call, one test table and one file of pictures come in their place. S21 extends TPO9's section "Add a network for posts" and writes no second one. The full verify runs in parts, since two test workers can take it past the 7,200 s of a background command: a red part makes the whole run red, only a run that was cut off goes on, and TPO1S20 takes all parts on one commit with a clean tree. The browser suite runs in GitHub's three parts until "repairs 23" are in `main`.
