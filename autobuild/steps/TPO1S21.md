# TPO1S21 · The documents

## Outcome

The tracks that build on this one, and the owner, find in the documents what is there, how to extend it, and what has to be done by hand; the build report closes the track.

## Read

- autobuild/reports/TPO1S20.md in full; of the others only what this prints: `grep -nE '^(Open points|For the live check|Plan changes needed):' autobuild/reports/TPO1S*.md`; the log of TPO1S20's gate below `autobuild/logs/`
- the readings after: autobuild/kpi.json, the last rows of docs/KPI_LOG.md (their form), docs/acceptance/suites.json. Copy; never write a number you did not read
- docs/ARCHITECTURE.md, "The door to the advertising platforms (track TADH)" (the form); docs/HOWTO.md, "Add a platform to the advertising door"; docs/BUILD_REPORT.md, its last section; docs/HUMAN_TODO.md items 12.TPO-1 to 12.TPO-9 and section 5
- docs/research/posts-sign-in.md: "Differs from the design", "For the wires", "For the live check"

## Owns

- docs/ARCHITECTURE.md, docs/HOWTO.md, docs/BUILD_REPORT.md, docs/HUMAN_TODO.md, docs/DECISIONS.md, docs/RUNBOOK.md, docs/KPI_LOG.md, docs/OPEN_QUESTIONS.md, THIRD_PARTY.md, autobuild/FABLE_OWED.md: added lines only; what TPO12, TPO10 and TPO11 wrote and is over is corrected in place: in docs/ARCHITECTURE.md, "Posts on channels: the wire for Google Business Profile", that no gate for posts exists and that no app or package imports the wire, with the line `posts-wire-google -> posts` of the list above it; the same for the section of track TPO10 and `posts-wire-meta` (its row in the table of packages, its line in the list, "imports the wires yet"), and for the section of track TPO11 and `posts-wire-linkedin` (its row, its line, the head of its section)

## Do not change

- Code, designs, contracts, older lines. No row in autobuild/UI_DEFERRED.md (order 79).

## What to write

1. **docs/ARCHITECTURE.md**, `## Channels for posts (track TPO1)`: `connectors/send/` and who may import it; the door of posting and the order of its checks; how a channel turns, and the lists `onConnectionDown`,
   `onChannelDown`, `channelAudience`, `onCommentsWanted`, `onAutomaticOff`; `registerPosts` (the client's processes) and `registerExpiryKinds` (called by the staff side itself), the seams for tests and `EXPIRY_TABLES`; reuse, removing, revoking; switches; the ceiling and its lock; `withExpiry` and the sweep with its reason for 5 minutes; the pretended
   networks; migrations 5800 to 5808; `### What the tracks after this one must know`: per track (TPO2, TPO6, TPO7, TPO10, TPO11, TPO13, TPO15, TPO16) which list, file or function it fills; for TPO2: what TPO12 left for it (the lines `For TPO2:` of autobuild/archive/TPO12/reports/TPO12S08.md, named and not copied), and `not_buildable` and `bad_text` of the door are "nothing was sent"; after a restore a post that went out since the copy stands there as planned again, so the restore kind of its tables and the line of the runbook must keep it from going out twice; for TPO2 and TPO6 the lines of TPO1S07f in DECISIONS (ids only from a row of the channel; `lost` with `already_public` is looked for and never prepared again; `facebookexternalhit/1.1` may fetch the files; one list of webhook fields for each Page and app) and "What the caller must do himself" of TPO10's section, named and not copied; the same with the lines of TPO1S07g and "What the caller does himself" of TPO11's section (look at each post after its 201; `maybe_there` means look first; ids only from own rows, since the token does not tell two pages of one person apart; names are kept 24 hours, texts of comments 48); for TPO2 also: the menu item *Posts* is an entry `{ page }` with its `number` ("2 posts wait for you"), and with `soldApart` if posting is sold apart; the main button of a page is `MainAction`; the check knows `unless`, `needs` and `bars` of a choice (`@erp/posts`); for TPO6: `fields.write` replaces the whole list, so it writes what it read together with its own, and nothing after `unclear`; for TPO10 and TPO11 when they change their wires, and for whoever writes the next one, the rules of `wires.ts`: `facts` for every network that lists accounts, what is no `sign_in` (Meta's 190 with 492 above all), pages merged by the server, and `listProves` of a network's row (TPO1S09); **for TPO5: nothing in the table or in `set` asks a consent for `automatic`, so it asks at `posts.auto.start` and before each automatic post, at the networks that need one**; for an account that does not pay (`account` of packages/jobs/src/account.ts): `posts.channels.check` is `records`, `posts.sign_ins.unused` is `waits`, and TPO2's sending job is `waits`; for TPO11 and whoever renews tokens: what a paused renewal means for posting (TPO1S09), and that a mark `oauth_refresh_refused` can heal, whereupon the check brings the channels back (TPO1S09d); **for TADQ**: `google_social` is ours, its `google_business` another one; a revoke of ours counts every connection whose `tokenUrl` is Google's, so its own too; on the page of connections ours is called "Google Business Profile (posts)", so its own should say what it is for too; the procedures' rows for the assistant (`rules/posts.ts`, the kind `postChannel`), to which TPO2 and TPO6 add theirs; **for TBLK12, which turns `/settings/post-channels` and the staff page `/posts` into blocks**: which procedure is a view and which an operation, that `can` and `blocked` come from the server, and what a block cannot do yet (the way to a network and back, `ownCache`).
   In "What still wakes or keeps awake a dedicated database" two lines: the check every ten hours, which keeps it awake while a network does not answer, and the daily `posts.sign_ins.unused`; the part `posts` of the fleet tick opens a sleeping one only for what is due.
2. **docs/HOWTO.md**: the section "Add a network for posts" is there already (TPO9). **Add below its step 7 "Server"** what the server needs, never a second section of that name: connector and dialect, its row in `posts/channels/networks.ts` (the connector's key is never the network's name: `google_business` is posted to through `google_social`), vendor key and rate, `posts/wires.ts`, the reader of its accounts, upload place, price class, texts, what the fake must learn. New sections: `## Keep data with a life span` (`withExpiry`,
   `registerExpiry` within `registerExpiryKinds`, one slice a call, `keep` or `transient` in `TENANT_TABLES`), `## Run posting on pretended networks`, and a short new section for each path of the advertising door that moved.
3. **docs/HUMAN_TODO.md**, new lines after the items 12.TPO: the variables per project by name (`POSTS_META_CONFIG_ID`, `OAUTH_LINKEDIN_SOCIAL_ID`, `OAUTH_LINKEDIN_SOCIAL_SECRET`, `OAUTH_GOOGLE_BUSINESS_ID`,
   `OAUTH_GOOGLE_BUSINESS_SECRET`; that `POSTS_FAKE` is never set on a host), the redirect address to register, staff's ceiling, and each line `For the live check:`. Beside 12.TPO-1: the second configuration also
   needs `business_management`, token kind "System-user access token", expiry "never". Beside 12.TPO-5: publish Google's consent screen, since in "Testing" every sign-in ends after 7 days. An own Cloud project for posting is named as a choice (TPO1-F2), not asked for.
4. **docs/RUNBOOK.md**: in "Restore a backup or a point in time", before the application is pointed at the copy, and in "Come back at another host from the nightly copy" at the same place: switch posting off for all (the switches are those of the copy: a stop set since is gone), and look at the ceilings, whose `used` lacks what was spent since; afterwards `pnpm posts:look-everywhere`, then switch posting on again. And: a channel lost for many companies at once; the switch; the ceiling reached; an entry the sweep cannot empty (`post_expiry_overdue`); what `ads_wrong_account` means for a posting key.
5. **docs/BUILD_REPORT.md**, `## Final build, track TPO1`: steps and results, readings before and after with their verdict (the verify and the browser suite with the words "in parts", their run and their commit, as the lines of the gate's log give them), commands, what is not verified, and the two screens that are not made of blocks with their reasons (`NOT FROM BLOCKS:` of the reports).
6. **docs/DECISIONS.md**: the spec's "Decisions taken by default" and each departure from spec or design no step wrote yet.
7. **docs/KPI_LOG.md**: a row with step `TPO1S20` for each of K1, K2, K4, K6, KPO11 and KPO15, from autobuild/kpi.json and the gate's log: those checks write no row themselves. K1 over 240 s and K2 over 100 s
   are written down as over their suite's limit, also when the check passed, each beside `main`'s own reading. The browser suite: the seconds of each of its three parts beside 1,800, their sum beside the 2,400 of one piece (over it: written down as over), and GitHub's job `e2e` on the final head of the pull request as the last word.
8. **autobuild/FABLE_OWED.md**: a line for the review of S18 when it ran on Opus instead, with its commits; none when it did not. It is the one review of this track that is required on Fable.
9. **docs/OPEN_QUESTIONS.md**: the question of TPO1S12b's report (`posts.core` gone: are the sign-ins deleted?) with its default, no; nothing waits for it.
10. **THIRD_PARTY.md**: a row for each file the track copied from elsewhere (`THIRD_PARTY.md`, its head); none if there is none, and the report says which.

A documents step runs no full `pnpm verify` and needs no `Verify:` line. Choices TPO1S20 wrote under `Open points:` go to DECISIONS.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Take five statements of the new sections and check them in the code. Is every command and path right? Compare each number with the file it comes from, and the report of TPO1S20 with the gate's results.
- **You do not run the full verify either.** If you changed something, run this step's commands, and write one line into `autobuild/reports/TPO1S21.review.md`: `Verify: not run, <the commands you ran>`.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- the sections named above are there, and only lines were added, but for the sentences on the wires of Google, Meta and LinkedIn
- docs/KPI_LOG.md has the six rows, copied and not rounded
- every variable of .env.example that the track added stands in docs/HUMAN_TODO.md
- the report has the lines `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:` (each with its text or `none`) and `For the chain session:` (copied from TPO1S20, with what changed since)
- no code changed

## Out of scope

- The archive of the run and the pull request (the track session).
