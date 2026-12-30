# TPO1S07f · The wire of Facebook and Instagram, entered

## Outcome

The door sends to Facebook and Instagram with the real wires of `packages/posts-wire-meta`. An honest request of them passes, a foreign account in any place is refused as before, and only a sign-in that is really dead, or a Page that is really lost, turns anything.

## Read

- autobuild/reports/TPO1merge7.review.md, "For the later step that enters the wire" (17 points; each is decided below)
- autobuild/SPEC.md Q58.106; the reports of TPO1S07d, S07, S07e, S07b, S07c, only what `grep -nE '^(Open points|Plan changes needed):'` prints
- packages/posts-wire-meta/src/**; its test/recorded/requests.ts (every request it can build); packages/posts/src/wire.ts; packages/posts/test/walk/meta.ts
- packages/server/src/posts/{wires,accounts,requests,answers,transport,uploads,upload-box}.ts, posts/channels/{networks,needs}.ts; connectors/send/page.ts
- docs/research/posting-meta.md lines 203 to 217 (the upload) and 700 to 770 (the codes), docs/research/posts-sign-in.md, table M1
- docs/ARCHITECTURE.md, the section of track TPO10, "What the caller must do himself"

## Owns

- packages/server/src/posts/{wires,accounts,requests,answers,transport,uploads,upload-box}.ts, posts/channels/networks.ts: the parts of Meta; packages/server/package.json, pnpm-lock.yaml and `.dependency-cruiser.cjs`: one line each
- packages/server/src/connectors/send/page.ts: one more argument of `pageRefused`
- packages/posts-wire-meta/src/accounts.ts, of track TPO10: the name of an account that has none, and nothing else (point 16 says why it cannot be solved here); the cases on it in that package's tests, and in its test/recorded/requests.ts the entry `data.0.name` of `accounts.needs`, which demands a name
- packages/server/test/posts/meta.test.ts (new); cases in the tests of posting and in test/connectors/send/repairs.test.ts

## Do not change

- The rest of packages/posts-wire-meta, packages/posts, packages/posts-wire-google; advertising and its tests; `moved-golden.json`; the tables of LinkedIn and Google. No feature key goes on, no switch, no migration.

## What to build

**1. The entry.** `facebook` and `instagram` in `WIRES` of wires.ts, the package in packages/server/package.json (`pnpm install --offline`, the lock file with it) and `T('posts-wire-meta')` in `.dependency-cruiser.cjs`. The state of both is then `ready` or `not_configured`. The pretended wire still goes before the real one.
LinkedIn alone is now a network with a connector and no wire. Tests that say `not_built` of Meta (requests.test.ts, fake.test.ts) say what is true now and keep the word with LinkedIn; the report names each. The comments of wires.ts, networks.ts and `.dependency-cruiser.cjs` that wait for TPO10 are corrected.

**2. Hosts and upload place.** They stand as they are: `graph.facebook.com` for both, `rupload.facebook.com` with `/video-upload/` and the token for Facebook, none for Instagram; `reel` is the key. The research confirms the path; a case each with and without a version behind it.

**3 and 4. Whose account a request names.** `namesOnly` also gets the `Ask`, and the reader of Meta decides by operation, method and path. **The number the path begins with is the row's own account** (at Instagram, for the order of notices alone, its Page: `BY_PARENT`), as today, **or the address names a thing, and then all of this holds**, else `wrong_account` with the alarm:
- Operation, method and path stand in this closed table, which replaces the two rows of `OBJECTS`. No row for `publish`, `facts`, `accounts`, `granted` or the fields: they never name a thing.

  | Operation | Facebook | Instagram | The id is |
  | --- | --- | --- | --- |
  | `prepare` | `GET /<id>` | `GET /<id>` | `done.draftId` |
  | `look` | `GET /<id>` | `GET /<id>` | `done.draftId`, else `plan.externalId` |
  | `edit` | `POST /<id>` | none | `externalId` |
  | `remove` | `DELETE /<id>` | `DELETE /<id>` | `externalId` |
  | `figures` | `GET /<id>/video_insights` | `GET /<id>/insights` | the one of `ids` |
  | `comments.list` | `GET /<id>/comments` | `GET /<id>/comments`, below a comment `/<id>/replies` | `under`, else `post` |
  | `comments.one` | `GET /<id>` | `GET /<id>` | `comment` |
  | `comments.answer` | `POST /<id>/comments` | `POST /<id>/replies` | `to.comment` |
  | `comments.hide` | `POST /<id>` | `POST /<id>` | `comment` |

- **The id in the address is, sign for sign, the one the ask names** (last column). So a wire that puts another number there is refused, whatever it says of itself.
- The wire's own `account` is the row's, and no member anywhere (`page_id`, `from`, `target_id`, `ids`, `id`) names an account, not even the own one, as today.
- `<a>_<b>` is a thing only as a comment at Facebook (`one`, `answer`, `hide`, and `list` with `under`), where `a` is the number of a post. **Everywhere else it is a post, and `a` must be the row's account**: the wire does not compare a foreign `a`, so we are the only ones who see it. It stays refused, with a fault word of its own, `foreign_post`. A Page of the new kind may give its posts another number (`fb_post_id_page`, open): then the log shows that word and no post of a stranger was touched. The safe side until the live check (DECISIONS line).

**What proves a thing** (it names no account, so no reader can): the ask's id is one a network gave this channel, and the request goes out with the token of the row's own Page, which Meta refuses for things of another Page. For the first half our side must have stored the id with the channel. In `prepare` and `publish` the box proves it (`done` is bound to company, channel and target). `look`, `edit`, `remove`, `figures` and the comments have no box: **their ids come from a row of this very channel, read with the tenant's handle, never from an input**. That is the duty of who calls: write it at the type `Ask`, and as a line `for TPO2` and one `for TPO6` in DECISIONS.

**Ids in a body are looked at from now on.** `attached_media[].media_fbid`, `video_id`, `creation_id` and `children` (a list, or numbers between commas) may each hold only `done.draftId` or a value of `done.values` under `photo.<i>` or `child.<i>`; `video_id` and `creation_id` only the `draftId`. Any other: `wrong_account`. In an operation without `done` they are refused. The Page's token does not guard this well: a picture nobody sees may be the Page's own and of another post.
No refusing case of accounts.test.ts may pass afterwards. Passing cases that used a free number (`77`, `555`, `5`) get it into their `done`; the report lists them.

**5. A closed list of query names** at `graph.facebook.com`, in the rows of networks.ts: `fields`, `filter`, `order`, `limit`, `after`, `metric`, `period` with `GET`, `appsecret_proof` with every method, and at Instagram `hide` with `POST`, in `comments.hide` alone and without a body. Two passing cases with `ids` and `page_id` in a query become refusals: no wire writes them.
Foreign accounts in a query are now refused as `query`, before the reader; the test asks the reader for the same cases too, so that it holds without the list.

**6 and 7. A lost role.** `errorIn` reads code and subcode itself, whatever class the wire says, so 190 and 102 with 492 are `account_missing` for a post, a figure and a removal (where the wire says `by_hand`), and `pageRefusal` says the same of both. Nothing to build: prove each with the real wire. `page.ts` answers 102/492 with the reason `sign_in_again`. **The door's `error` decides what turns, never the `reason`**, so for such an answer the door gives the reason `no_account`, as with 190/492.
`role_missing` stays the word of `FoundAccount.blocked`.

**8. `is_transient`.** One failure that passes must not turn every channel. `page.ts` hands it on as a fourth argument of `pageRefused` (`isTransient`, a boolean; `true` and the text `'true'` count, as in the wire). Only posting gives that hook, so for advertising nothing changes, `moved-golden.json` included. In `answers.ts` an answer that says so is never dead, never `account_missing` and never `wrong_token`: `errorIn` gives `unclear`, `pageRefusal` null, and the door answers `paced` with `LATER_MS` in place of `sign_in_again` or `no_account`.
The three expected arguments in repairs.test.ts become four: the reason goes into the report.

**9. Which codes are dead.** `META_DEAD` gets 463, 464 and 467 as codes of their own: the research has seen them on no page of Meta alone, but they can mean only the same, and else such a sign-in would stay `unclear` for ever. 104 (the proof, so our own secret) and 457 turn nothing: `pageRefusal` stays null, and the door answers `not_available` where `page.ts` says `sign_in_again`, since a new sign-in would not help.
A 401 with JSON and no code stays `unclear`, as the wire says it, when the request itself is answered so. At the read of the Page's token TPO1S07d's rule stays (401 without a code is dead): it has no body to look at, and the check brings a channel back that was turned wrongly.

**10. `facts` and a lost Page.** `facts` goes on with the token of the Page at both networks: reading that token **is** the question whether this person still has the Page, while a good answer to the sign-in's own token would prove only that the Page exists. So that an answer comes back, `pageRefusal` says `not_found`, `gone_or_no_right` for 100/33 and 803; 100 with another subcode or none stays null. It turns nothing by itself; what it counts for is TPO1S09's.

**11. The table of codes** takes the wire's own, at least `account_restricted`, `blocked`, `by_hand`, `duplicate`, `gone_or_no_right`, `link`, `media`, `no_figures`, `not_supported`, `text`, `upload`, `wrong_proof`; the other eleven stand there. The test does not copy the list: it reads every code out of the sources and recorded answers of the package and finds it in the table, so a new one turns it red. `already_public` with `unclear` reaches the caller of `prepare` as `lost` with that code: look for the post, never prepare again (line `for TPO2`).

**12. `appId` comes from the server.** The door fills it for every ask with a plan: at Meta the client id of the connector whose sign-in is used (`oauthClient`), elsewhere null. The caller's type has no such member, and one given all the same is written over. Without it no post in Facebook's list is ever `ours`, and only `ours: true` counts as found. Export the function that gives it: TPO6 needs it for `comments.fields.read`.

**13. The Reel's upload** has no body. At the place of Facebook the door lets out only: method `POST`, no body, exactly the headers `authorization` and `file_url`, `secrets` exactly `oauthAccessToken`, no proof, and **`file_url` sign for sign the `url` of a file of the plan**; else `wrong_account`, fault `upload`. So nobody can make Meta fetch another file, or show it the address of one. That address opens the customer's file: it stands in no log, error, row or answer, and `namesAddress` also searches for the addresses of the plan's files in what the door hands out (found: `lost`). The case in uploads.test.ts takes the real wire in place of the sample, which sends a body.

**14. Webhook fields of an Instagram channel** stand on the wire of `facebook`, with the Page as the account. One closed table in wires.ts says so: for `comments.fields.read` and `.write` of an `instagram` channel the door takes the `facebook` wire and the account `parentExternalId`; for no other operation and no other network. **Feature, switch, state, pace and price stay those of the Instagram row**, so it works where `posts.facebook` is off, and stops when Instagram is stopped. A row without a parent: `not_offered`.
Line `for TPO6`: there is one list for each Page and app, shared by the Facebook and the Instagram channel and by every company with that Page. Write what was read together with your own, under a lock of the Page, and nothing after `unclear`.

**15. `granted`** fits `needs`; nothing to build. A case with the real wire: a list that goes on, and one permission with two states, are "not answered", never "missing".

**16. `accounts`.** The wire lists both networks at once: S06 keeps those of the network asked. **A Page without a name makes the whole list `unclear`**, and that customer can connect nothing. The reader gives the server nothing but `unclear`, so only the wire can repair it: in `found()` a name that is missing or no text becomes `''` (a joined account: its name, else its username, else `''`). An entry without a readable id still spoils the answer, as does one Page with two different entries, so nothing silently vanishes. TPO1S06 puts the detail or the id in the place of `''`.
The cases that expected `unclear` for a missing name change, with the reason; the line of TPO10S04 in DECISIONS is replaced by one of ours; a line `for TPO10` tells its owners.

**17. Reads by `GET` only** holds for both wires: `OTHER_READS` stays empty; a case over every reading request.

**The proof of the whole**: `meta.test.ts` puts **every** request of the package's test/recorded/requests.ts through `requestOf` with a fitting row and ask, and through `checkRequest`: all pass. The same table with one digit of the first number changed, with a foreign `account`, and with a foreign id in the body: none passes. Every recorded error row goes through `errorIn`, and a table in the test says what each turns: a sign-in, a Page, or nothing.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. **You never run the full verify and never wait for one**, whatever `autobuild/RULES.md` says: the track session runs it for the group (`autobuild/RUN.md`, "One full verify for a group") and puts its line in.
  Run the commands this step's gate has and the tests of every package you touched, and write in the place of that line, alone on its line, `Verify: shared, not run by the builder`.
- A new test file that mocks, stubs, spies, sets an environment variable or changes module state starts and ends with the undo block of `packages/server/test/connectors/social-connectors.test.ts`; `pnpm test tools/test/vitest-projects.test.ts` proves it. The count baseline is the session's.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable. No request leaves for Meta.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report, for the session's run. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S07f: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them. `For the live check:` names at least: what a lost Page answers (`fb_role_lost`, 492 beside 190 or 102), `fb_post_id_page`, `fb_upload_proof`, and whether Meta's upload address has a query name we refuse.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. Read the finished `accounts.ts` and `answers.ts` against every request and every error row of packages/posts-wire-meta. Write a wire that lies (another id, another account, another file, another Page's comment) and try to get one request out. Can a caller's `appId` reach the wire? Does one passing 190 turn anything?
- Compare accounts.test.ts with the commit before: is there a refusing case that is gone, or passes?
- **You do not run the full verify either.** If you changed something, run this step's commands and the tests of the packages you touched, and write one line into `autobuild/reports/TPO1S07f.review.md`: `Verify: not run, <the commands you ran>`.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- `wireOf` gives the real wire for both; `not_configured` without a client; the pretended ones with `POSTS_FAKE=1`; no feature is on that was off
- every request the package can build passes, and none of the changed ones does; a thing whose id is not the ask's, a post `<foreign>_<n>` and a body id that is not in `done` are refused with nothing at the gate
- 190/492 and 102/492, at a request, a removal and the read of the Page's token: `account_missing`, no `sign_in`; the same with `is_transient`: nothing turns; 463, 464, 467 alone: `sign_in`; 104 and 457: nothing turns, and `not_available`
- each code of the wire goes through `errorIn` unchanged
- a plan with a foreign `appId` leaves with ours; `ours` is true for a post of our app in a list
- a Reel upload with a foreign `file_url`, with a body or with a third header is refused; a marked file address stands in no log, error or answer
- the fields of an Instagram channel are read and written with `posts.facebook` off, and refused with `posts.instagram` off
- a list with a nameless Page is answered whole; advertising's tests and `moved-golden.json` are unchanged

## Out of scope

- What an answer writes into a row (TPO1S06, TPO1S09); the machine that sends (TPO2) and comments (TPO6): only their lines; the live tools (TPO10); LinkedIn's wire (TPO11).
- For who serves the files to Meta, a line `for TPO2`: `facebookexternalhit/1.1` must be allowed to fetch them (robots.txt and any guard before it).
