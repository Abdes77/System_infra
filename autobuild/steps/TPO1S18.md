# TPO1S18 · Attack cases, repairs, and the independent review of the whole track

## Outcome

The attack cases of design section 9 that belong to this track hold when they are played against the finished whole, what they find is repaired with a test, and somebody who did not see the work has read the
whole branch as an attacker before it is merged (`docs/REQUIREMENTS.md` section 12).

## Read

- docs/design/part-58.md section 9, cases 1 to 4, 16a, 18, 18b
- packages/server/test/isolation/advertising-transport.test.ts (form, `fingerprints`), packages/server/test/isolation/oauth.test.ts; packages/server/test/posts/support.ts
- of the earlier reports only what this prints: `grep -nE '^(Open points|For Fable):' autobuild/reports/TPO1S*.md`

## Owns

- packages/server/test/isolation/posts-channels.test.ts; packages/server-admin/test/posts/attack.test.ts
- the new isolation file takes `it` and `casesEnded()` from packages/server/test/isolation/cases.ts when its cases share a world and run jobs: a case that runs out of time must not go on writing into the next one's
- repairs in the track's own files, each with its test, shown line by line in the report

## Do not change

- Tests, to make them pass; limits; the frozen lists. A finding that needs a new design is not patched: `STATUS: BLOCKED`, with the test that shows it.

## The cases

1. Every procedure and every job payload with B's channel, connection and target id; B's box copied into A's row: `NOT_FOUND` or `wrong_account`, both companies unchanged, nothing at the gate.
2. `add` with an account the sign-in does not list; two people of two companies who may both post for one page: each has its own channel and its own token.
3. A wire that asks for another account or host, with every way of naming it that TPO9's wires know, and the real `google` (`@erp/posts-wire-google`) with another `accounts/<a>` beside the right place, which that wire itself does not notice; the real `facebook` and `instagram` (`@erp/posts-wire-meta`) with a post `<foreign>_<n>`, which that wire does not notice either, and with a comment, a Reel, a picture or a container of another channel; the real `linkedin` (`@erp/posts-wire-linkedin`) with a post, a comment and a picture of **another page of the same person**, whom LinkedIn itself would not refuse; two companies with connections of the same Meta app; an app secret of the wrong connector.
4. The callback for the three connectors: finished by another member, another company, on another host, twice at once; `customize` taken away between start and finish: tokens may be stored, but `found` and `add` refuse and no channel turns active.
5. 16a, the platform's half: from the first signal (a call answered `sign_in`, a renewal refused with `invalid_grant`, LinkedIn's 401 with a paused renewal, and with its sentence for a dead token) nothing more leaves for any channel of that sign-in, and `onChannelDown` was called in that same change; a mark `oauth_refresh_refused` that heals by a renewal: nothing leaves until the check or `test` has asked the network; B connects the same page meanwhile.
6. Races of the token: 10 calls of advertising and 10 of posting at once on one reused connection whose token ends in 2 minutes and whose vendor rotates: one `/token`, all answered. A person signs in while a renewal is on its
   way, in both orders, with success, refusal (`invalid_grant`) and a pause (`invalid_client`): the new token stays, no pause is left on it, no failure is marked, the channel is not turned. A connection is disabled during a renewal: nothing leaves.
7. Advertising beside posting: a seal of the vendor holds both; `post_switches` off for `facebook` holds posting only; a flood of posts leaves the reserve to a `safety` call.
8. 18 and 18b, the platform's half, with a kind the test registers: the feature taken away at hour 1, the company closed, the sweep standing still for a day.
9. Read-only policy with `readonly_features: []`, `featuresForRemoval` registered by the test: `remove`, and its `look`, with `'removal'` send and renew; the same with `'now'` do not; `publish` with `'removal'` is a `TypeError`; a feature staff took is missing in both.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. **You never run the full verify and never wait for one**, whatever `autobuild/RULES.md` says: the track session runs it for the group (`autobuild/RUN.md`, "One full verify for a group") and puts its line in.
  Run the commands this step's gate has and the tests of every package you touched, and write in the place of that line, alone on its line, `Verify: shared, not run by the builder`.
- A new file in `packages/server/test/isolation` asks for `pnpm kpi:k1:selftest --whole` once (`docs/HOWTO.md`; 20 to 35 minutes, alone, in the background, waited for with calls of under ten minutes): every planted leak must turn the suite red. When it exits 0, write `K1 selftest: exit 0`, alone on its line, into your report.
- A new test file that mocks, stubs, spies, sets an environment variable or changes module state starts and ends with the undo block of `packages/server/test/connectors/social-connectors.test.ts`; `pnpm test tools/test/vitest-projects.test.ts` proves it. The count baseline is the session's.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report, for the session's run. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S18: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

**Fable at high: this is the independent review before the merge** (`autobuild/COORDINATION.md` section 13). **Your subject is not the diff in your prompt but the whole track**:
`git diff origin/main...HEAD -- . ':!packages/posts' ':!packages/posts-wire-google' ':!packages/posts-wire-meta' ':!packages/posts-wire-linkedin' ':!packages/linkedin-restli' ':!tools/kpi/posts/kpo3*' ':!autobuild'` (the first five are TPO9's, TPO12's, TPO10's and TPO11's, reviewed there; of the wires of Meta and LinkedIn read `src/accounts.ts`, which TPO1S07f and S07g changed). Take the questions in this order; `git log --oneline --grep '^TPO1S07d:'` and so on gives
the commits. Your report has one line `Q1:` to `Q14:` each, with what you **tried**; the gate looks for them. **Nobody on your model has read this track before but for TPO1S01 and TPO1S03**, so take no earlier review as done. Start with the lines `grep -nE '^(Open points|For Fable):' autobuild/reports/TPO1S*.md` prints.

- Q1 (S07d, S07, S07b, S07f, S07g; posts/requests.ts, accounts.ts, transport.ts, uploads.ts, upload-box.ts) Can one company send as another through any id, wire, reused connection, upload address or pace key? Write a wire that lies about its account. Is there a request whose account our reader misses? Is each check made before **each** attempt, or on something that cannot change? At Meta an address can name no account (a comment, a Reel, a container), and at LinkedIn (a post, a comment, a picture) not even the token tells two pages of one person apart: is there an id that stands neither in the ask nor in `done` and still goes out?
- Q2 (S05, S14; connectors/oauth/**, routes/oauth-callback.ts) Can anybody choose where a sign-in comes back to, through the state, the box, the host or the query, finish another's, or use one twice? Is an outcome sent back that is not in the table of S14? Is a renewal or `storeTokens` of an **existing** connector changed?
- Q3 (S06, S06c, S08b; channels/{answer,store,connect,found,reuse}.ts) Can a channel become active for an account the sign-in does not list now, or without the permissions?
- Q4 (S06b; channels/{list,units,set,can}.ts) Who sees and who uses a channel: `yoursOf`, a unit archived or gone, a list of units that becomes empty and so opens the channel, a support sign-in, a preview? Plant a marked word in every column, unit and connection name and read the members' answer as text.
- Q5 (S13; procedures/posts.ts, part-58.test.ts) Does each procedure refuse what `can` and `blocked` say, for every kind of session?
- Q6 (S10; 5807, roles.ts, server-admin/src/procedures/posts.ts) What do `posts.read` and `posts.manage` open, and to whom? `support` reads and gets `FORBIDDEN` from the other two. Does an error, a hang or a strange answer of the switch count as "on"?
- Q7 (S03, S04, S04b; 5800 to 5806, 5808) Row security, the connection and the checks of 5802 and 5808; does every writer of `post_channels` keep them, and lock the connection's row before it writes `connection_id`? The definer functions: owner, `search_path`, grants, nulls, another tenant's id. **The locks of `post_expiry_put` (5805)**: company, advisory lock on company and kind, entry, and those of 5804: company, purpose, id, month's row, ledger row, with a loop that starts again when the month changed in a wait. Can either stand in a ring with `deleteTenant`, with the sweep, which changes only the entry, with staff's ceiling, or with each other? Does each store only what it read after its last wait?
- Q8 (S08, S08b, S08c, S09, S09d; connectors/down.ts, store.ts, revoke.ts) Is there a way a connection dies and a channel stays active, or a removal that ends another module's sign-in? What changed for connectors that have nothing to do with posting?
  TPO1-F1 to F8 (autobuild/FINDINGS.md, proven in autobuild/reports/TPO1.proven.md) are known and older than this track: report one only where the track makes it worse, or where a report claims a repair that is not there. TPO1-F3 is repaired on `main` (`notifyAll`), not here: did S08c leave it whole, and do the (F3) cases of `tell.test.ts` prove it?
  **And S08c, S09, S09d** (channels/{tell,check}.ts, posts/jobs.ts, channels/remove.ts): can the check ask a network without end, or never (kill it at each await, let a vendor hang)? Can the deletion of unused sign-ins take one that a channel uses, is about to use, or that belongs to another module? At LinkedIn a whole list without the page turns the channel although `facts` answers well (`listProves`): can a living role be missing from a list we call whole? Is anybody told whose sign-in lives, or nobody when it is dead?
  **A 401 whose renewal is only paused** (S09, `tokenAfter`): does the new member of `Connection` reach posting only, and can a living sign-in be turned by it?
- Q9 (S01, S01b, S02, S09; connectors/send/**) Is the moved sender the same for advertising, byte for byte? Is `moved-golden.json` from before the move, but for the five rows "401, then the seal" of S01b? Can a renewal that a send starts still leave under a seal (the others: TPO1-F8): put the seal on at each await between a 401 and the second request. Can a caller widen the gate's policy, stop a whole vendor by a key, or get the uncleaned answer?
- Q10 (S11, S10, S04b) Can two calls pass the ceiling, a priced request leave without a reservation, less be settled than was spent, or `used` fall? A read is billed by the row: can one bring more rows than its line in the table of costs.ts says? What does an `end` that hangs hold up? Try 5804 with a script of your own: calls at once, a kill between begin and commit, a rollback of the first, a deleted tenant, a change of month.
- Q11 (S12, S12b) Does the sweep reach every company, and nothing but what is due? Can a row exist without its entry, also after a restore of one company, or of the databases to two moments (`lookEverywhere`)? Does the process that sweeps in production, started as apps/admin/server/worker.ts, know every kind of `EXPIRY_TABLES`? **CF-TPO1-2** (docs/THREAT_MODEL.md): SQL run as `erp_client` repeats the put every second. Are the due rows emptied all the same, is only the entry left as it is, and do the other companies still get their turn?
- Q12 (S18b) Can a token, an address with a token, or a network's text appear in an answer, log, error or row? Is there a sink the leak test does not read?
- Q13 Does any check of advertising, of connections or of a frozen test hold less than before? The changed clauses: `ads-pace.test.ts`, `oauth-dialects.test.ts`, `registry.test.ts`, `platform-api.test.ts`, `posts.test.ts`.
- Q14 (S07c, S07) Are `POSTS_FAKE` or the test seams reachable in production, or anything of them from a browser?

Repair what you find, with a test; what you change, TPO1S19b reads. A finding that needs a new design is `STATUS: BLOCKED`. Then: did the step test the code or its own stand-ins? Break the product code in one line
for three of the cases and see the test fail; put it back. If you changed code, run the tests of what you touched and write `Verify: not run, <the commands>`; the full verify is the session's. **Name every changed frozen file of the track by its full path, with your verdict
on its clause**: `node tools/checks/frozen.mjs --reviewed` looks for it.
- When Fable stands above 70 % of its use, this review runs on Opus at high and `autobuild/FABLE_OWED.md` gets a line with TPO1S18 and its commits.

## Done when

- each case has its test, named by its number
- every open point of the earlier reports is a test, or is listed with the step or track that owns it
- every finding is repaired with a test, or listed with its severity, file and line

## Out of scope

- The documents (TPO1S21); new features. The gate runs K1, K2, KPO11 and KPO15; you do not.
