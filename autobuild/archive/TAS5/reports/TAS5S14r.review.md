No changes needed.

# TAS5S14r · independent review: what of one person's screen reaches another?

Reviewed on: fable
Verdict: ships

I built and reviewed no other step of this track. I answered the eight questions from the code before I read the
builder's report, then compared. I found no leak and no fault that needs a repair; what is low and stays is rated
under each answer. I changed no file, so there is no `Verify:` line. No frozen contract file was changed by the step
(`git show 0648fd336 --stat -- docs/contracts 'packages/*/test/contract'` is empty). Nothing was copied from
elsewhere, so `THIRD_PARTY.md` needs no row.

Paths without a folder are under `packages/server/src/`, tests under `packages/server/test/share/`.

## The eight answers

Q1: holds
- `procedures/screens-shared.ts:212-234` answers six members and no other: the title the sender typed, the owner's id
  and name (every member sees both through the people lookup), `mine`, `screen`, `removed`, `expiresAt`.
- `share/open.ts:16-23` cuts with `dropText` for everybody but the owner. In `assistant/screens.ts`: `:130`
  (`readableType`) takes out what the policy alone hides (F-TAS10-1), `:632` (`hiddenIn`) takes the whole part for a
  hidden field in a filter, sorting, grouping or measure, `:652` (`literalStays`) keeps only a date, a time, a yes or
  no, an option of a field the viewer sees and a record the viewer reads, `:762` (`cutValues`) empties every text. At
  `:895` the result is checked once more as a screen of the viewer (`checkScreenWith`), so a reference to a type or
  field they may not see cannot be left, whatever the cut did before.
- Tried through the API with a scratch test (removed again): an option and a typed word in one `in` on a choice field
  (it is stored, because any text fits a choice; for the colleague the part is gone and counted); and ten rows that no
  call can store, written with `createShare`: a title inside the stored screen, a `visibleWhen`, a word as `pageSize`,
  as an unknown member of a column and of the settings, as `format`, as the id of a block, in the place of a date, as
  tab id, variable and slot name, and inside a language tag. No answer held the word: the part was gone or the screen
  was `null`.
- What a kept date, time or yes or no can repeat: one real calendar day or one stored moment
  (`packages/records/src/expr/check.ts:66`, `fits`, refuses everything else when the screen is shared), for example a
  day from a record the viewer does not read, typed as a bound on a field the viewer sees. Never a word. Accepted by
  D15 and clause 5.8.
- An error of the record store is thrown on and answered without a word of it (`shared-get-between.test.ts`). The time
  taken tells nothing useful: an unknown and a dead id cost one read by the primary key, and an id cannot be guessed.
- Tests: `generated.test.ts` (run by me: 5,000 pairs and 1,032 marked ones, types 0, fields 0, texts 0, values 0);
  `shared-get.test.ts`, the cases of "TAS5 case 12" and "TAS5 case 18", among them "a field only the policy hides is
  missing too, also where the configuration shows it".
- `test/share/viewers.ts` can fail: three cases feed it a wrong cut and it notices texts, fields and values. It has no
  such case for a type alone; a type's id is looked for in the same way as a field's, so I rate that as nothing.

Q2: holds
- `share/store.ts:408-417` (`openableShare`): no row, a copy, an expired link, one taken back and one whose owner is
  no member now are the same `null`; `procedures/screens-shared.ts:215-217` makes one `NOT_FOUND` of it, and the
  membership of the owner is asked afresh each time (`auth/members.ts:343`). An id that is no UUID never reaches the
  database (`store.ts:393`).
- No other procedure answers for a share: only `procedures/screens-shared.ts` and the two jobs import the store, and
  only `share/` and the export of `server-admin` name the tables. The events `screen.share*` carry the id alone and
  are neither a webhook event nor a row of the change feed.
- Who opens is decided by the session of the request path alone. An address decides only whether a mail counts as
  mail to a member (`share/send.ts:411-413`), never who somebody is.
- Tests in `shared-get.test.ts`: "is one NOT_FOUND, whatever stands in the way", "no API key, however much its role
  may read", "is refused to a person who is signed in to the customer portal only", "a colleague who came in by
  company sign-on", "nobody once the directory took the owner out", "tenant B's member with an id of A is told
  nothing, on either host".

Q3: holds
- `procedures/screens-shared.ts:109-119` stores what `checkScreen` made of the input for the caller, without its
  title; `:170` refuses a support session, `:173` a preview; the contract has no `publicApi`, so no key reaches it. A
  repeated command stores nothing: it answers the first share (`share/store.ts:287-301`).
- The assistant: `assistant/rules/screens.ts` has `share` and `sharedRevoke` as `always` (asked every time),
  `sharedGet` as `never`, `sharedList` as `read`. The card (`assistant/screen-rows.ts:31-33`) shows the rows of the
  checked screen and hides itself for a screen that would be refused; the screen's own title is not on it.
- The builder's F-TAS5-16 (one address in two spellings shown once): read, right. `mailedTo` folds as `same` of
  `share/addresses.ts` does, and the case compares the row with `shareAddresses`.
- Low, not a fault: `sharedList` as `read` hands the person's own titles and addresses to the model when they ask
  about their shares; see Q9.

Q4: holds
- `share/cut.ts:14-21` cuts by the sender's right to read at the moment of sending; `share/copy.ts:132-194` builds
  every row, figure and label through the store of their right to export; `:88-126` (`exportsLess`) adds the line
  that says so, `:53-62` counts what is missing, and the mail names the number.
- Tried with a scratch test (removed again), for a sender who reads companies and may not export them, thirteen
  screens: a chart grouped by the company and by a formula over it, a calendar and a board titled by them, a detail
  of the company and of a deal, a list and a count of companies, a list sorted by the formula, a list and a count
  filtered by it. The name of the company was in no copy. A part that needs the company was empty and counted, and
  every copy had the line about records that may not be exported.
- Low, stays: where the sender may not export the name of a related record, the copy prints that record's id in its
  place. It is the value of a field of a record they may export, and it is no name.
- A read that failed: a list or a figure fails the copy (`print/load.ts:601-604`, `print/build.ts:561`), and one
  stopped by a limit or a refusal is counted and named. The builder's sentence "a read that fails stops the copy" is
  too short for one case: a label stopped by the guard of the store leaves the id in the place of the name without a
  word (`print/load.ts:826-833`). Low: it shows less, and an id cannot be taken for a name. A screen's paper form asks
  for no formula and no single record, so those two branches are not reached by a copy.
- Less than the screen: the currencies and the groups of a chart, the period of a calendar and the amounts that are
  not converted each have their line (`packages/print/src/report/screen.ts:103-158`, `share/page.ts:343-352` and
  `:468-470`). F-TAS5-7 to F-TAS5-9 stand as they are.
- Tests: `copy.test.ts` "holds no row and no figure of a record the person reads but may not export", "reads a
  condition on user.id as the given person", "prints of a detail the named record only", "prints no row for a
  condition on a field the person never sees", "has the line when the right is narrower for the type of a reference
  on the screen"; `wired.test.ts` "leaves out and counts a record deleted and one no longer readable since the press".

Q5: holds
- `share/send.ts:176-209` (`standingNow`) reads the sender, the features, the account and, for a copy, the version of
  the rights with caches of its own; `:417` asks it before every claim. The version covers the roles held, the
  published configuration and the attributes (`context.ts:137-146`). What it does not notice is a change of one
  record (its owner, its stage, a date that passes): the cut and the reads of the copy catch that when the PDF is
  made.
- What can still slip: the PDF is made once in a run, so a record that the sender loses within the same run, at most
  15 seconds, can still be in the mails of that run; and a change between the question and the provider's call. Both
  are written at the top of the file, and I accept them.
- No run without end: a slow question uses up an attempt (`:236-247`), a failing one ends the share on the last
  attempt (`:217-230`), and a share that only ever meets a busy database is closed by the daily job after 24 hours
  (`share/store.ts:1043-1047`).
- Tests: the group "asked again before each mail" of `send.test.ts`, among them "stops a copy between two addresses
  when an attribute of the sender changes", "fails a run whose question is slow every time, five times and no more".

Q9: holds
- Audit rows hold ids, counts, domains and fingerprints (`share/store.ts:333-338`), events and the job the id alone,
  errors a code. The one log line of the track holds the id and a code (`procedures/screens-shared.ts:161`). Tests:
  `share.test.ts` "writes no title, note, address or word of the screen but in the row", `send.test.ts` "writes no
  address, title, note or screen into the audit log, an event or a log line".
- After 30 days the row has no address and no note (`share/store.ts:1040-1041`); the title stays as long as the link
  lives, because the viewer is shown it.
- Low, by design: the audit row keeps the domain and the fingerprint of each address longer than the row keeps the
  address. The fingerprint is the hash of the tenant's id and the address (`email/hash.ts:9-13`), so whoever reads
  the audit log can confirm an address they guess. The message log does the same.
- Low: when a person asks the assistant what they shared, the answer can repeat addresses and is kept with the
  conversation, past the 30 days. It is withheld when the conversation is shown again (`overflow`), but it is stored.
- What the sender learns of an address: one of four words. F-TAS5-10 stands as rated: in a workspace whose mail to
  outsiders is held, `sent` beside `not_sent` tells who is a member, up to 250 addresses a day, and each test mails
  that member under the sender's name. Nothing tells more: no answer holds the audience, a reason or a mail id.

Q10: holds
- An opening nobody noted (`procedures/screens-shared.ts:156-163`): low. The reader gets only what they may see on
  their own pages anyway, and cannot make the note fail on purpose with any certainty: only a database of the
  workspace that is busy at that moment does it. The line in the log names the share, not the reader.
- A link after the feature is off does not open (`:214`, and the request path for `assistant.share`); it opens again
  for the rest of its days when the feature returns. It can be taken back without the feature and in every stage of
  an unpaid workspace (`procedures.test.ts`, three cases).
- A workspace whose account is not open mails nothing and the share ends (`share/send.ts:193-195`). One mail can
  still go out: the one whose call began before the question, and it is then called `unconfirmed`, never "not sent".
  A paying workspace is not stopped by it: only a status other than `active` or the stages `restricted` and `shut`
  count (`packages/jobs/src/account.ts:58-60`).
- After a revocation nothing new is claimed (`share/store.ts:750-752`); after its end the row goes with its openings
  (`:1115`). A restore keeps both tables as they are (`packages/db/src/tenant-tables.ts:237-238`), so a share taken
  back stays taken back. The export names both tables with every column.
- The shares of somebody the directory took out open for nobody, and open again when that person is made a member
  again. Low: every viewer still gets only their own view.
- What the erasure of one person (T12I) will have to empty: `shared_screens` (owner, title, addresses, note),
  `shared_screen_opens` (`user_id`), the audit rows of both, and the conversations named under Q9.

Q11: holds
- `apps/client/src/next-path.ts:72-75`: only `/shared/<uuid>` with at most one slash behind it, never on the app
  host; both callers (`router.tsx:146`, `views/root.tsx:107`) hand it to main's `loginHref`, which runs `safeNext`
  again. The track adds no other way to a `next`.
- The page keeps nothing: `views/shared-screen.tsx:21-34` (no cache after the visit, no second request by itself),
  `:116-119` an error goes before an answer. "Share" is offered to the owner alone (`:191`). The list of own shares
  takes an answer only for the person who asked (`views/settings/shared.tsx:169`). The form sends at once or not at
  all and keeps nothing (`packages/runtime/src/share/ShareScreen.tsx:146-149`).
- The texts of the form say what a link and a copy give away, and are right against the server: the name, the typed
  title, what is cut, that a date stays, 90 days, and that a copy cannot be called back.
- The builder's F-TAS5-15 (a repeated press answered with a dead link): read, right; the form takes a new command on
  `key_reused`.
- F-TAS5-12 (a page open when the share is taken back keeps title, name and arrangement until it is left): low, as
  rated. Every block still reads with the viewer's own rights, and the next opening is refused.
- Tests (run by me): `apps/client/test/shared-screen.test.tsx` and `shared-sign-in.test.tsx`, 2 files of the 7 I
  ran, all 267 cases passed.

## What I ran

- `node tools/checks/findings.mjs --closed TAS5S14r`, `--schema`, `--report`: each `findings ok`.
- `pnpm test` on `packages/server/test/share/{mail,store,generated,shared-get}.test.ts`,
  `packages/server/test/assistant/card.test.ts`, `packages/server/test/notifications/kinds.test.ts`,
  `apps/client/test/shared-screen.test.tsx`, `apps/client/test/shared-sign-in.test.tsx`: all passed.
- Three scratch tests of my own (the two named under Q1 and Q4, and one that asked whether a member can set a long
  name: no, `/api/auth/update-user` answers 404). All three are removed; the tree holds no change of mine.
- Not run, as the brief says for a reviewer who changes nothing: `pnpm verify`, the browser test and the KPI gates.

## For the chain session

- Low, not repaired, no fault today: `holdsWebAddress` (`share/plain-line.ts:52-58`) takes time by the square of the
  length of its text: 100,000 characters of `a.` took 4.3 seconds here, and a job cannot be stopped inside it. No
  text longer than a few hundred characters reaches it now: a title has at most 120, a person's name at most 100
  from company sign-on and 256 from a directory, and `/update-user` is blocked. Whoever opens another way to set a
  name must bound it, or the rule must refuse a long text first.
- The builder's TAS5-merge3-L1 (a closed account keeps its addresses past the 30 days) stands as written there.
