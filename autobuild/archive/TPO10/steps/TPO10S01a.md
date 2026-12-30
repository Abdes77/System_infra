# TPO10S01a: Facts: the pages and the requests

## Gate

`node autobuild/steps/tpo10-checks.mjs facts`, then `node tools/verify.mjs --only check`. No code, so no full verify.

## Outcome

`docs/research/posting-meta.md` holds, for each request the wire will write, what Meta's page says: path, fields, answer, page, day. You collect and quote; you do not judge. TPO10S01b adds the error codes, the contradictions and the list for the live check.

## Read

- `autobuild/steps/TPO10-COMMON.md` (how a page is fetched)
- `docs/research/advertising-wire-meta.md` lines 1 to 60 and "listIdentities" (form; facts taken over keep **their** day)
- Meta's pages, one after the other: fetch, `grep -n` the parts, write the sections, next page. `D` is `https://developers.facebook.com`, `P` is `D/documentation/instagram-platform`, `Q` is `P/instagram-graph-api/reference`:
  - F1 `D/documentation/pages-api/posts.md`; F2 `D/docs/graph-api/reference/page/feed`; F3 `…/page/photos`; F4 `D/documentation/video-api/guides/reels-publishing.md`, `…/page/video_reels`; F5 `D/docs/graph-api/webhooks/reference/page`, `D/documentation/pages-api/webhooks-for-pages.md`; F6 `…/page-post`; F7 `…/insights`, `…/page-post/insights`, `…/video/video_insights`
  - I1 `P/content-publishing.md`; I2 `Q/ig-user/media.md`; I3 `P/reference/instagram-media.md`; I4 `P/comment-moderation.md`; I5 `P/insights.md`, `P/reference/instagram-media/insights.md`; I6 `Q/ig-user/media_publish.md`; `Q/ig-user/content_publishing_limit.md`, `Q/ig-container.md`, `Q/ig-comment.md`, `Q/ig-comment/replies.md`, `Q/ig-media/comments.md`; `P/webhooks/setup.md`, `P/webhooks/examples.md`
  - `D/docs/graph-api/reference/{user/accounts,user/permissions,page,page/subscribed_apps,object/comments,comment,story-attachment}`, `D/docs/graph-api/results`; `D/documentation/pages-api/comments-mentions.md`

## Owns

`docs/research/posting-meta.md`; `docs/DECISIONS.md` (lines at its end).

## Do not change

Every other file. `packages/posts` belongs to track TPO9.

## Form

`## Pages read`: a table with short name, address, day, and what could not be read. `## Requests`: one `### <key>` for each of: `accounts`, `granted`, `facts`, `fb.photo`, `fb.post`, `fb.reel.start`, `fb.reel.upload`, `fb.reel.status`, `fb.reel.finish`, `ig.child`, `ig.container`, `ig.reel`, `ig.status`, `ig.limit`, `ig.publish`, `fb.look.feed`, `fb.look.reel`, `ig.look.container`, `ig.look.media`, `fb.edit`, `fb.remove`, `ig.remove`, `fb.notice`, `ig.notice`, `fb.comments.list`, `fb.comments.one`, `fb.comments.answer`, `fb.comments.hide`, `fb.fields.read`, `fb.fields.write`, `ig.comments.list`, `ig.comments.replies`, `ig.comments.one`, `ig.comments.answer`, `ig.comments.hide`, `fb.figures.post`, `fb.figures.reel`, `ig.figures`.

Each with the lines `- Method and path:`, `- Fields:` (each with the page's own words on limits and on when it is missing), `- Answer:` (the page's example, ids and texts invented), `- Must be there:` (members without which the answer proves nothing), `- Page: https://…`, `- Read: YYYY-MM-DD`, `- Confirmed: yes|no`, and, with `no`, `- Not confirmed: <what>`. `yes` only when the page shows path and fields; a shape you put together is `no`.

## Look for these by name

Seen by the planning agent on 24 December 2026; quote what the page says, also when it says something else.

- F4: the phases; `video_state`; every value of the parts of `status` (`complete` and `completed`); the return type of `page/video_reels`, which also names `post_id`; the condition that a host with a `robots.txt` must let `facebookexternalhit/1.1` fetch the file, and that addresses behind a sign-in are not taken; how long an upload is kept (perhaps nowhere).
- F2: unpublished posts in `/feed`, `is_published`, the largest `limit`. F3: `alt_text_custom`, how long an unpublished picture is kept.
- I1, I2: `children` with commas or as an array; `is_ai_generated` never on a child; `alt_text` and its 1,000 characters; `status_code` and how often to ask. I3: when a caption comes without `@`. I6: `config_issue`.
- F5: the verbs of `feed`, `item`, `parent_id`, `created_time`. `P/webhooks/examples`: both forms of `comments`; no time, no word on who the account is.
- `Q/ig-comment`: when `user` is there. `object/comments`: `filter`, `order`. `comment`: which fields the page lists, and that none names the post.
- F7: which of `fb_reels_total_plays`, `blue_reels_play_count`, `post_impressions_unique` are still served, and whether `/<post>/insights` is said to work for a Reel.

## Done when

- The gate's commands exit 0.
- Every page above was opened on the day written, or is named with what happened.
- The report lists what differs from "Look for these by name".

## Out of scope

Error codes, contradictions, the live list (TPO10S01b); any judgment on what to build.

## Review

`TPO10-COMMON.md` section 5 is for code; here: fetch the pages behind `fb.reel.*`, `ig.publish`, `ig.status`, `fb.look.feed`, `fb.notice` and ten more keys of your choice yourself, compare line by line, and look for a `yes` the page does not carry. The report lists pages read and keys compared.
