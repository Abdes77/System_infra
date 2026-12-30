# TPO1, tenth merge of main (ce3475a2dd): independent review

30 December 2026. Reviewed: the merge commit 56a1fe7307 (parents 48898c6441, this track, and ce3475a2dd, main; common commit
37dc321c4c). The reviewer did not see it being made.

**Verdict: the merge is sound; nothing had to be repaired and nothing was changed.** By reading and static checks only.
LinkedIn's wire, which main brings, is entered by nobody yet: that takes a step of its own, and more than one line (section 3).

## Findings

| # | Severity | Finding | What was done |
| --- | --- | --- | --- |
| 1 | high for posting, nothing breaks today | No step not built yet enters `packages/posts-wire-linkedin`. With the entry alone, 10 of its 29 requests would be refused by our own checks, most with the staff alarm `wrong_account`: no picture, no video, no change, no removal, no reading of comments | a new step, below |
| 2 | medium, TPO1S09 | At LinkedIn `facts` proves that the organisation exists, not that this person may still post there. "Not listed and `facts` says `not_found`" therefore never turns a channel whose person lost the role | below |
| 3 | low, optional | `packages/server/test/billing/plan-keys.test.ts` names `personal.*` and the staff-only keys. That `posts.*` is in no plan holds in both lists (`testing.ts`, `billing/support.ts`), but this test does not say so | left |

## 1. The files both sides changed

- 33 files. For every line, its count in the merge is ours plus main's minus the common commit's. The only differences are the hand-made places: the titles of the two contract tests,
  the counts and title of `tenant-tables.test.ts`, separators and one moved comment in `testing.ts` and `billing/support.ts`. Each side is whole, once; main's `personal.*` stands before `posts.*`.
- No file only one side changed (213 ours, 821 main's) differs from that side. No conflict marker is left.
- `TENANT_TABLES`, imported: 66 restore, 81 keep, 2 counter, 7 guard, 9 transient, as the test says. 128 feature keys, each once, in the order of the features.

## 2. What git does not show

- Export columns, `RESTORE_OUTSIDE`, the deletion of our three platform tables, the isolation inputs, the list of audited reads, the gate and no-record-data tests: both sides are listed once.
- Staff permissions: `posts.read` and `posts.manage` are ours; main's `personalSwitch` uses `jobs.manage`.
- `exceptions.json`: main added `personal.sweep`; this merge brings no job of ours. `personal-tables` passes; our code imports nothing personal.
- Migrations: main's tenant 4700 and platform 4701 share no table with our 5800 to 5808.

## 3. The wires and the steps ahead

- **Meta, Google, `packages/posts`.** Main changed nothing in `posts-wire-meta` or `posts-wire-google`; in `packages/posts` only `test/signs.test.ts`. Nothing in the steps ahead breaks by it.
- **Conflicts to expect when the steps ahead go on this merge**: `.dependency-cruiser.cjs`, `tools/build/preview-client.mjs`, `tools/dev/vite-app.mjs`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`: keep both sides
  (in the two vite files main's `permissionsPolicy` and our `apiProxy`). `tools/test/count-baseline.json` is made anew.
- **What lets LinkedIn's wire send.** The package has no switch. It sends when it stands in `WIRES`, `OAUTH_LINKEDIN_SOCIAL_ID` and `_SECRET` are set, `posts.core` and `posts.linkedin` are on (both start off),
  staff have not switched it off, and the channel is active. So the entry alone turns nothing on.
- The package has no README. What it expects of its caller: `docs/ARCHITECTURE.md`, "Posts on channels: the wire for LinkedIn (track TPO11)", "What the caller does himself".

## 4. Frozen files

Changed by this review: none. Different from main in the merge: `docs/contracts/tenancy.md` and `packages/db/test/contract/platform-api.test.ts`, both this track's own, reviewed earlier. The manifest fits all 54 files.

## Database tests owed

- `packages/db/test/`: `contract/*`, `tenant-tables`, `post-channels-table`, `post-platform`, `post-costs`, `platform/staff-roles`, `personal-users-table`, `personal-switch`, `personal`, and the test that compares the schema with the migrations
- `packages/server/test/`: `billing/*`, `isolation/{platform-api,client-functions,whole,connection-uses}`, `isolation-jobs`, `personal/*`, `connectors/*`, `connectors/send/*`, `posts/switches`, `export/export-secrets`, `settings-module/registry`, `assistant/parity`
- `packages/server-admin/test/`: `coverage`, `gate/gate`, `overrides/no-record-data`, `personal-switch`, `posts/*`, `export-delete/{export-delete,personal-layer}`, `restore/{swap,outside}`, `trials/lock-order`, `fleet/*`, `staff-roles/matrix`
- `tools/seed/platform.test.ts`

## For the later step that enters LinkedIn's wire

Suggested: `TPO1S07g`, kind integrate, on the pattern of TPO1S07f, after it and before TPO1S09. All of this is by reading.

**Refused today, of the 29 requests** (keys of `packages/posts-wire-linkedin/test/recorded/keys.ts`): `image.status`, `video.finish`, `video.status`, `edit`, `remove`, `comments.list`, `comments.under`, `comments.one`, `names.people`, `names.organizations`.

1. **Entry.** `linkedin` from `@erp/posts-wire-linkedin` in `WIRES` of `packages/server/src/posts/wires.ts`, with its head comment ("LinkedIn alone has a connector and no wire"); the package in `packages/server/package.json`
   (`pnpm install --offline`, with the lock file); `T('posts-wire-linkedin')` for `packages/server` in `.dependency-cruiser.cjs`. The rule `posts-wire-only-in-wires` covers it by its pattern.
2. **The header `BATCH_GET`.** `image.status` sends `x-restli-method: BATCH_GET`, which `RESTLI_METHODS` in `packages/server/src/connectors/send/request.ts` does not know; so no post with a picture can go. Add `BATCH_GET: 'GET'`: a read by `GET`
   shows no less than the first line. In `packages/server/test/advertising/transport/request.test.ts` the exact list of pairs grows from five to six (`'BATCH_GET GET'`), with its title. The step must be allowed to change that test: it is a shared check of advertising.
3. **Whose thing a request names** (`posts/accounts.ts`). LinkedIn's row of `OBJECTS` (`GET look` alone) gives way to a closed table by operation, method and path, as for Meta. The request's `account` is the row's, and the id is, sign for sign, the ask's:

   | Operation | Request | The id is |
   | --- | --- | --- |
   | `prepare` | `GET /rest/images?ids=List(…)` | exactly the `done.values['image.<i>']` |
   | `prepare` | `GET /rest/videos/<urn>`; `POST /rest/videos?action=finalizeUpload`, `video` in the body | `done.values.video` |
   | `look` | `GET /rest/posts/<urn>` | `plan.externalId` |
   | `edit`, `remove` | `POST`, `DELETE /rest/posts/<urn>` | `externalId` |
   | `comments.list` | `GET /rest/socialActions/<urn>/comments` | `under`, else `post` |
   | `comments.one` | the same with `/<number>` | thread and number of `comment` |
   | `comments.answer` | `POST` there, and `parentComment` | `to.comment` |
   | `comments.names` | `GET /rest/organizationsLookup?ids=…`, `GET /v2/people?ids=…` (the only path below `/v2`) | exactly the `refs`, organisations and persons apart |
   | `figures` | `shares`, `ugcPosts` in the query | only `ids` |

   No row for `publish`. The picture and video ids in the body of a post (`content.media`, `multiImage`, `article.thumbnail`) are only values of `done`. The wire writes ids of comments in one long form (`commentOf`), so compare in that form.
   Why it matters more than at Meta: one person's token serves several pages, so LinkedIn does not refuse a thing of another page of the same person.
4. **Texts of the customer.** `LINKEDIN_TEXTS` holds `commentary` alone. A `title`, `altText`, `thumbnailAltText` or an answer's `message.text` that begins with a URN would be `wrong_account` with an alarm. Add them, at those members only.
5. **Codes** (`posts/answers.ts`, `CODES`): `upload_gone maybe_there conflict version unclear strange_answer strange_address not_published not_available` are missing, and each would become `unknown`. `deadSignIn` fits: 401 with JSON alone, never 403, 426, 429.
6. **`posts/channels/networks.ts`**: the comment that waits for TPO11. A closed list of query names, as Meta has: `q state count start ids author sortBy viewContext organizationalEntity shares ugcPosts actions timeRange` with `GET`, `action` with `POST`.
   Hosts, `/dms-uploads/` in `upload-box.ts` and `uploads.ts` fit as they are.
7. **New test `packages/server/test/posts/linkedin.test.ts`**, like `meta.test.ts`: every recorded request with its ask through `requestOf` and `checkRequest`: all pass. With one digit changed, a foreign `account`, or a foreign id in body or query: none. Every code and error row through `errorIn`.
8. **Tests that say `not_built` of LinkedIn** and keep the word with a network that has no wire: `connect`, `fake`, `requests` and `transport.test.ts` in `packages/server/test/posts/`. In `accounts.test.ts` a removal passes with the ask's id and is refused with another; no other refusing case may go. `answers.test.ts` gets the codes.
9. **Documents**: in `docs/ARCHITECTURE.md` the row of the package, its line in the list of imports and the head of TPO11's section say that nobody imports it.
10. **To decide**: one organisation without `localizedName` makes the whole list of accounts `unclear` (`namesIn` in the package's `accounts.ts`), so that customer can connect nothing. TPO1S07f repaired the same at Meta with the name `''`.

Open points: the database tests above are owed. An upload address of LinkedIn with a coded `%2F`, `%2E` or `%5C` in its path would be refused by our check; whether LinkedIn sends one is for the live check. A 404 to the first page of a post's comments is an empty list for the wire's reader and `unclear` for its `errorOf`; which of the two the door hands on was not followed to its end.
For Fable: the table of point 3: at LinkedIn the token does not separate two pages of one person, so our reader is the only guard.
For Fable: finding 2: whether a list of roles read to its end may turn a LinkedIn channel, although `facts` answers well.
Plan changes needed: a new step (`TPO1S07g`) enters LinkedIn's wire, the ten points above; it stands in `autobuild/plan.json` after TPO1S07f, and TPO1S09 depends on it.
Plan changes needed: TPO1S09: "TPO11 brings it" is done, the wire has `facts`; but the rule for a page that is not listed needs its own row for LinkedIn (finding 2). Either a complete list without the page counts there, or it is a note and a line for the live check. A weaker role comes as `blocked: role_missing` and turns at once, as the brief says.
Plan changes needed: TPO1S18: question 1 names the new step; question 3 also the real `linkedin` with a post, a comment and a picture of another page of the same person; the pathspec gets `':!packages/posts-wire-linkedin' ':!packages/linkedin-restli'`.
Plan changes needed: TPO1S13, TPO1S15: LinkedIn is `ready` or `not_configured`, no longer `not_built`; the texts fit.
Plan changes needed: TPO1S20: the reports of the new step, and its files beyond the spec's list (`connectors/send/request.ts` and its advertising test).
Plan changes needed: TPO1S21: it also corrects what TPO11 wrote in `docs/ARCHITECTURE.md`, and points TPO2 and TPO6 to "What the caller does himself" there: look at each post after the 201, `maybe_there` means look first, ids only from own rows, names kept 24 and texts of comments 48 hours.
Verify: not run, reading only, with `git show --remerge-diff`, a script that counts every line of the 33 files on both sides, `git merge-tree` with the steps ahead, a static import of the lists of tables and keys, `node tools/checks/frozen.mjs` and `node tools/checks/personal-tables.mjs` (both pass).
