# Part 45, websites and the shared knowledge base: independent review of the design

What was reviewed: `docs/design/part-45.md`, the specs `autobuild/specs/TWS1` to `TWS17`, `autobuild/tracks/part-45.json` and the additions to `docs/OPEN_QUESTIONS.md` and `docs/HUMAN_TODO.md`, at `f506e8ff9`. The reviewer (Opus, high effort) did not see the work. It read code, the frozen contracts, the designs and specs of the neighbours on their branches, and the hosting network's documentation. It ran no test: there is no code yet.

**Verdict of the reviewer.** "Not ready to cut as it stands. Repair 1 to 11 first; 12 to 24 can be repaired in the same pass. The structure is right and no finding asks for a different design."

**State.** Every finding was accepted and repaired by the session that wrote the design. The second independent review, on Fable, was done on 23 December 2026: it found the repairs 1, 2, 4, 8, 12, 14 and 16 incomplete and more points besides; see "Second review" at the end of this page.

## Must

| # | Finding | Repair |
| --- | --- | --- |
| 1 | The yes rested on a function in `tenant_fn` and a column that is not granted; `docs/contracts/tenancy.md` 1.5 forbids the app's role both | A trigger on `tenant.sites` (pattern `records_legacy_guard`); triggers keep versions and approvals unchanged. D5 now says what the database proves and what only code does. Beacons are a plain insert by one helper |
| 2 | A database role of its own for the site app, "reads only", contradicts forms, bookings and orders, and no later track granted it anything; the payment key would sit in the public app | The role is dropped (D20). The site app holds no key; the client app opens a payment from the stored row (`/api/pay/<token>`) |
| 3 | *Paused* and *shut* answered 503, which the network covers with the old page for ten minutes | Every deliberate "off" is a 404 kept 60 seconds (D21); KWS6 and KWS23 run behind a stand-in of the network's cache |
| 4 | One form ticket in a kept page was shared by all its readers: the second sender's entry was lost | Tickets are fetched, never in a page; without script a second page confirms; the ticket carries its id |
| 5 | The script could not know whether consent was given | The cookie with the answer is readable by our script and identifies nobody; without script the footer link leads to a page |
| 6 | Opening hours found by a new reading of the web would have gone online without a yes; nobody built the loaders | Only values written by a person of the tenant are shown live; the rest is proposed. `registerSiteLoader` in TWS1 |
| 7 | A yes for a test would have replaced the live site; a yes could not be withdrawn | `purpose` and `withdrawn` on approvals; `sites.withdraw` |
| 8 | TWS3 and TWS12 use the door without needing its track | The door is a track of its own, TWS18, which needs nothing |
| 9 | The form's entry did not keep visitor, landing address and consent | Columns added; the source of the address is named |
| 10 | Facts of an internal file would have been stored as public | One additive input for origin, audience, file and page (Q45.1112, TWS11); a case in KWS24 |
| 11 | TWS13 pointed to a spec of TADC that does not exist | The rule is quoted; what is asked of TADC is written down |

## Should

| # | Finding | Repair |
| --- | --- | --- |
| 12 | Outcomes could not be changed; bookings and sales also counted as leads | `changeSiteOutcome`; only forms record a lead; a sale points at its order |
| 13 | The chat could not name page or visitor | `/_s/chat` and `tenant.site_chats` |
| 14 | The knowledge base would have read our own generated site as evidence | Q45.114: a website that is one of ours is not read |
| 15 | A crash after a booking lost site and page | The entry is stored first, held, then released |
| 16 | The look at suspicious sites could be passed by through tests | Checked when a version is saved; trigger, go-live and picker respect it |
| 17 | Hostile pictures were handled twice | `safePicture` in TWS18; `adoptKnowledgeImage` in TWS4 |
| 18 | A new grant for refunds would change a frozen contract | `customize` and a fresh sign-in |
| 19 | KWS9 could not be met or judged | Three kinds of robots, each with a target; senders without script are marked, not refused |
| 20 | The limits of the browser scripts collided | The chat is a second file with a limit of its own |
| 21 | TWS6 lacked a hook at the consent; kept copies could show two versions | `onConsent`; drawing begins 90 seconds after a test opens |
| 22 | What a restore does with the tables was open | Named for each table in design section 4 |
| 23 | Refusing ended the cookie that remembers the refusal | Only the visitor's cookie ends; the proof is outside KWS11 |
| 24 | Files missing under "Owns" | Added in TWS1, TWS11, TWS15 |

## Small

25. Reviews of TWS6 and TWS14, KWS26, the key of the profile procedures, the picture of the site on the approval page, several leads with one e-mail, the audience of new facts, this page's absence: all corrected.

## Found sound

Every point of section 19 of the requirements has a track. The statements about what exists were true wherever they were sampled in the code. The quoted contracts of parts 41, 43, TSCH2, TINB2 and TWEM match their sources. No direct path from one tenant to another was found. The law on the withdrawal function matches the directive; the reference to the Swedish act could not be confirmed and is for the lawyer of 12.TWS10-1.

## Second review (23 December 2026)

Done on Fable by an agent that had not seen the work (`autobuild/COORDINATION.md` section 13, point 4). Verdict: "yes after the must-findings". Of the 24 repairs above it found 3, 5, 6, 7, 9, 10, 11, 13, 15 and 17 to 24 right as written, and 1, 2, 4, 8, 12, 14 and 16 incomplete. All 18 findings were accepted; none was turned down.

| # | Kind | Finding | Accepted; where repaired |
| --- | --- | --- | --- |
| 1 | must | The pay address could not find its tenant; the payment row lacked columns | `payUrl` lies on the tenant's own workspace host, so the host names the tenant; all columns listed, with `pay_token_hash`, `pay_until`, `lines`, `received_minor`, `refunded_minor`. TWS9 Q45.903, Q45.904, Q45.907; TWS10 Q45.1005; design D20, section 8 |
| 2 | must | A restricted tenant went on selling and could not refund, cancel or pause; the withdrawal function went away with the site | Shop and booking take nothing new in `restricted`; the procedures that stay allowed are named and use the existing mark `lockExempt`; the order's mail carries a withdrawal link that needs no site. TWS1 Q45.115; TWS2 Q45.207; TWS8 Q45.810; TWS10 Q45.1007, Q45.1008, Q45.1011; D17, section 5; C45-6 |
| 3 | must | Origin and customer worked for forms only | An outcome points at its lead (`lead_type_id`, `lead_record_id`), written by the job of the entry; origin and customer follow that pair for all three kinds. A paid sale **is** a result of its own for TADC. TWS8 Q45.804; TWS3 Q45.308, Q45.309; TWS13 Q45.1301, Q45.1305; the blocks quoted in TWS2, TWS10, TWS17; sections 4, 5, 7, 20 |
| 4 | must | The door counted strangers in the sign-in's table; tickets were single-use at three endpoints only | `platform.door_marks` (4578) behind `platform_api`, cleaned by a job; a ticket opens one endpoint once, everywhere; KWS9 measures sign-in under the door's load. TWS18 Q45.1801, Q45.1802, Q45.1806; TWS3 Q45.305; section 8 |
| 5 | should | `private, no-cache` could stop the network from keeping pages | `public, max-age=0, must-revalidate`. TWS1 Q45.107; section 5; 12.TWS1-2 |
| 6 | should | Payment events, disputes, the account's state and connecting were open | A table of events; `disputed` and `differs`; `account_not_ready`; the platform creates the account and stores its id first. TWS9 Q45.901, Q45.902, Q45.904, Q45.905 |
| 7 | should | With Stripe Tax on, a paid order could stay unpaid for us | Every line is sent with tax included; the state `differs` can be paid back in full. TWS9 Q45.905, Q45.910; TWS10 Q45.1005, Q45.1009; section 19 |
| 8 | should | The triggers did not say who staff is, and would stop a purge | Bound to `erp_admin` and `erp_migrator`; a purge among the attack cases. TWS1 Q45.102, Q45.103, S02; TWS12 Q45.1204 |
| 9 | should | The look at suspicious sites | `tenant.site_flags` (4508), a nightly job, no going live without a check, no private link for a flagged version. TWS1 Q45.102, Q45.104, Q45.109; TWS12 Q45.1204 |
| 10 | should | Suspect entries became leads by themselves | They wait for an admin and are deleted after 30 days; the numbers of the form's door are given. TWS8 Q45.804, Q45.811; TWS18 Q45.1803 |
| 11 | should | What an audit row may hold | One line in the rules of every spec of the part; KWS11 reads the audit log too |
| 12 | should | Two frozen clauses do change | Named, with reason, line and review, under "Frozen clauses changed" of TWS3 (5.1) and TWS1 (section 3); D18 |
| 13 | should | Tracks and owners | TWS18 needs TWS7; early steps of TWS18 and TWS3 named in the tracks file and section 15; the crawler's half is TWS11's (Q45.1114), `isOwnSite` TWS1's; TWS17 owns 4575 to 4577 |
| 14 | should | The staff list could not be filtered | `platform.site_states` (4566), a copy kept by a job. TWS12 Q45.1201, Q45.1208 |
| 15 | should | The WebAssembly did not reach the hosted function | Copied beside the bundle, read at the first call, tested from the output of the build. TWS18 Q45.1804 |
| 16 | should | The owner's own website had no address | A staff-only way for exactly the main domain and its `www.`. TWS12 Q45.1209; TWS15 Q45.1505; D1; open point C45-7; 12.TWS12-2 |
| 17 | should | Seven small things | (a) TWS1 Q45.116; (b) Q45.107; (c) TWS7 KWS3 and the block about parts; (d) section 4; (e) TWS4 Q45.406; (f) TWS15 Q45.1503: a key of its own, asked of TAB5; (g) `isbot` is not taken any more |
| 18 | should | The lawyer was not told that `utm` values are kept after a refusal | 12.TWS3-1 |

What the reviewer did not check stands as open in the design, section 18, with the place where each will be proven.

### The check of the four must-repairs (23 December 2026)

By an agent (Opus, high) that had not seen the repairs, at `190e2972f`: all four solved, each with a gap; 3 must, 13 should, and four contradictions. All accepted and repaired; these last repairs were checked by their author only.

| Repair | Gap | Repaired |
| --- | --- | --- |
| 1 | **must**: a repeated order could not get its pay address again | The token is derived, its hash stored: TWS9 Q45.904 |
| 1 | should: a payment nobody opens never ended; a refund could be lost in a crash | TWS9 Q45.911, Q45.907 (`payment_refunds`, 4533) |
| 2 | **must**: the mail with the withdrawal link can be held (a trial) | No orders while mail to outsiders is held; a refused mail is told and sent again: TWS10 Q45.1012 |
| 2 | should: the shop's key hid orders and withdrawals; the company could not cancel bookings; links died with the sign-in's secret; the limit of a closed account; no link before `paid` | TWS10 Q45.1007, Q45.1008, Q45.1012; TWS9 Q45.909; TWS2 Q45.208; 12.TWS10-2 |
| 3 | **must**: consent taken back before the lead exists was ignored | TWS3 Q45.309, a case in KWS11 |
| 3 | should: the sale did not fit TADC's table; one set of columns for two facts; a second form left no trace; `suspect` and `held` shared one state | TWS13 Q45.1301, Q45.1305; `via` and `source_id` of an outcome; TWS8 Q45.803, Q45.804 |
| 4 | should: the ticket was used up before the sum; KWS9 (e) could pass without testing | TWS18 Q45.1801, Q45.1802, KWS9 |
| | contradictions: TADC's spec, suspect entries and outcomes, accepting a differing sum, the origin of a chat | TWS13; TWS8 Q45.804; TWS9 Q45.912 and TWS10 Q45.1008; TWS3 Q45.308 |

## Third review (23 December 2026)

On Fable, of the last repairs above (`9a0b876fa`), by an agent that had not seen the work. Verdict: "yes after the must-findings"; the derived pay token is sound and tenant isolation is not weakened. 2 must, 13 should; all accepted.

| # | Finding | Repaired |
| --- | --- | --- |
| M1 | Taking consent back had to change rows its track does not have, and could be overtaken | `visitorNow` (one lock for writing a trace and for taking back) and the list `onConsentBack`: TWS1 block and S05, TWS3 Q45.308, Q45.309; one line and one case each in TWS8 (KWS8) and TWS17 (KWS28); the shop keeps no visitor of its own, its case is in KWS21 |
| M2 | Nothing said what a payment does after a withdrawal | Withdrawn or cancelled by the company stays so; the money is noted, no sale, listed as to pay back; `accept` refuses: TWS10 Q45.1005, Q45.1007, Q45.1008, KWS21 |
| S1 | Nothing called the mail at `waiting` | `waiting(tx, p)`: TWS9 Q45.905, TWS10 Q45.1005 |
| S2 | "No orders while mail is held" was no check | `outsideMail`, asked by the POST of the order and by the page; what a suppressed address means: TWS10 Q45.1012 |
| S3 | The site app cannot know the key of the withdrawal link | Saving the shop's binding in the client app refuses without it; no handler fails: TWS10 Q45.1007 |
| S4 | The pay token's key had no label; other callers; repeats; two outdated lines | TWS9 Q45.904; TWS10 Q45.1004; TWS1 Q45.112; design D20, sections 11 and 13 |
| S5 | A race in which consent is copied after it was taken back | Closed by M1: every writer asks `visitorNow` under the lock of the visitor's row, so neither the reader's 60 seconds nor a job's old copy counts |
| S6 | Mail before payment could reach strangers | Three a day an address: TWS10 Q45.1012; design section 13 |
| S7 | TWS9 does need others | Needs TWS1 and TWS18, S01 to S03 early: tracks file, spec, section 15 |
| S8 | TWS13 read the shop's tables; its reviews did not match | It reads the outcome; S01 and S05 are reviewed on Fable |
| S9 | Refunds: the key at Stripe, after 24 hours, the total | TWS9 Q45.907 |
| S10 | A double press made two reports | The fresh ticket carries the first id as `command`: TWS18 Q45.1802, KWS9 (d) |
| S11 | What `lockExempt` on `schedule.cancel` opens | TWS2 Q45.208 and its review; C45-6; D17 |
| S12 | No selling in a trial was not recorded | C45-8; section 19; TWS10 defaults; TWS2 Q45.205 |
| S13 | Small contradictions | TWS10 block, Q45.1005, Q45.1007, S12, "Owns"; TWS18 Q45.1803; section 4; TWS3 Q45.312; TWS9 Q45.908 |

What the reviewer could not check stands in section 18 of the design, each with the track that proves it.

### The check of M1 and M2 (23 December 2026)

By an agent (Opus, high) that had not seen the repairs, at `c330d05b8`: both solved with a gap; 4 must, 8 should, one omission in the design. All accepted and repaired by the author; no further round on the design (decided by the chain session): the reviews inside TWS1, TWS3, TWS8 and TWS10 look at these places in the code.

| Repair | Gap | Repaired |
| --- | --- | --- |
| M1 | **must**: the list could be filled but not run, and three tracks could not test it before TWS3 | `consentTakenBack` and `fakeVisitors`: TWS1 S05; TWS3 S08 runs the cases again |
| M1 | **must**: beacons and folding stood outside the lock | TWS3 Q45.306, Q45.309 |
| M1 | should: the visitor's own landing address; who calls `visitorNow`; the campaign lost when only advertising is taken back; two apps; chats missing in design section 7 | TWS3 Q45.309; `recordSiteOutcome` calls it itself, KWS10; the block; `sites/register.ts`; section 7 |
| M2 | **must**: a withdrawn order could still be sent or cancelled | States guarded under the lock: TWS10 Q45.1008, KWS21 |
| M2 | **must**: a withdrawal in `started` or after expiry was lost | TWS10 Q45.1007, KWS21 |
| M2 | should: `accept` could wait on itself; the held entry had no function to close it; a lost dispute; a missing outcome | TWS10 Q45.1005, Q45.1008; `closeEntry`, TWS8 Q45.803 |
