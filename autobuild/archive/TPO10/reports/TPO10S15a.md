STATUS: DONE

# TPO10S15a: Documents and acceptance

Verify: exit 0

This is GitHub's whole run on draft pull request 299, head `4fb3776b5` (this step's documents with main `79c123d8e` merged),
30 December 2026: `static` (typecheck, lint, check) and all eight parts of `tests` green, 151,063 tests passed, 89 skipped, 0
failed; job `verify` green, job `e2e` (three parts of the browser suite and the second-factor suite) green. By the rule of
the chain session of that day it stands for the local run. After it only this report, the hand-over note and the state file changed.

Two whole local runs before it ended with exit 1, each only on tests of `main` outside this track, none in its package:
1. main `4117a9995`: 6 failed, 149,649 passed: `packages/server-admin/test/revenue/deletion.test.ts`,
   `packages/server-admin/test/restore/imports.test.ts`, `packages/server/test/sites/door/review-order41.test.ts`; each passes alone.
2. main `13d894911`: 5 failed, 149,662 passed: `deletion.test.ts` again (`tools/db/prune-test-tenants.test.ts` left an old
   sign-up it could not clear; repaired in main by pull request 292) and `packages/ads-wire-google/test/media.test.ts`
   (its limit of one second, on a busy machine; open, for the keeper).

`pnpm test:e2e` locally, on the content of run 2: 235 passed, exit 0.

This step changed documents and this report, no code.

The documents of the track were written by the step TPO10S15 and are in the tree. This step compared statements of the
new sections with the code, looked at what the last merge of `main` did to them, and made two imprecise statements exact.

## Done when

| Command or condition | Result |
| --- | --- |
| `node autobuild/steps/tpo10-checks.mjs docs` | before this report existed, its only errors were the missing lines and table rows of this report; no "lines deleted", all sections and lines found. Its conditions on the report were checked on a draft by a copy of them |
| `node tools/checks/kpi-log.mjs TPO10-K1` | `kpi-log ok: row for TPO10-K1` (38 of 38, `docs/KPI_LOG.md`; `autobuild/kpi.json` as recorded before) |
| Names of the new text exist | a script looked up the 179 backticked names of the three sections and the line of `docs/HUMAN_TODO.md` in the package, its tests, `packages/posts/src`, `tools/posts`, the research page, `package.json` and `.dependency-cruiser.cjs`. Not found as one string: requests written with placeholders (`POST /<page>/feed` and the like), values written as `name: value`, the two `{a,b}` file lists, the changelog address with `<n>`, commands, and `posts/wires.ts` |
| Table and `For ...` lines | below |
| The gate's other commands and the full `pnpm verify` | not run by the builder; the whole run is the one above, the rest is the gate's |

## Statements compared with the code

| Statement (`docs/ARCHITECTURE.md`, `docs/HOWTO.md`) | Compared with | Result |
| --- | --- | --- |
| Version `v27.0`, the two hosts; the token in `authorization`, the proof last in the query | `src/constants.ts`, `src/request.ts` | right |
| Calls of words, links and pictures at Facebook; pictures kept 24 hours | `src/facebook/post.ts` | right |
| Calls of a Reel; the answer to the finish is `accepted` | `src/facebook/reel.ts` | right |
| Containers of Instagram, the mark for AI, state again after a minute, limit after 10 minutes, ceiling 50 | `src/instagram/post.ts`, `src/accounts.ts`, `packages/posts/src/rules/instagram.json` | right |
| The classes of an error | `src/errors.ts` | two rows were not told: 4/2207051 is `refused`, and `not_supported` is `by_hand` on a `DELETE`; added |
| Whose account (`accountOf`) | `src/account-of.ts`, `test/whole.test.ts` (`TOKEN_ALONE`) | "from the address and the body" and "repeats the `account` handed in" were not exact; a paragraph added |
| The unseen first step and what a look asks | `src/facebook/look.ts`, `src/instagram/look.ts` | right |
| `edit` and `remove` | `src/facebook/change.ts`, `src/instagram/change.ts`, the two `wire.ts` | right |
| Figures and their metrics | `src/facebook/figures.ts`, `src/instagram/figures.ts` | right |
| The webhook fields of a Page, Facebook wire only; `facts` | `src/facebook/fields.ts`, `src/accounts.ts`, the two `wire.ts` | right |
| HOWTO: the version constant, the tests that name it, the tool, the rule files, "Change a number of a network" | `src/constants.ts`, `test/graph/form.ts`, `tools/posts/`, `packages/posts/src/rules/`, `docs/HOWTO.md` | right |

Paths of `src` and `test` are those of `packages/posts-wire-meta`.

## The last merge of `main`

The sections of this track are whole and in their places: the row of section 1 and the import line of
`docs/ARCHITECTURE.md`, its section at the end, the section of `docs/HOWTO.md`, "Final build, track TPO10" at the end of
`docs/BUILD_REPORT.md`, the line under 12.TPO-8 of `docs/HUMAN_TODO.md`, the row at the end of `docs/KPI_LOG.md`.
`packages/server/src/posts/wires.ts` does not exist (no `packages/server/src/posts/`).

## Requirements

Tests are in `packages/posts-wire-meta/test/`. Command for each row: `pnpm test packages/posts-wire-meta`
(`Test Files  22 passed (22)`, `Tests  4227 passed (4227)`, run when the documents were written, before the last merge
of `main`, which changed no code file of this track; the full `pnpm verify` of the merge commit, which contains these
files, is the line `Verify:` above). Each file and test name of the table was found again with `grep` in this step.

| Requirement | Test file, and name of the test | Only the live check proves |
| --- | --- | --- |
| Q58.1001 Facts first | `packages/posts-wire-meta/test/recorded.test.ts` (each recorded file names page, day and `confirmed`; "open.json holds exactly the keys that are not built"), `packages/posts-wire-meta/test/whole.test.ts` "every form has its recorded request, and every recorded request its form" | every key under "For the live check"; that Meta answers as its pages say |
| Q58.1002 Accounts | `packages/posts-wire-meta/test/accounts.test.ts` "a Page, and its Instagram account with the Page as parent", "tasks that are no list give no right", "names what was given, not what was declined or has expired" | `accounts_fields`, `accounts_limit`, `accounts_tasks`, `granted_me` (by hand) |
| Q58.1003 Facebook | `packages/posts-wire-meta/test/facebook/post.test.ts` "words with a link are compared whole", "three pictures: three unseen uploads, then the post with them in order"; `packages/posts-wire-meta/test/facebook/reel.test.ts` "begins, uploads by address, asks, finishes", "marks a file made with AI and leaves an empty text out" | departed from `DRAFT`, see the spec (`fb_reel_draft`); `fb_reel_twice`, `fb_second_step`, `fb_upload_address` |
| Q58.1004 Instagram | `packages/posts-wire-meta/test/instagram/post.test.ts` "a row of ten is fourteen calls", "a wait ends the walk and leaves done", "a config_issue %s beside an id is a success", "of 1,000 characters goes, of 1,001 throws"; `packages/posts-wire-meta/test/accounts.test.ts` "a total of %i gives %i a day" | `ig_limit_fifty`, `ig_publish_twice`, `ig_publish_running`, `ig_status_error` |
| Q58.1005 Look | `packages/posts-wire-meta/test/facebook/look.test.ts` "is asked with its fields, then by the cursor", "gives a post by its code in the link, one by its code in the text, one by its text alone"; `packages/posts-wire-meta/test/instagram/look.test.ts` "the container, the list, the list by its cursor", "gives each with its address and the link that holds the code" | `fb_feed_fields`, `fb_feed_newest_first`, `ig_media_newest_first`, `ig_published_kept` (by hand) |
| Q58.1006 Change and delete | `packages/posts-wire-meta/test/change.test.ts` "a post of the Page names it in its id", "a post on Instagram can be taken back alone", and its rows of codes to `by_hand` | `fb_remove_ours`, `fb_remove_refused`, `fb_reel_edit`, `fb_reel_remove` |
| Q58.1007 Comments | `packages/posts-wire-meta/test/notices.test.ts` "reads both forms, always as added and without the comment", "gives hidden, shown, hidden of one id as shown, hidden"; `packages/posts-wire-meta/test/comments.test.ts` "facebook: own and others, the post, the parent and nothing about hiding", "facebook: one, answer and hide"; `packages/posts-wire-meta/test/fields.test.ts` "writes the whole list to the Page" | `fb_comment_own`, `ig_comment_own`, `fb_fields_own`, and by hand `fb_notice_own`, `fb_fields_replace` |
| Q58.1008 Figures | `packages/posts-wire-meta/test/figures.test.ts` "of a Reel asks its one metric and never the people reached", "a Reel has no people reached and no clicks, whatever the answer holds", "none: every figure is null" | a Reel at Facebook has neither people reached nor clicks (TPO10S11's line in `docs/DECISIONS.md`); `fb_figures_value`, `fb_figures_empty`, `fb_reel_plays` |
| Q58.1009 Whose account | `packages/posts-wire-meta/test/whole.test.ts` "$title names its own", "$title with an id of somebody else" | whether Meta refuses a foreign object to our token (never tried) |
| Q58.1010 Errors | `packages/posts-wire-meta/test/errors.test.ts` "%s is %s %s" (the table), "leaves later, with its wait"; `packages/posts-wire-meta/test/broken.test.ts` "2,000 broken answers" | `fb_role_lost` (by hand), `fb_remove_twice`, `ig_remove_twice` |

## Hand-over

Deploy: nothing

Wires: handed to TPO1. `packages/server/src/posts/wires.ts` is on neither this branch nor `origin/main`. When TPO1 makes
it: enter in its form `import { facebook, instagram } from '@erp/posts-wire-meta';`; add `"@erp/posts-wire-meta": "workspace:*"`
to `packages/server/package.json`; add `T('posts-wire-meta')` to `packages/server` in `.dependency-cruiser.cjs`;
`pnpm install`; its tests.

Not verified: Meta was never called. Every answer is written from Meta's pages; the live tool was not run.

For TPO1:
- Enter the wires (above). The gate fills `{{secret:oauthAccessToken}}` and `{{secret:appSecretProof}}` in address and headers, never in a body; the file of a Reel goes by `rupload.facebook.com` with the token and the file's signed address in headers, neither in a log.
- "The token alone is the guard": where an id names no account, `accountOf` repeats the `account` handed in, also for a foreign object. An id is used only when it is stored for this channel. Ask `accountOf` before a placeholder is filled.
- Meta wants the task `MODERATE` for comments and `ANALYZE` for figures; `FoundAccount` has no place for either.
- `facts` at Facebook proves that the Page is there, not that the person may post. `role_missing` takes down one channel, never the connection; `gone_or_no_right` leaves open which.
- Names from `readAccounts` come with control and direction signs and of any length: clean and cut them.
- The host of our files lets `facebookexternalhit/1.1` in and asks for no sign-in. Stop a list after 100 pages.

For TPO2:
- The list of caller rules is in `docs/ARCHITECTURE.md`, "What the caller must do himself"; every line "for TPO2" of `docs/DECISIONS.md` (TPO10S07b to TPO10S15) holds, the newer one where two differ.
- A Reel has no `DRAFT` step (other than design section 6). Before every second step `prepare` runs until null. A new version and *renew* begin with `NOTHING_PREPARED`.
- `already_public` while `preparing`: to `unsure` and looked for. `refused` or `not_found` after an earlier sending without a known end is never booked as refused. `duplicate` means look again.
- Meta refuses a video whose host keeps `facebookexternalhit/1.1` out by its `robots.txt`: the host of the signed
  addresses must let it in.
- A wait: at Instagram after the fifth the container is kept (asked every 15 minutes until `keptUntil` while `sentAt` is null); a Reel's after the fifth begins anew while `sentAt` is null, within one cap over the whole preparation; with `sentAt` set both go to `unsure`.
- `later` `quota` is asked hourly, at most 24 times, outside the five retries; nothing sent and a cap used up is `held`.
- Looks at 1, 5, 15 and 60 minutes; after `isPublic` one fitting post is taken only at the last look. At Facebook only `ours: true`.
- `config_issue` `CAPTION_NOT_ATTACHED` is a post without its text that `PublishAnswer` cannot say. `@[<page id>]` in a text is a mention, carried out by Meta. `otherIds` are stored beside the post's id and are never a second post.
- One way to two posts is left: a first publishing that Meta carries out only after the second (`ig_publish_twice`, `fb_reel_twice`).

For TPO6:
- Comments are not certainly newest first at Facebook: read on. `own` false with `authorRef` null is "not known". An id that `answer` gave back is ours. A drafted answer is shown before release (`@[<id>]` mentions).
- A late `added` never overwrites or revives a row; keep `removed`, `hidden`, `shown` without a row; `hidden` null changes nothing. A comment is gone when `one` says `not_found` and a complete list lacks it; ask `one` again from time to time and before an answer.
- A notice's post is compared with `externalId` and `otherIds`; a notice whose post is null or unknown is never answered by itself.
- A lost answer: read the list several times; after that only a person sends again.
- Webhook fields: Facebook wire with the Page behind an Instagram account; read, join, write under one lock per Page across workspaces; nothing after `unclear`; compare with all names our tracks need.
- `hide` only ids from a notice or a list; an own Instagram comment cannot be hidden.

For TPO7:
- null in every row at Facebook can be a missing `read_insights`: look in `granted` first. A Reel has "shown" alone (`fb_reels_total_plays`, replays counted). One post for each request.

For TPO9:
- `FoundComment.hidden` in `packages/posts/src/wire.ts` does not say that null means "not said".
- Rule files, `facebook.json`: `video.codecs` null (H.264, H.265, VP9, AV1 named), `edit` `text` holds for posts of our app and is not shown for a Reel, a Reel has no `reached` or `clicks`, `figureDays` null ("Only the last two years"). `instagram.json`: `video.codecs` null (HEVC, H264), `video.ratioFrom`, `ratioTo` null (0.01 to 10), `figureDays` null (2 years), notes of `pictures.max` and `perDay` should name both numbers Meta gives. The whole list: `autobuild/reports/TPO10S01b.md`.
- The pretended Facebook refuses a link without words (`empty`), where Meta's page allows it.
- The slow `MANY_MARKS` pattern that TPO10 reported is already repaired on `main` (`packages/posts/src/text.ts`).

## Outside what the spec owns (item 7)

none. `git diff --name-status origin/main...HEAD`: the package, the research page, the live tool and its test, documents,
the shared lists (`.dependency-cruiser.cjs`, `tools/checks/layout.mjs`, `pnpm-lock.yaml`) and `autobuild/`. No file is
deleted (`--diff-filter=D` is empty). Working tree: `docs/ARCHITECTURE.md` and `docs/DECISIONS.md` (added lines only),
this report, and `autobuild/state.json`, which is the orchestrator's.

Deviations: of the gate's commands only `docs` and `kpi-log` were run, as the brief of this step says. Items 1 to 6 of
the brief were not written anew; they are in the tree.

Skipped: the live run (`docs/HUMAN_TODO.md`, 12.TPO-8).

Rule 14: nothing generic in this step.
