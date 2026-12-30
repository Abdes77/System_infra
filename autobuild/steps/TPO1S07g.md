# TPO1S07g · The wire of LinkedIn, entered

## Outcome

The door sends to LinkedIn with the real wire of `packages/posts-wire-linkedin`. Each of its requests passes when it is honest; a foreign organisation, or a thing the call did not ask for, is refused in any place. At LinkedIn this check is the only guard: one person's token serves every page that person manages.

## Read

- autobuild/reports/TPO1merge10.review.md, "For the later step that enters LinkedIn's wire" (ten points; each is decided below)
- autobuild/steps/TPO1S07f.md, points 3, 4, 5, 11 and 16, and what it built: the closed table of Meta (`metaThing`), its query names, `meta.test.ts`. **This step follows that form.** It is built after TPO1S08b and may use all that groups 2 to 7 hold
- packages/posts-wire-linkedin/src/**; its test/recorded/{keys,requests}.ts; packages/posts/src/wire.ts
- packages/server/src/posts/{wires,accounts,requests,answers,transport,upload-box}.ts, posts/channels/networks.ts; connectors/send/request.ts
- docs/ARCHITECTURE.md, the section of track TPO11, "What the caller does himself"

## Owns

- packages/server/src/posts/{wires,accounts,requests,answers}.ts and posts/channels/networks.ts: the parts of LinkedIn; packages/server/package.json, pnpm-lock.yaml and `.dependency-cruiser.cjs`: one line each (the lock file: its entry)
- packages/server/src/connectors/send/request.ts: one row of `RESTLI_METHODS`; packages/server/test/advertising/transport/request.test.ts: the pair that goes with it, and nothing else in that folder
- packages/posts-wire-linkedin/src/accounts.ts, of track TPO11: the name of an organisation that has none, and nothing else (point 10); the cases on it in that package's tests, with the needs `localizedName` of `accounts.names` in test/recorded/requests.ts
- packages/server/test/posts/linkedin.test.ts (new); cases in the tests of posting

## Do not change

- The rest of packages/posts-wire-linkedin, packages/linkedin-restli, packages/ads-wire-linkedin, packages/posts and the wires of Google and Meta; advertising and its other tests; `moved-golden.json`; the tables of Meta and Google. No feature key goes on, no switch, no migration.
- What a list without the page means (TPO1S09).

## What to build

**1. The entry.** `linkedin` in `WIRES` of wires.ts, the package in packages/server/package.json (`pnpm install --offline`; when it cannot resolve, the lines of the lock file by hand, proven by `--frozen-lockfile`) and `T('posts-wire-linkedin')` in `.dependency-cruiser.cjs`. The state is then `ready` or `not_configured`; the pretended wire still goes before the real one.
Read the wire against the list at the head of wires.ts, write there what you found, as it stands for Google and Meta, and correct the sentences that wait for TPO11 (also in networks.ts, accounts.ts, answers.ts).

**2. The header `BATCH_GET`.** `image.status` sends it, and `RESTLI_METHODS` does not know it, so no post with a picture could go. Add `BATCH_GET: 'GET'`. It opens nothing: the header goes with `GET` alone, so it says no less than the first line, and it stays closed at every other vendor.
In request.test.ts the exact list grows from five pairs to six by `'BATCH_GET GET'`, with its title; no pair and no case goes. It is a shared check of advertising: the reason stands in the report and in a DECISIONS line.

**3. Whose thing a request names.** LinkedIn's row of `OBJECTS` gives way to a closed table by operation, method and path, as for Meta (`null` in `OBJECTS`: the reader has looked at the call itself). A request that names the row's own organisation passes as today. One whose address names a thing passes only when it stands here, else `wrong_account` with the alarm:

  | Operation | Request | The id is |
  | --- | --- | --- |
  | `prepare` | `GET /rest/images?ids=List(…)` | all of `done.values['image.<i>']`, none more and none less |
  | `prepare` | `GET /rest/videos/<urn>` | `done.values.video` |
  | `prepare` | `POST /rest/videos?action=finalizeUpload` | `video` of the body is `done.values.video` |
  | `look` | `GET /rest/posts/<urn>` | `plan.externalId` |
  | `edit` | `POST /rest/posts/<urn>` | `externalId` |
  | `remove` | `DELETE /rest/posts/<urn>` | `externalId` |
  | `comments.list` | `GET /rest/socialActions/<urn>/comments` | `under`, else `post` |
  | `comments.one` | `GET /rest/socialActions/<urn>/comments/<number>` | thread and number of `comment` |
  | `comments.answer` | `POST /rest/socialActions/<urn>/comments` | `to.comment`, in the address and as `parentComment` |
  | `comments.names` | `GET /rest/organizationsLookup?ids=List(…)` | exactly the organisations among `refs` |
  | `comments.names` | `GET /v2/people?ids=List(…)` | exactly the persons among `refs` |

- **The id is, sign for sign, the one the ask names.** The wire writes the id of a comment in one long form (`urn:li:comment:(urn:li:<kind>:<n>,<n>)`), whatever form came in; write the same few lines here and compare in that form. Do not import the package for it: only wires.ts may.
- The request's `account` and the wire's `accountOf` are the row's, and a member that says who acts (`LINKEDIN_WHO`) names the row's organisation alone. In `comments.answer` `actor` has to be there and be ours, and `object` is `to.post`, or the thread of `to.comment` where `to.post` is no post.
- `comments.names` is the one call that may name other organisations and persons: it reads names and nothing else. `/v2/people` is the only path below `/v2`, and only for it.
- `figures` keeps its form (our organisation in `organizationalEntity`), but `shares` and `ugcPosts` may hold only posts of `ids`.
- No row for `publish`: a post that is there cannot be published again. The ids in its body are looked at: `content.media.id`, `content.multiImage.images[].id` and `content.article.thumbnail` hold only a value of `done` under `image.<i>`, `content.media.id` also `video`. Any other, and any in an operation without `done`: refused.

**What proves a thing** is less than at Meta, where the token of one Page refuses what belongs to another. Here only our side can: the ids of `look`, `edit`, `remove`, `figures` and the comments come from a row of this very channel, never from an input. Say so at the type `Ask`, and in a line `for TPO2` and one `for TPO6` in DECISIONS.
No refusing case of accounts.test.ts may pass, but one: a removal, when the id is the ask's; with another id it stays refused, and both stand there. Passing cases with a free picture or video get it into their `done`; those no wire writes may become refusals. The report lists them all.

**4. Texts of the customer.** Only `commentary` counts as a text today, so a title that begins with a URN would raise the alarm. A person may write anything in exactly these members, by their whole path: `commentary`, `patch.$set.commentary`, `content.article.title`, `content.article.thumbnailAltText`, `content.media.title`, `content.media.altText`, `content.multiImage.images[].altText`, `message.text`. The same name elsewhere is read as before.

**5. The table of codes** takes `upload_gone`, `maybe_there`, `conflict`, `version`, `unclear`, `strange_answer`, `strange_address`, `not_published`, `not_available`; the other nine stand there. As with Meta the test reads the codes out of the package (`CODES` of its errors.ts, and the recorded answers), so a new one turns it red.
`deadSignIn` stays: 401 with JSON alone, never 403, 426 or 429. `maybe_there` after a `publish` means "look first", never "send again" (line `for TPO2`).

**6. A closed list of query names** at `api.linkedin.com`: `q`, `state`, `count`, `start`, `ids`, `author`, `sortBy`, `viewContext`, `organizationalEntity`, `shares`, `ugcPosts`, `actions`, `timeRange` with `GET`, `action` with `POST`. Test the reader for foreign accounts in a query by itself too, so that it holds without the list.
Hosts, `/dms-uploads/` and the uploads stand as they are: a case each for a picture (with the token) and for a part of a video (without it).

**7. A 404 to the first page of a post's comments** is an empty list for the wire's reader and `unclear` for its `errorOf`. The door hands on both, the answer and `error`. Nothing to build: for `comments.list` the reader has the last word, and of `error` only `sign_in` counts (line `for TPO6`, and a case that shows both).

**8. Tests that say `not_built` of LinkedIn** (connect, fake, requests and transport.test.ts) say what is true now. No network with a connector is without a wire any more, so the word stays with TikTok, X and YouTube; the report names each case.

**9. Documents** are TPO1S21's: three places of docs/ARCHITECTURE.md say that nobody imports the package. Leave them, and name them under `Plan changes needed:` if you find more.

**10. `accounts`.** One organisation without a readable `localizedName` makes the whole list `unclear`, and that customer can connect nothing. The reader gives the server nothing but `unclear`, so only the wire can repair it, as TPO1S07f did at Meta: in `namesIn()` such a name becomes `''`. Everything else still spoils the answer: an entry that is missing, another number, an error that cannot be read, a row of roles that cannot be read. TPO1S06 puts the detail or the id in the place of `''`.
The cases that expected `unclear` for a missing name change, with the reason; a line in DECISIONS, and one `for TPO11`, tells its owners.

**The proof of the whole**: `linkedin.test.ts` puts **every** request of test/recorded/requests.ts through `requestOf` with a fitting row and ask, through `boundsOf` and through `checkRequest`: all pass and are what was recorded. The same with one digit of an id changed, with a foreign `account`, with a foreign id in body or query: none passes. A new key of the package without a row in this test turns it red. Every recorded error goes through `errorIn`, and a table says what each turns: the sign-in, or nothing.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. **You never run the full verify and never wait for one**, whatever `autobuild/RULES.md` says: the track session runs it for the group (`autobuild/RUN.md`, "One full verify for a group") and puts its line in.
  Run the commands this step's gate has and the tests of every package you touched, and write in the place of that line, alone on its line, `Verify: shared, not run by the builder`.
- A new test file that mocks, stubs, spies, sets an environment variable or changes module state starts and ends with the undo block of `packages/server/test/connectors/social-connectors.test.ts`; `pnpm test tools/test/vitest-projects.test.ts` proves it. The count baseline is the session's.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable. No request leaves for LinkedIn.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report, for the session's run. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end of our own section `## Final build, track TPO1`: `- TPO1S07g: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them. `For the live check:` names at least: whether an upload address of LinkedIn has a coded `%2F`, `%2E` or `%5C` in its path (our check refuses it), and what LinkedIn answers for a post of another page of the same person.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. Read the finished `accounts.ts` against every request of packages/posts-wire-linkedin. Two channels of one company at two pages of one person: write a wire that lies (the other page's post, comment, picture, video, figures) and try to get one request out. Can a text of a customer hide a foreign organisation, or raise the alarm?
- Compare accounts.test.ts with the commit before: is there a refusing case that is gone, or passes, beside the one named above? Did request.test.ts of advertising change in more than its sixth pair and its title?
- **You do not run the full verify either.** If you changed something, run this step's commands and the tests of the packages you touched, and write one line into `autobuild/reports/TPO1S07g.review.md`: `Verify: not run, <the commands you ran>`.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- `wireOf('linkedin')` is the real wire; `not_configured` without a client; the pretended one with `POSTS_FAKE=1`; no feature is on that was off
- every request the package can build passes, and none of the changed ones does; a thing whose id is not the ask's and a picture that is not in `done` are refused with nothing at the gate
- six pairs of the header and no more; `BATCH_GET` with `POST`, or at another vendor, is refused
- a title, an alternative text and an answer that begin with the URN of another organisation go out; the same URN in any other member is refused
- each code of the wire goes through `errorIn` unchanged; 401 with JSON: `sign_in`; 403, 426, 429 and 401 without JSON: nothing turns
- a list with a nameless organisation is answered whole; the rest of advertising's tests and `moved-golden.json` are unchanged

## Out of scope

- What an answer writes into a row, and what a list without the page means (TPO1S09); the machine that sends (TPO2) and comments (TPO6): only their lines; the live tools (TPO11).
