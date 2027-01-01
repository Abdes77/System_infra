# Bundle 4: independent security review of the merge

Subject: the six merge commits on `claude/bundle-4-a` up to `553952bb3` (main `13d731b62`, TWS7 `63a178385`, TAS10 `3f554c286`, TSCH2 `74b0d6b77`, T12E `221776e52`, T09E `553952bb3`) on top of the reviewed bundle `e4080095f`. The reviewer did not see the work being made. Method: `git show --remerge-diff` of every merge, the merged files read as they stand, comparison with both parents, and three pure unit runs without a database (a scratch config outside the worktree). No database, no server, no suite of the repository was run.

## Verdict

**OK after repairs.** One MUST (M1). The merge decisions themselves (lead scope, link-code mail after the answer, the request path, the renumbered contract, the acceptance limits) hold against what I tried.

Verdict on the frozen contract change, `docs/contracts/tenancy.md`: **approved.** See point 6.

## Findings

### MUST

**M1. An outsider who knows a person's email address can cancel or move that person's meeting by one email.** Not made by a conflict resolution: it exists where TSCH2's booking tools meet the email channel that main already had, and it reaches main with this bundle. The merge repair (`ProvidedTurn.lead` null unless the scope is the whole lead) closes the website chat only.

- `packages/server/src/inbox/email/classify.ts:210` `replyAddressOf`: the sender of an email is its `Reply-To` when there is one, else `From`. Neither is proven: `Reply-To` is free text of whoever sends, `From` is only checked by DMARC.
- `packages/server/src/inbox/email/poll.ts:1297` and `inbox/email/normalize.ts:141`: that address is the identity's `externalId`, and `inbox/leads-resolve.ts:44` counts it as a key the email channel proves.
- `packages/server/src/inbox/email/poll.ts:1317-1319`: a message whose DMARC failed is marked `metadata.automated = 'dmarc_fail'`, "flagged so nothing answers it automatically". Nothing in `packages/*/src` reads `automated`; the only guard before a turn is `metaChannelGuard` (`inbox/ingest.ts:284`, Meta's `standby`). So even a message the receiving server calls forged gets a turn.
- Path: P wrote by email and the AI booked a meeting for P's lead. The attacker sends the business's inbox a mail from any mailbox with `Reply-To: p@example.com` (or with a forged `From`), text "please cancel my meeting". It is classified `customer`, lands on P's identity and lead, `leadScope` answers `whole` (`inbox/lead-scope.ts:119`, the email channel is a proving one), `readContext` gives the lead (`inbox/ai/reply/generate.ts:211`), `scheduleTools` gives the tools (`inbox/ai/tools/schedule.ts:258`), and `cancel_meeting` cancels P's live booking (`schedule/booking-callers.ts:556`, the holder is the lead). With `book_meeting` after it the meeting is moved. The answer goes to P's address, so the attacker hears nothing; P's meeting is gone or moved.
- Needs `inbox.ai.reply` and `schedule.core`, a bound schedule and an email channel in `auto` mode; no key is on by default.
- Repair, either: the booking tools that change something (`book_meeting`, `cancel_meeting`) are not given on the email channel unless every unanswered message of the turn has `Reply-To` absent or equal to `From` and DMARC not failed; and the `automated` mark is read, so a DMARC-failed message gets no turn at all (what its comment already says). Read from the code, not run.

### SHOULD

**S1. A `whsec_` signing secret is not removed whole when a letter, digit or `_` touches it.** `packages/server/src/adapters/scrub.ts:19`: the merged pattern keeps `\b` before `whsec_`, while the `/api/v1` credentials beside it have none, for the reason its own comment gives (`\nerpk1_…` in a JSON text, `%20erpk1_…` in a URL). Run without a database: of 2,000 secrets inside `JSON.stringify({ message: 'bad\n' + secret })`, 297 stayed whole and 778 kept a part; `x=%20whsec_…` and `id_whsec_…` keep the first run up to the first `+` or `/`. `docs/DECISIONS.md` (Bundle 4, T09E with T09A, logs) says the whole value goes. I found no code path that writes a signing secret into a log line, so this is the second line of defence only. Repair: the `whsec_` alternative without `\b`, as the `erp…` one.

### NOTE

**N1. Lead scope: the price is permanent and anyone can cause it.** An identity never leaves its lead (`inbox/leads-resolve.ts:203`, only a deleted lead detaches, `inbox/ingest.ts:826`), so one website visitor who types P's address takes the AI's booking tools from P for good; a member arranges the time. This is the decision recorded in `docs/DECISIONS.md` and `autobuild/FINDINGS.md`; it is availability, not disclosure.

**N2. `/api/sso/*` at 60 requests a minute per address and hostname** (`middleware/route-limiter.ts:188`) counts start, answer, confirmation and metadata together. A company behind one address that signs in at the same minute can reach it. T12E's own row, unchanged by the merge.

## What was checked, by the points of the task

1. **Lead scope.** Held. `readContext` gives `lead: null` unless `scope.whole` (`generate.ts:211`), and name, channels, keys, history are the scope's own. `leadScope` (`lead-scope.ts:119-124`) answers `whole` only when no identity of the lead is outside the scope and every scope identity has that lead: with the conversation's lead field and the identity's lead written in either order, a half-moved state is never `whole`. Identities never move between leads, so there is no move to race; a deleted lead detaches all of its identities at once and its bookings are reached by nobody. The tools keep the lead id read at the start of the turn; anyone who joins meanwhile has no tools of their own. `liveMeeting` (`reply/meeting.ts:47`) tells the customer only when the scope is whole (`reply/job.ts:197`); otherwise the booking id goes to the members' notification, read through each member's own store. A guard refusal takes back only the booking this turn made. No calendar attendee is written, so no invitation goes to a typed address. No other caller of `offerTimes`, `bookOffered`, `cancelBookings` or `liveBooking` exists in `packages/server/src`. The knowledge tool beside the booking tools reads tenant facts only. Assistant files are reached only by their uploader and only for kind `attachment` (`assistant/files/store.ts:55`), so main's kept files are not reachable through them. The exception is M1.
2. **Sign-in.** Held. The link-code mail is `afterAnswer` work (`sso/identity.ts:339`), the three routes that end in a session run in `answering` bound to their response (`routes/sso.ts:238-239`), with the same `pending` set that `shutdown` waits for (`apps/client/server/index.ts:92`). Nothing after `sendLinkCode` can throw before the redirect. The answer tells account existence only to somebody the tenant's provider vouched for, for an address of a DNS-verified domain. Linking needs the mailed code: five tries, one code per subject, the shared count of codes per address, the link id unguessable, a right code never moves an existing identity (`identity.ts:444-452`). `sso_required` is asked only when a session is made, so only of somebody who proved the address, and it is a function of the domain, not of the account. `/api/signin/options` takes no address. 1206 replaces two platform functions that only `0501` defines: no other track's change is undone.
3. **Request path.** Held. Order: request id, plain answers of `/api/v1`, headers, origin, body limit, build check, open-route limits, open routes, host, front door, usage, host routes, sign-in, rpc, `/api/v1`. Both new limit rows are present. The allow-list is asked by the three sign-on routes and by `api-keys/stage.ts:181`, not by `/api/scim/v2`, which has its own failed-token limiter and per-tenant budget. The one origin exemption added is exactly `POST /api/sso/saml/acs`. Sign-on and directory feed answer 404 off a tenant's own host. TWS7 adds no server route; there is no public booking page in this tree.
4. **API keys with T09E and T12E.** Held. The public procedures are `records.*` (eight) and `publicApi.self`; no `webhooks.*`, `signin.*` or `signinSso.*` procedure is public, all of them need `manageMembers`, which a key never has, and the secret-making ones refuse a support session. A directory token and an API key are not accepted in each other's place. Webhook payloads are read through the endpoint role's own store at delivery time; a deleted record's id is told only to a role that reads every record of the type or an address that already had it. Webhooks refuse the platform's own hosts at save and at delivery. See S1 for the log pattern.
5. **Tenant isolation.** Held, statically. All 14 new tables (two of T09E, ten of T12E, two of TSCH2) have a primary key that starts with `tenant_id` and `tenant_fn.protect`. `TENANT_TABLES` has 123 entries, no duplicate: 56 restore, 59 keep, two counters, three transient, three guard, as recorded. Run without a database: all 289 tenant procedures and every portal procedure have an isolation input, no input names a missing procedure, every table of `TENANT_TABLES` has a row factory and no factory names an unknown table, all 65 registered jobs have an isolation entry or their own case, every outbox handler has its job. `restore/swap.ts:351` locks by names taken from the catalogue, filtered by tenant.
6. **Frozen contract, `docs/contracts/tenancy.md` §6.1, §6.6, §6.8, §6.9.** Against the bundle parent the file gains T12E's text only; against T12E's parent the only differences are `§6.8` to `§6.9` in §6.1 and §6.6, the clause number of company sign-on, and the bundle's §6.8 (public API) kept as it was. No sentence was dropped or weakened. Code and tests name §6.9 for sign-on and §6.8 for `/api/v1` throughout. §6.9 read against the code: `sso` refused without tenant or host and with a hand-off (`auth/signin-hooks.ts:317-321`), the connection read again once the row exists (`auth/handoff.ts:157-173`), the authenticator routes refused in such a session (`signin-hooks.ts:927`), the sessions ended by `sso.connection.disabled` (`cron.ts:47`). `tools/contract-frozen.json`: every hash equals the file on disk; against both parents only `docs/contracts/tenancy.md` has a new hash, every other entry is one parent's (T12E's for `packages/db/test/contract/client-role.allow.json`, the bundle's for `permissions.md` and `records.md`). Nothing more than the change needs.
7. **Acceptance limits, `tools/accept/suites.json`.** Compared with the bundle parent, main and all five track tips: no suite lost, no command changed, no `minPassed` lowered, no timeout above the lowest any parent had; seven lowered as recorded. 104 suites, 16,120 s. `tools/kpi/k2.mjs` keeps every least number of cases (500, 2,000, 700, 370, 90, 150).

## What was not checked

- Nothing was run against a database or a server: M1 and the races of point 1 are read from the code.
- The tracks' own logic beyond where they meet: SAML and OpenID Connect verification, SCIM provisioning and its mapping, webhook egress and signing, calendar sync, the screens of TAS10, `packages/site`.
- Whether the migrations apply in a database that already has the later numbers.
- The client apps, the staff packages, documents other than those named, and the timing of any answer by measurement.
- Whether API keys and webhooks made by a member the directory later removes should end with them.

## Second look

Subject: commit `b68ab8f1b` (the answer to M1 and S1), read as an attacker. Read from the code, with one pure unit run of `senderProven` on built mails (no database, no server; the database tests of the commit were not run by me either).

**Verdict: M1 and S1 are closed as they were reported. OK to merge with the keys off. Four points (A to D) are to be closed before `inbox.ai.reply` and `schedule.core` are on together for a workspace with an email channel; none of them is reachable while they are off.**

What holds:

- **The path of M1.** A Reply-To that names somebody else, several From headers, a missing or failed DMARC result, a result for another domain, a second `dmarc=` part, a header that is not the topmost, an ARC header above it, and any mailbox that is not Google's or Microsoft's are all "not proven" (run: 19 built mails). Comments and quoted strings are taken out before the header is read; an organisational domain does not stand for a subdomain.
- **Written once, never raised.** Only `email/poll.ts:1324` makes the value, `stage.ts` writes it with the row (a duplicate writes nothing), and `ingest.ts:768` can only lower it (the sender must be the identity of the thread, so a proven stranger who answers into a person's thread proves nothing). Other channels write null. Rows from before 3618 have no `seq` and count as not proven.
- **The gate.** `gatesHold` is asked by `readGate` and again under the row lock in `claimTurn` (`claim.ts:115`, `221`); `runReply` is the only automatic turn I found, so retries pass it too. A turn already claimed when a marked mail comes ends its answer to the earlier messages, and its tools refuse (`leadIsTheirs` counts the mark). A member's own answer moves `handled_through_seq` (`outbound.ts:444`), after which the AI goes on.
- **Tool time.** The context is read before `leadIsTheirs`, and each tool asks again. A mail that comes after the context was read is not in what the model saw, so the gap between the check and the call gives a forger nothing. See E for the one window left.
- **The honest customer.** Google's and Microsoft's own header shapes, folded, with comments, for a domain and for a subdomain, with a Reply-To equal to the From: proven.
- **Migration 3618.** Three nullable columns without default on an existing table; no number twice; `inbox_messages` stays `keep` in `TENANT_TABLES`; no new table, so the isolation and restore lists need nothing.
- **S1.** The `whsec_` alternative has no `\b` now.

Before the keys are on:

- **A. Microsoft: the header is believed by its shape alone.** `sender-proof.ts:30` accepts any topmost header that begins `spf=`. Microsoft names no server in it, so a header the sender wrote is told from Microsoft's only by Microsoft always putting its own on top. Run: a mail with nothing but the sender's own `Authentication-Results: spf=pass …; dmarc=pass action=none header.from=victim.com` is proven in a Microsoft mailbox. Whether Microsoft stamps every message that can reach such a mailbox (also through an inbound connector or a gateway in front) I could not confirm here. To be confirmed on a real mailbox, or a second sign only Microsoft can write is asked for as well.
- **B. A From header with several addresses.** `senderProven` counts From headers, not addresses; the parser takes the first. Run: `From: victim@gmail.com, attacker@gmail.com`, a group, and `<victim@…> <attacker@…>` are proven as the victim when the header says DMARC passed for that domain. Across domains the mismatch of `header.from` saves it; inside one mail domain it rests on the provider refusing such a From. Repair: proven only when the raw From holds exactly one address.
- **C. An unproven mail stays in the history as the person's words.** `generate.ts` leaves out only messages marked `automated`. A mail with the person's address in Reply-To is answered without tools, then stays in the scope's history; the person's next real mail gets a turn with the tools and with "cancel my meeting" among their earlier messages. Whether the model acts on it is not certain, which is the fault. Repair: leave unproven email messages out of the history too, or show them as of an unknown sender.
- **D. Opt-out words of an unproven sender.** Only a marked message is ignored (`ingest.ts:285`). With a Reply-To, a stranger's START lifts the person's opt-out and a STOP sets it. This was so before the bundle. It may wait while the key is off, since nothing answers anybody then; it must not be open when it goes on, because a lifted opt-out makes the AI write to somebody who said no. START only from a proven sender is enough; a forged STOP only silences.

Lesser:

- **E.** The message's record is made in step 3 of the ingest, its `seq` in step 5. A forged mail whose ingest stops between the two is in the timeline but not in the thread's numbers, so a turn for the person's own waiting message would count it among the newest and still get the tools. Needs a stalled ingest at the same moment as a real waiting message. Repair: the context takes as unanswered only messages with a `seq`.
- **F.** A part of the header that is no `method=result` is ignored. If a provider ever wrote a sender's `;` unquoted and no DMARC part of its own, a part put into the envelope address would be read (run: proven). Refusing a header with a part of another shape costs nothing.

To know, not to repair:

- A forger can keep the AI off one conversation with one DMARC-failed mail until a member answers, and each such conversation tells the members once a day. Whether that mail lands in the person's running conversation or a new one I did not check.
- A mailbox that gets its mail forwarded (an address of the business forwarded to Gmail) sees DMARC fail for honest senders whose signature does not survive: those mails now get no automatic answer at all. Before this commit the mark was read by nothing.
- Customers of a domain without a DMARC record, and every mailbox not at Google or Microsoft, get answers but never the booking tools by email.

## Third look

Subject: `git diff b68ab8f1b..64dcb4102`, read only; nothing was run.

**Verdict: A to F are closed. OK to merge; nothing left that I would hold the bundle or the keys for.**

- **A.** Microsoft's mailboxes are not believed at all until a real mail has shown the stamp (`sender-proof.ts`, `off`). Closed by switching off; the price is no booking by email there.
- **B.** The raw From must hold exactly one address and it must be the one the parser took (`onlyAddress`); a list, a group and a second address in angle brackets are not proven.
- **C.** A turn that got tools acting for the lead is told nothing of an unproven sender, nor what the AI itself wrote in a conversation such a sender wrote in (`withoutUnproven`); the guard reads the same. Which input is used hangs on whether a provider gave tools, and `toldWithTools` exists only when the lead is given, so the two cannot come apart.
- **D.** A start word by email counts only when the stored `sender_proven`, after the thread check, is true. The condition names the email channel (`ingest.ts`), so every other channel is as before; a stop word still counts from anybody.
- **E.** A message still `staged` is hidden from the turn and counts against `leadIsTheirs`; the waiting messages are taken by their place in the thread.
- **F.** A header with a part that is not `method=result` with `name=value` properties is not believed.

The turn without tools: it reads the whole history, forged mail included, but its answer goes to the address of the lead, never to the forger, and it can change nothing of the lead. What is left is what a forged mail does without any AI: a member reads "please cancel my meeting" under the person's name, perhaps with the AI's "the team will see to it" beneath, and acts. The members' view does not show that the sender is unproven. Worth a mark there later; not a fault of this bundle. Such a turn still has `handoff_to_human`, `mark_not_a_fit` and `end_conversation`, so a forger can have the AI leave that conversation to the members: silence and a notice, as already noted.

To know: where the mailbox is not Google's, nobody can lift their own opt-out by email any more; a member has to. A header that ends in `;` is not believed (fail closed).
