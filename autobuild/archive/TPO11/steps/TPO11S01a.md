# TPO11S01a: Facts: the pages and the requests

## Gate

`node autobuild/steps/tpo11-checks.mjs facts`, then `node tools/verify.mjs --only check`. No code, so no full verify.

## Outcome

`docs/research/posting-linkedin.md` holds, for each request the wire will write, what LinkedIn's page says: path, fields, answer, page, version, day; and the terms that limit what is built, word for word (Q58.1101). You collect and quote; you do not judge. TPO11S01b gives the errors their classes, and adds the contradictions and the list for the live check.

## Read

- `autobuild/steps/TPO11-COMMON.md` (how a page is fetched; `M` and `S`)
- `docs/research/advertising-wire-linkedin.md` lines 1 to 100 (form; do not take facts over, read them again); `docs/design/part-58.md` lines 83 to 135 (3.1 to 3.5)
- LinkedIn's pages, one after the other: fetch, `grep -n` the parts, write the sections, next page. `C` is `M/community-management`:
  - Posts: `C/shares/{posts-api,post-api-schema,little-text-format,multiimage-post-api,ugc-post-api}`, `M/integrations/ads/advertising-targeting/version/article-ads-integrations` (what an article holds; `C/shares/article-ads-api` is gone)
  - Files: `C/shares/{images-api,videos-api,vector-asset-api}`
  - Comments: `C/shares/{comments-api,network-update-social-actions}`, `C/organizations/organization-social-action-notifications`, `S/api-guide/webhook-validation`, `S/integrations/people/profile-api`
  - Pages and figures: `C/organizations/{organization-access-control-by-role,organization-lookup-api,share-statistics}`
  - Every request: `S/api-guide/concepts/{error-handling,rate-limits,pagination,protocol-version}`, `M/error-responses`, `M/versioning`, `C/community-management-overview`
  - Terms: L8 `https://www.linkedin.com/help/linkedin/answer/a528176`; L9 `https://www.linkedin.com/legal/l/api-terms-of-use`; L10 `M/developer-ai-policy`; L11 `M/data-storage-requirements`; L12 `M/restricted-use-cases`; `M/community-management-app-review`, `C/integration-requirements-community-management`

## Owns

`docs/research/posting-linkedin.md`; `docs/DECISIONS.md` (lines at its end).

## Do not change

Every other file. `packages/posts` belongs to track TPO9.

## Form

- `## Pages read`: a table with short name, address (without `https://` too), version of the page, day, and what could not be read.
- `## Terms`: `### L8` to `### L12`, each with the page, the day and the sentences that limit us as quotations (`> `), whole and unchanged: from L9 at least "Use the Content or the APIs to automate posting on the LinkedIn Services."; from L10 the sentence that begins "Restrict automated posting of AI-generated content" and the one about the person who must be able to edit first; from L11 the rows about members' social activity, other members' profile data, organisations' activity and profile, ids, and reporting data; from L12 what is forbidden with comments and names. Then `### Profile API` (`S/integrations/people/profile-api`): "You may never store data returned from the Profile API for members other than the authenticated member."
- `## Common to every request`: host, version header and how long the version is served, protocol header, encoding of URNs and keys, paging, headers of the answer.
- `## Error texts`: every status, code and sentence about an error that a page above names, quoted, with page and day, **without a class or a judgment**; and each form of an error's body the pages show. One table for each page.
- `## Subscription to notices`: how an app makes LinkedIn send notices (`organization-social-action-notifications`: `PUT`, `GET`, `DELETE /rest/eventSubscriptions/(…)`): the four members of the key, whose sign-in, for each administrator and organisation, the webhook address, `expiresAt`, what ends it. The wire of `@erp/posts` has no member for it; TPO1, TPO6 and TPO9 build from this section.
- `## Requests`: one `### <key>` for each of: `accounts.list`, `accounts.names`, `image.start`, `image.upload`, `image.status`, `post.text`, `post.article`, `post.picture`, `post.pictures`, `video.start`, `video.part`, `video.finish`, `video.status`, `post.video`, `look.one`, `look.list`, `edit`, `remove`, `comments.notice`, `notices.list`, `figures.shares`, `figures.ugc`, `figures.both` (both kinds of id in one request), `comments.list`, `comments.under`, `comments.one`, `comments.answer`, `names.people`, `names.organizations`.

Each request with the lines `- Method and path:`, `- Fields:` (each with the page's own words on limits and on when it is missing), `- Answer:` (the page's example, ids, names and texts invented), `- Must be there:` (members without which the answer proves nothing), `- Page: https://…`, `- Read: YYYY-MM-DD`, `- Confirmed: yes|no`, and, with `no`, `- Not confirmed: <what>` and `- Careful behaviour: <what the code does so that no post is doubled and nothing is made up>`. `yes` only when the page itself shows path and fields; a shape you put together is `no`.

## Look for these by name

Seen by the planning agent on 24 December 2026; quote what the page says, also when it says something else.

- `posts-api`: 201 with the id in the header `x-restli-id`, `urn:li:share:` or `urn:li:ugcPost:`; the finder with `sortBy`, `viewContext=AUTHOR`, header `X-RestLi-Method: FINDER`, at most 100; that it also returns sponsored posts; `lifecycleState` in the schema (`PUBLISH_REQUESTED`, `PUBLISH_FAILED`) against `PROCESSING` in the note at "Get Posts"; the address `https://www.linkedin.com/feed/update/<urn>/`; delete is "idempotent".
- Articles: "The length must be less than": title 400, description and `thumbnailAltText` 4,086. `multiImage`: 2 to 20, `altText`. `content.media`: `altText` and `title`, also for a video.
- `little-text-format`: the reserved signs; "All reserved characters need to be escaped … even if"; the template of a hashtag as the example writes it (`{hashtag|\#|MyTestTag}`) and as the grammar writes it. `post-api-schema`: `lifecycleStateInfo` with `contentStatus` and `reviewStatus`. `ugc-post-api`: the states `PROCESSING_FAILED`, `PUBLISHED_EDITED`, `ARCHIVED`, and the 401 "Member is unauthorized to create UserGeneratedContent".
- `images-api`: PUT with or without the token (`vector-asset-api`: "The upload call requires a valid OAuth token … different than the upload video call"), 201; the answer of a batch, and under which form of the URN `results` keeps an image; `status`. `videos-api`: first and last byte of each part (inclusive), the last byte of the last part, `uploadToken` that may be empty, `etag` (with quotation marks or not), upload **without** a token, expired addresses (401 in one place, 400 `EXPIRED_UPLOAD_URL` in another).
- `comments-api`: that no order, `start` or `count` is named; the 404 when a post has no comment (`network-update-social-actions`); which `object` a comment on a comment names (the sample has a `share` beside a parent under an `activity`), which addresses the page lists for one comment, and "Try again with a share or ugcPost URN"; the id in the header of a new comment. `profile-api`: whose names may be asked for, that the batch's answer is not shown.
- `organization-social-action-notifications`: how the URN of a comment is written there (`activity:…` without `urn:li:`, with a blank); `decoratedSourcePost`; `timeRange.start`; 60 days; who may read. The signature stands in `webhook-validation`: `hmacsha256=` before the body in what is signed, only the hex in `X-LI-Signature`.
- `share-statistics`: `shares=List(…)`, `ugcPosts[0]=…` (an older form of writing); "Shares with no actions or impressions"; "doesn't support pagination" beside `paging.count` 10 in the samples; the rolling 12 months; negative likes; which figures the sample per post leaves out.
- Access control: `ADMINISTRATOR`, `CONTENT_ADMINISTRATOR`, `DIRECT_SPONSORED_CONTENT_POSTER`, and `CONTENT_ADMIN` on the page of posts; `organization` or `organizationTarget`. `organization-lookup-api`: "Organization xxxx is inactive", and what a batch answers for one that cannot be read.

## Done when

- The gate's commands exit 0.
- Every page above was opened on the day written, or is named with what happened.
- The report lists what differs from "Look for these by name".

## Out of scope

Classes of errors, contradictions, the live list (TPO11S01b); any judgment on what to build. Personal profiles, advertising, polls, documents, mentions.

## Review

`TPO11-COMMON.md` section 5 is for code; here: fetch the pages behind `video.*`, `image.upload`, `post.*`, `look.list`, `comments.notice`, `figures.ugc`, the terms L9 to L12, and eight more keys of your choice yourself, compare line by line, and look for a `yes` the page does not carry. The report lists pages read and keys compared.
