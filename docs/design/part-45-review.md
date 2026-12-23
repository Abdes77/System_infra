# Part 45, websites and the shared knowledge base: independent review of the design

What was reviewed: `docs/design/part-45.md`, the specs `autobuild/specs/TWS1` to `TWS17`, `autobuild/tracks/part-45.json` and the additions to `docs/OPEN_QUESTIONS.md` and `docs/HUMAN_TODO.md`, at `f506e8ff9`. The reviewer (Opus, high effort) did not see the work. It read code, the frozen contracts, the designs and specs of the neighbours on their branches, and the hosting network's documentation. It ran no test: there is no code yet.

**Verdict of the reviewer.** "Not ready to cut as it stands. Repair 1 to 11 first; 12 to 24 can be repaired in the same pass. The structure is right and no finding asks for a different design."

**State.** Every finding was accepted and is repaired in the documents by the session that wrote the design. The repairs have not been reviewed a second time; the Fable review that `autobuild/COORDINATION.md` section 13, point 4, asks for is still owed (`autobuild/FABLE_OWED.md`) and should read them first.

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
