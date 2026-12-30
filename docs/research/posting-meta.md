# What posting on Facebook and Instagram sends to Meta and what comes back

Track TPO10, steps TPO10S01a (pages, requests) and TPO10S01b (error codes, pages that differ, the live check); corrected in a second reading on 2026-12-24. What
Meta's pages say, for version v27.0.

How to read it:

- **Confirmed: yes** means the pages named show the path, the fields and the shape of the answer. A request or an
  answer put together from several pieces, or not shown, is **no**, and `Not confirmed` says what.
- Text in quotes is the page's own words. Where two pages disagree, both are quoted; what is built stands under "Pages that differ".
- All ids, names and texts in the examples are invented.
- Each fetched page is in `.tmp/meta-posting/` (git-ignored, gone with the container).
- `D` is `https://developers.facebook.com`, `P` is `D/documentation/instagram-platform`, `Q` is
  `P/instagram-graph-api/reference`.
- `access_token` stands in many of Meta's examples; the package never writes it.
- No request was sent to Meta. What only Meta's own SDK shows (`facebook-python-business-sdk`, read on 2026-12-24) is marked **SDK only**: a hint, never a confirmation. It stays a question for the live check.

## Pages read

All read on 2026-12-24. Link targets are stripped from the fetched text.

| Name | Address | Day | Could not be read |
| --- | --- | --- | --- |
| F1 posts | https://developers.facebook.com/documentation/pages-api/posts.md | 2026-12-24 | - |
| F2 page feed | https://developers.facebook.com/docs/graph-api/reference/page/feed | 2026-12-24 | - (no `attached_media` in its parameter table) |
| F3 page photos | https://developers.facebook.com/docs/graph-api/reference/page/photos | 2026-12-24 | - |
| F4 reels guide | https://developers.facebook.com/documentation/video-api/guides/reels-publishing.md | 2026-12-24 | - |
| F4 video_reels | https://developers.facebook.com/docs/graph-api/reference/page/video_reels | 2026-12-24 | - |
| F5 webhooks page | https://developers.facebook.com/docs/graph-api/webhooks/reference/page | 2026-12-24 | - (no sample notification) |
| F5 webhooks guide | https://developers.facebook.com/documentation/pages-api/webhooks-for-pages.md | 2026-12-24 | - (sample is a post, not a comment) |
| F6 page post | https://developers.facebook.com/docs/graph-api/reference/page-post | 2026-12-24 | - |
| F7 insights | https://developers.facebook.com/docs/graph-api/reference/insights | 2026-12-24 | - (no sample answer) |
| F7 post insights | https://developers.facebook.com/docs/graph-api/reference/page-post/insights | 2026-12-24 | - (no sample answer) |
| F7 video insights | https://developers.facebook.com/docs/graph-api/reference/video/video_insights | 2026-12-24 | - (no sample answer) |
| I1 publishing | https://developers.facebook.com/documentation/instagram-platform/content-publishing.md | 2026-12-24 | - |
| IU resumable uploads | https://developers.facebook.com/documentation/instagram-platform/content-publishing/resumable-uploads.md | 2026-12-25 | - (a sample answer of a container with `status`) |
| I2 ig-user/media | https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media.md | 2026-12-24 | - |
| I3 ig media | https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media.md | 2026-12-24 | - |
| I4 moderation | https://developers.facebook.com/documentation/instagram-platform/comment-moderation.md | 2026-12-24 | - |
| I5 insights guide | https://developers.facebook.com/documentation/instagram-platform/insights.md | 2026-12-24 | - |
| I5 media insights | https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/insights.md | 2026-12-24 | - |
| I6 media_publish | https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media_publish.md | 2026-12-24 | - |
| publishing limit | https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/content_publishing_limit.md | 2026-12-24 | - |
| ig container | https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-container.md | 2026-12-24 | - |
| ig comment | https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-comment.md | 2026-12-24 | - |
| ig replies | https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-comment/replies.md | 2026-12-24 | - |
| ig media comments | https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-media/comments.md | 2026-12-24 | - |
| webhooks setup | https://developers.facebook.com/documentation/instagram-platform/webhooks/setup.md | 2026-12-24 | - |
| webhooks examples | https://developers.facebook.com/documentation/instagram-platform/webhooks/examples.md | 2026-12-24 | - |
| user accounts | https://developers.facebook.com/docs/graph-api/reference/user/accounts | 2026-12-24 | - (path is `/{user-id}/accounts`; no sample answer) |
| user permissions | https://developers.facebook.com/docs/graph-api/reference/user/permissions | 2026-12-24 | - (no sample answer) |
| page | https://developers.facebook.com/docs/graph-api/reference/page | 2026-12-24 | - |
| subscribed_apps | https://developers.facebook.com/docs/graph-api/reference/page/subscribed_apps | 2026-12-24 | - |
| object comments | https://developers.facebook.com/docs/graph-api/reference/object/comments | 2026-12-24 | - |
| comment | https://developers.facebook.com/docs/graph-api/reference/comment | 2026-12-24 | - |
| story attachment | https://developers.facebook.com/docs/graph-api/reference/story-attachment | 2026-12-24 | - |
| paging | https://developers.facebook.com/docs/graph-api/results | 2026-12-24 | - |
| comments and mentions | https://developers.facebook.com/documentation/pages-api/comments-mentions.md | 2026-12-24 | - |
| ig user (added) | https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user.md | 2026-12-24 | - |
| insights result (added) | https://developers.facebook.com/docs/graph-api/reference/insights-result | 2026-12-24 | - |
| permission node (added) | https://developers.facebook.com/docs/graph-api/reference/permission | 2026-12-24 | - |
| pages overview (added) | https://developers.facebook.com/documentation/pages-api/overview.md | 2026-12-24 | - |
| v25 announcement (added) | https://developers.facebook.com/blog/post/2026/02/18/introducing-graph-api-v25-and-marketing-api-v25/ | 2026-12-24 | - |
| v26 changelog (added) | https://developers.facebook.com/docs/graph-api/changelog/version26.0 | 2026-12-24 | - (names none of the metrics looked for) |
| video (added in review) | https://developers.facebook.com/docs/graph-api/reference/video | 2026-12-24 | - (no field `status`) |
| video status (added in review) | https://developers.facebook.com/docs/graph-api/reference/video-status/ | 2026-12-24 | - (no phases) |
| v27 changelog (added in review) | https://developers.facebook.com/documentation/development/graph-api/changelog/version27.0 | 2026-12-24 | - (the address `/docs/graph-api/changelog/version27.0` answers 404) |
| v27 announcement (added in review) | https://developers.facebook.com/blog/post/2026/11/04/introducing-graph-api-v27-and-marketing-api-v27/ | 2026-12-24 | - |
| deprecated metrics (added) | https://developers.facebook.com/docs/platforminsights/page/deprecated-metrics | 2026-12-24 | - (redirects to `/documentation/pages-api/platforminsights/page/deprecated-metrics`) |
| EH handle errors (S01b) | https://developers.facebook.com/docs/graph-api/guides/error-handling | 2026-12-24 | - (no word on what a failed request left behind) |
| RL rate limits (S01b) | https://developers.facebook.com/docs/graph-api/overview/rate-limiting | 2026-12-24 | - (names no HTTP status and no `retry-after`) |
| PE Pages error codes (S01b) | https://developers.facebook.com/documentation/pages-api/error-codes.md | 2026-12-24 | - |
| IE Instagram error codes (S01b) | https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/error-codes.md | 2026-12-24 | - |
| V page videos (S01b) | https://developers.facebook.com/docs/graph-api/reference/page/videos | 2026-12-24 | - (not our request; the only page of a Page's videos with 382, 389, 6001) |
| AV ad videos (S01b) | https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/advideos.md | 2026-12-24 | - (not our request; 352, 382, 389, 6000, 6001) |
| AE ads error reference (S01b) | https://developers.facebook.com/documentation/ads-commerce/marketing-api/error-reference | 2026-12-24 | - (not our requests; codes below 0, 100/33) |
| TR troubleshooting (S01b) | https://developers.facebook.com/documentation/ads-commerce/marketing-api/troubleshooting | 2026-12-24 | - (`is_transient`) |
| AC access verification (S01b) | https://developers.facebook.com/documentation/development/release/access-verification | 2026-12-24 | - (the full text of "Unsupported get request", as code 100 without a subcode) |
| OR orders (S01b) | https://developers.facebook.com/documentation/ads-commerce/commerce-platform/best-practices/orders | 2026-12-24 | - (the only page read with 803) |
| SR secure requests (S01b) | https://developers.facebook.com/docs/graph-api/guides/secure-requests | 2026-12-24 | - (`appsecret_proof`; no error code for a missing one) |
| comment comments | https://developers.facebook.com/docs/graph-api/reference/comment/comments | 2026-12-25 | - (no sample answer) |
| page post comments (S01b) | https://developers.facebook.com/docs/graph-api/reference/page-post/comments | 2026-12-24 | - (no sample answer) |
| video comments (S01b) | https://developers.facebook.com/docs/graph-api/reference/video/comments | 2026-12-24 | - (no sample answer) |
| webhooks start (second reading) | https://developers.facebook.com/docs/graph-api/webhooks/getting-started | 2026-12-24 | - (the signature of every notice) |
| messenger webhooks (second reading) | https://developers.facebook.com/documentation/business-messaging/messenger-platform/webhooks.md | 2026-12-24 | - (a sample answer of `subscribed_apps` with `subscribed_fields`) |
| pages start (second reading) | https://developers.facebook.com/documentation/pages-api/getting-started.md | 2026-12-24 | - (a sample answer of `/user_id/accounts` without `fields`) |
| manage pages (second reading) | https://developers.facebook.com/documentation/pages-api/manage-pages.md | 2026-12-24 | - (tasks) |
| page insights guide (second reading) | https://developers.facebook.com/documentation/pages-api/platforminsights/page.md | 2026-12-24 | - (a sample answer of `/{page-post-id}/insights`) |
| video insights guide (second reading) | https://developers.facebook.com/documentation/video-api/guides/insights.md | 2026-12-24 | - (a sample answer of `video_insights`) |
| check permissions (second reading) | https://developers.facebook.com/documentation/facebook-login/guides/permissions/request-revoke.md | 2026-12-24 | - (a sample answer of `/{user-id}/permissions`) |
| graph overview (second reading) | https://developers.facebook.com/docs/graph-api/overview | 2026-12-24 | - (`/me`) |
| page mentioning (second reading) | https://developers.facebook.com/documentation/development/features-reference/page-mentioning | 2026-12-24 | - (the feature behind `@[…]`) |
| F8 AI-generated media | https://transparency.meta.com/enforcement/taking-action/transparency-for-ai-generated-media | 2026-12-23 | the text: on 2026-12-24 only the title came, the rest is loaded by script. What the design took from it keeps the design's day |

**Paging** (holds for every list, page "paging"): `{ "data": [...], "paging": { "cursors": { "after", "before" }, "previous", "next" } }`.
"after : This is the cursor that points to the end of the page of data". "next : ... If not included, this is the
last page of data. Due to how pagination works with visibility and privacy, it is possible that a page may be
empty but contain a next paging link. Stop paging when the next link no longer appears." "Some edges may also have
a maximum on the limit value". "Don't store cursors." `paging.next` in Meta's examples can carry `access_token`
(F2's sample). "The API will return an error when your app has reached the cursor limit": code 100, "(#100) The
After Cursor specified exceeds the max limit supported by this endpoint".

**Whose token at Instagram** (column "Instagram API with Facebook Login"), the pages differ: I1 (publishing) and I4
(comments) name a "Facebook Page access token"; I3, I5, `content_publishing_limit`, `ig-container`, `ig-comment` and
`ig-media/comments` name a "Facebook User access token", I2 and I6 the app user's "User access token". For Instagram
API with Unified Login the pages that have a column for it name a "Business Integration System User access token".

## Requests

### accounts

- Method and path: `GET /me/accounts` (so in the pages overview: "Query the `/me/accounts` endpoint to get the ID and Page Access Token of the Page"; the edge's own page shows `GET /v27.0/{user-id}/accounts`)
- Fields:
  - `fields=id,name,username,tasks,instagram_business_account{id,username,name}`, `limit=100`, `after`. No page shows this field list, `limit` or `after` for this edge.
  - The edge: "Pages the User has a role on". Its own parameters are `ad_id`, `is_place`, `is_promotable`. Added to each Page node: `tasks` `list<enum>` "The User's tasks assigned to the Page." (default). `summary.total_count`.
  - Page `id` "numeric string", `name` "The name of the Page" (default), `username` "The alias of the Page".
  - `instagram_business_account` `IGUser` "Instagram account linked to page during Instagram business conversion flow". "The instagram_business_account field requires a User access token from a User who is able to perform appropriate tasks on the Page." (`connected_instagram_account`: "Instagram account connected to page via page settings".)
  - IG User: `id` "App-scoped User ID", `name` "Your app user's Instagram profile name.", `username` "Your app user's Instagram profile username."; permissions there `instagram_basic`, `pages_read_engagement`.
  - `tasks` values: the overview's table names `ADVERTISE`, `ANALYZE`, `CREATE_CONTENT` ("Publish content as the Page on the Page"), `MANAGE`, `MANAGE_LEADS`, `MESSAGING`, `MODERATE`, `VIEW_MONETIZATION_INSIGHTS`; the Page reference (at `/{page_id}/assigned_users`) also `PROFILE_PLUS_CREATE_CONTENT`, `PROFILE_PLUS_FULL_CONTROL`, `PROFILE_PLUS_MANAGE` and more.
  - Which task may post to Instagram, the pages differ: the overview gives it to `MODERATE` ("If an Instagram account is connected to the Page, publish content to Instagram from Facebook, respond to and delete comments"), I2 and I6 want `MANAGE` or `CREATE_CONTENT`.
  - The Page has a field `has_transitioned_to_new_page_experience`, bool, "indicates whether a page has transitioned to new page experience or not" (not asked for).
  - Never ask for `access_token`: a Page node can give the Page's token. **`fields` is always sent**: without it the answer holds `access_token` of every Page ("pages start": "Each object contains information about a specific Page including the name, ID, a short-lived Page access token, tasks you can perform on the Page, and more"; its sample has `access_token`, `category`, `category_list`, `name`, `id`, `tasks`).
- Answer: put together from the edge's and the nodes' fields: `{"data":[{"id":"3001","name":"Example Plumbing","username":"exampleplumbing","tasks":["CREATE_CONTENT","MODERATE"],"instagram_business_account":{"id":"17841400000000001","username":"example.plumbing","name":"Example Plumbing"}}],"paging":{"cursors":{"before":"QQ","after":"Qg"}}}`
- Must be there: `data`, `data[].id`, `data[].name`
- Page: https://developers.facebook.com/docs/graph-api/reference/user/accounts , https://developers.facebook.com/docs/graph-api/reference/page , https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user.md , https://developers.facebook.com/documentation/pages-api/overview.md , https://developers.facebook.com/documentation/pages-api/getting-started.md
- Read: 2026-12-24
- Confirmed: no
- Not confirmed: the field list with the expansion; `limit` and its maximum; the answer with `username` and the joined Instagram account (`data[]` with `name`, `id` and `tasks` is shown); which tasks a Page of the new kind answers.

### granted

- Method and path: `GET /me/permissions` (the page shows `GET /v27.0/{user-id}/permissions`)
- Fields:
  - no fields asked. Parameters of the edge: `permission` "Permission name", `status` `enum{granted, declined, expired}` "Permission status".
  - Permission node: `permission` string "Name of the permission" (default), `status` enum "Permission status" (default).
- Answer: put together: `{"data":[{"permission":"pages_show_list","status":"granted"},{"permission":"pages_manage_posts","status":"declined"}],"paging":{}}`. The page's own words: `data` "A list of Permission nodes.", `paging`. "check permissions" shows it for `GET /{user-id}/permissions`: `{"data":[{"permission":"public_profile","status":"granted"},{"permission":"user_friends","status":"declined"}]}`. "graph overview": "The /me node is a special endpoint that translates to the object ID of the person or Page whose access token is currently being used".
- Must be there: `data`, `data[].permission`, `data[].status`
- Page: https://developers.facebook.com/docs/graph-api/reference/user/permissions , https://developers.facebook.com/docs/graph-api/reference/permission , https://developers.facebook.com/documentation/facebook-login/guides/permissions/request-revoke.md , https://developers.facebook.com/docs/graph-api/overview
- Read: 2026-12-24
- Confirmed: no
- Not confirmed: the whole path `/me/permissions` on one page (its two halves and the answer are shown).

### facts

The read of the day's limit at Instagram; `ig.limit` is the same request. Page, day and `Confirmed` below are of this form, the only one with recorded files. The Facebook form stands under "Fields".

- Method and path: `GET /<IG_USER_ID>/content_publishing_limit`
- Fields:
  - `fields=config,quota_usage`. "If omitted, the quota_usage field will be returned by default."
  - `since`: "A Unix timestamp no older than 24 hours." "If the since parameter is omitted, this value will be the number of times the app user has published a container within the last 24 hours."
  - `config.quota_total`: "The maximum number of IG Containers the app user can publish within the quota_duration time period (currently 50)." `config.quota_duration` "(currently 86400 seconds, or 24 hours)".
  - Other pages: "Instagram accounts are limited to 100 API-published posts within a 24-hour moving period. Carousels count as a single post." and, lower on the same page (I1), "Accounts are limited to 50 published posts within a 24-hour period." I6: "can only publish 50 posts within a 24 hour moving period".
  - The page's example request asks `fields=quota_usage,rate_limit_settings`, a name its table does not have; its answer shows `config`, as the table does.
  - Token on this page: Facebook User access token (Facebook Login).
  - **The Facebook form** (one Page asked for by its id; read on 2026-12-25, https://developers.facebook.com/docs/graph-api/reference/page , https://developers.facebook.com/documentation/pages-api/manage-pages.md ): `GET /<page-id>?fields=id`; `id` "numeric string", "The ID representing a Facebook Page." The guide asks `/page_id` with other `fields`; an answer with `id` alone is not shown (on the live list, `fb_page_one`): `{"id":"3001"}`. Must be there: `id`. Needs `pages_read_engagement`, `pages_read_user_content`, `pages_show_list`, and "All users requesting access to a Page using permissions must be able to perform the MODERATE task on the Page being queried." So an answer proves that the Page is there, and an error does not prove that it is gone. Without `fields` or with `access_token` in it a token could come back.
- Answer: `{"data":[{"quota_usage":2,"config":{"quota_total":50,"quota_duration":86400}}]}`
- Must be there: `data.0.quota_usage`, `data.0.config.quota_total`
- Page: https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/content_publishing_limit.md
- Read: 2026-12-24
- Confirmed: yes

### fb.photo

- Method and path: `POST /<page-id>/photos`
- Fields:
  - `url`: "The URL of a photo that is already uploaded to the Internet. You must specify this or a file attachment"
  - `published`: boolean, default true; "Set to false if you don't want the photo to be published immediately"
  - `alt_text_custom`: string, "Accessible alternative description for an image" (no length on the page)
  - `temporary`: "This is a temporary photo. published must be false, and you can't set scheduled_publish_time"; "If the photo is used in a scheduled post, temporary=true must be used."
  - How long an unpublished picture is kept: "After you upload an unpublished photo, Facebook stores it in a temporary upload state, which means it will remain on Facebook servers for about 24 hours. If you do not publish these photos within 24 hours, we delete them."
  - Files: ".jpeg, .bmp, .png, .gif, .tiff"; "Files can not exceed 10MB. For .png files, we recommend not exceeding 1MB".
  - Needs: a Page token of a person with `CREATE_CONTENT`; `pages_read_engagement`, `pages_manage_posts`, `pages_show_list`.
- Answer: Return Type `{ id: numeric string, post_id: string }`; "On successful upload, the Graph API provides a response including the photo ID." F1's sample: `{"id":"7001","post_id":"3001_9001"}`
- Must be there: `id`
- Page: https://developers.facebook.com/docs/graph-api/reference/page/photos , https://developers.facebook.com/documentation/pages-api/posts.md
- Read: 2026-12-24
- Confirmed: yes

### fb.post

- Method and path: `POST /<page-id>/feed`
- Fields:
  - `message`: "The main body of the post. The message can contain mentions of Facebook Pages , @[page-id]". "page mentioning": "To use Page Mentioning, your app needs to have been granted the pages_read_engagement and pages_manage_posts permissions"; it is a feature with App Review. What Meta makes of these signs without it, no page says. F2: "Either link or message must be supplied." No length on the pages.
  - `link`: "The URL of a link to attach to the post." "If the viewer or app cannot see the url of link , the post will fail."
  - `published`: default true; "Set to true to publish the post immediately (default) or false to publish later". `scheduled_publish_time`: F1 "between 10 minutes and 30 days from the time of the API request"; F2 "between 10 minutes and 75 days".
  - `attached_media`: not on F1 and not among the fields of F2. F6 lists it for changing a post, `list<Object>` with `media_fbid` numeric string. For a new post it is shown on F3: `attached_media[0]={"media_fbid":"1002088839996"}`, `attached_media[1]=…`; "you can publish a multi-photo post using the returned ids by using the /page-id/feed endpoint" (its sample writes `/me/feed`). F3: "When publishing to a page using the Graph API Explorer the media_fbid s must appear as an array in one Value box, [{"media_fbid":"photo_id"},{"media_fbid":"photo_id"}]".
  - Needs (F2, under Publishing): a Page token of a person with `CREATE_CONTENT`; `pages_manage_posts`, `pages_read_engagement`, `pages_show_list`. F1 asks for more, see "Pages that differ".
- Answer: `{"id":"3001_9001"}` (F2 "Response {"id":"post-id"}", F1 "page_post_id"; F3 "A successful Graph API request returns the Page Post ID"). The post's address (F1): `https://www.facebook.com/<page_post_id>`.
- Must be there: `id`
- Page: https://developers.facebook.com/docs/graph-api/reference/page/feed , https://developers.facebook.com/documentation/pages-api/posts.md , https://developers.facebook.com/docs/graph-api/reference/page/photos
- Read: 2026-12-24
- Confirmed: yes

### fb.reel.start

- Method and path: `POST /<page-id>/video_reels` on `graph.facebook.com`
- Fields:
  - `upload_phase`: `enum {START, FINISH}`, required (the guide writes `start`).
  - Limits of the video (guide): ".mp4 (recommended)", "9 x 16", "1080 x 1920 pixels (recommended). Minimum is 540 x 960 pixels", "24 to 60 frames per second", "3 to 90 seconds"; "Chroma subsampling 4:2:0", "Closed GOP (2-5 seconds)", "H.264, H.265 (VP9, AV1 are also supported)", "Fixed frame rate", "Progressive scan"; sound "128kbs+", "Stereo", "AAC Low Complexity", "48kHz".
  - "Reels API is limited to 30 API-published posts within a 24-hour moving period. This limit is enforced on the POST /{page_id}/video_reels endpoint when attempting to publish a reel."
  - Needs: a Page token of a person with `CREATE_CONTENT`; `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`.
  - How long an upload session or an upload is kept: no page read names a time. The guide only has the status `expired` "The video is expired and must be uploaded again".
- Answer: `{"video_id":"8001","upload_url":"https://rupload.facebook.com/video-upload/8001"}`. The reference's Return Type: `{ video_id: numeric string, upload_url: uri, success: bool, message: string, post_id: numeric string }`.
- Must be there: `video_id`, `upload_url`
- Page: https://developers.facebook.com/documentation/video-api/guides/reels-publishing.md , https://developers.facebook.com/docs/graph-api/reference/page/video_reels
- Read: 2026-12-24
- Confirmed: yes

### fb.reel.upload

- Method and path: `POST` to `https://rupload.facebook.com/video-upload/v27.0/<video-id>`, hosted file
- Fields:
  - header `Authorization`: "Should contain "OAuth {access-token}"."
  - header `file_url`: "The url for the video file hosted on a server. Supported protocols are http and https. Other protocols, and urls requiring authentication are not currently supported."
  - "The API will now reject files hosted on sites that restrict access via robots.txt. Developers need to ensure that the hosting site allows the "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)" user agent to fetch the hosted file." "Files hosted on Meta CDN (e.g.. fbcdn URLs) will get rejected."
  - headers `offset`, `file_size` are in the table and used for a local file (body bytes); the hosted sample sends neither.
  - The `upload_url` shown by step 1 has no version (`/video-upload/video-id`); the samples of this step have `/video-upload/v27.0/video-id`.
- Answer: `{"success": true}`
- Must be there: `success`
- Page: https://developers.facebook.com/documentation/video-api/guides/reels-publishing.md
- Read: 2026-12-24
- Confirmed: yes

### fb.reel.status

- Method and path: `GET /<video-id>?fields=status` on `graph.facebook.com`
- Fields:
  - `status.video_status`: `error` "An error occurred during the processing or publishing phase"; `expired` "The video is expired and must be uploaded again"; `processing` "Meta is processing the video during or after upload"; `ready` "The video is ready to be published"; `uploading`; `upload_failed` "An error occured during upload phase, retry the upload"; `upload_complete` "The video has finished uploading. The uploaded bytes should equal the file size."
  - `status.uploading_phase`: `bytes_transfered` (spelled so; "can be used as the offset value to resume an interrupted upload"), `errors`, `status` (`completed`, `error`, `not_started`, `in_progress`), `source_file_size`.
  - `status.processing_phase`: `error` "This object will include a message about what went wrong during processing", `status` (`completed`, `error`, `not_started`, `in_progress`).
  - `status.publishing_phase`: `error`, `status` (`completed`, `error`, `not_started`, `in_progress`), `publish_status` (`draft`, `error`, `published`, `scheduled`), `publish_time` "A UNIX timestamp for the actual or scheduled published time".
  - The page's samples write `"status": "complete"` for `uploading_phase` where the table lists `completed`. A processing error sample has `video_status` `processing`, `processing_phase.status` `not_started` with `error.message`.
  - The reference of the Video does not list a field `status`. The one of VideoStatus knows only `processing_progress` (percent) and `video_status`: "ready", "processing", "error".
  - Both samples are of trouble (a processing error, an interrupted upload). No sample shows a video that is ready; its values are in the table only.
  - How often to ask: the page names no rhythm.
  - Before an upload is repeated (page read again on 2026-12-25): "Get the Upload Status" has `uploading_phase.status` `not_started`, `in_progress`, `completed`, `error`, so whether a lost upload arrived can be asked. After an error: "If re-uploading doesn't work, try again from Step 1." What a second upload of a whole file is answered with, no page says; the wire asks first (TPO10S07b).
- Answer: `{"status":{"video_status":"processing","uploading_phase":{"status":"complete"},"processing_phase":{"status":"not_started","error":{"message":"Resolution too low. Video must have a minimum resolution of 540p."}},"publishing_phase":{"status":"not_started"}}}` (the page's sample has stray and missing commas). Interrupted: `{"status":{"video_status":"processing","uploading_phase":{"status":"in_progress","bytes_transfered":50002},"processing_phase":{"status":"not_started"},"publishing_phase":{"status":"not_started"}}}`
- Must be there: `status`, `status.video_status`
- Page: https://developers.facebook.com/documentation/video-api/guides/reels-publishing.md
- Read: 2026-12-24
- Confirmed: yes

### fb.reel.finish

- Method and path: `POST /<page-id>/video_reels` on `graph.facebook.com`
- Fields:
  - `video_id` required; `upload_phase` required: the guide's table says "enum{start,finish} ... To publish this should be complete", its samples and the reference (`enum {START, FINISH}`) use `finish`.
  - `video_state` `enum{DRAFT, SCHEDULED, PUBLISHED}`: the guide says required.
  - `description` "Supports hashtags." and `title`; no length on the pages.
  - `scheduled_publish_time`: "greater than 10 minutes from the current time and within 29 days", only with `SCHEDULED`.
  - `is_ai_generated` boolean: "Set to true to disclose that the reel was created or edited using AI. Defaults to false."
  - The guide's samples put the fields in the query string.
  - No page read shows a `DRAFT` finished a second time.
  - Rate limit of 30 a day, see `fb.reel.start`.
- Answer: `{"success": true}`; the reference's Return Type also lists `video_id`, `upload_url`, `message`, `post_id` (numeric string).
- Must be there: `success`
- Page: https://developers.facebook.com/documentation/video-api/guides/reels-publishing.md , https://developers.facebook.com/docs/graph-api/reference/page/video_reels
- Read: 2026-12-24
- Confirmed: yes

### ig.child

- Method and path: `POST /<IG_USER_ID>/media`
- Fields:
  - `image_url`: "For images only and required for images. The path to the image. We will cURL the image using the URL that you specify so the image must be on a public server."
  - `is_carousel_item=true`: "Applies only to images and video. Set to true."
  - `alt_text`: "For image posts only. Alternative text, up to 1000 character, for an image. Only supported on a single image or image media in a carousel. Reels and stories are not supported."
  - Not on a child: `caption` ("Not supported on images or videos in carousels"), `is_ai_generated` ("Not available for carousel children"; I1: "Setting this parameter on carousel children will result in an error.").
  - Images: "JPEG", "8 MB maximum", aspect "4:5 to 1.91:1", width 320 to 1440. "Containers expire after 24 hours". "An Instagram account can only create 400 containers within a rolling 24 hour period".
  - The address: "We strongly recommended the HTTP IETF standard character set for URLs, URLs that contain only US ASCII characters, or the request will fail" (holds for `video_url` too).
- Answer: `{"id":"17889455560000001"}`
- Must be there: `id`
- Page: https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media.md , https://developers.facebook.com/documentation/instagram-platform/content-publishing.md
- Read: 2026-12-24
- Confirmed: yes

### ig.container

- Method and path: `POST /<IG_USER_ID>/media`
- Fields:
  - One picture: `image_url`, `caption`, `alt_text` (limits as in `ig.child`), `is_ai_generated`.
  - A row: `media_type=CAROUSEL`; `children`: I1 "A comma separated list of up to 20 container IDs of each image and video that should appear in the published carousel.", its sample `"children":"<IG_CONTAINER_ID_1>,<IG_CONTAINER_ID_2>,<IG_CONTAINER_ID_3>"`; I2 "An array of up to 20 container IDs". "Carousel images are all cropped based on the first image". "Reels cannot appear in carousels". `caption`, `is_ai_generated`: "For carousels, only the carousel container needs to have the is_ai_generated parameter set to true."
  - `caption`: "Maximum 2200 characters, 30 hashtags, and 20 @ tags."
  - `is_ai_generated`: "An optional parameter to provide a self-disclosure of AI usage in the post."
- Answer: `{"id":"17889455560000002"}`
- Must be there: `id`
- Page: https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media.md , https://developers.facebook.com/documentation/instagram-platform/content-publishing.md
- Read: 2026-12-24
- Confirmed: yes

### ig.reel

- Method and path: `POST /<IG_USER_ID>/media`
- Fields:
  - `media_type=REELS`; `video_url` "Required for videos and reels. ... We cURL the video using the passed-in URL, so it must be on a public server."; `caption` (as above); `is_ai_generated`.
  - `alt_text`: "Reels and stories are not supported."
  - "MOV or MP4 (MPEG-4 Part 14), no edit lists, moov atom at the front of the file"; "HEVC or H264"; "23-60 FPS"; "Duration: 15 mins maximum, 3 seconds minimum"; "File size: 300MB maximum"; aspect "between 0.01:1 and 10:1"; "Maximum columns (horizontal pixels): 1920"; "progressive scan, closed GOP, 4:2:0 chroma subsampling"; "VBR, 25Mbps maximum"; sound "AAC, 48khz sample rate maximum, 1 or 2 channels (mono or stereo)", "128kbps".
  - `share_to_feed`, `cover_url`, `thumb_offset` are optional and not used.
- Answer: `{"id":"17889455560000003"}`; "Video uploads are asynchronous, so receiving a container ID does not guarantee that the upload was successful."
- Must be there: `id`
- Page: https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media.md , https://developers.facebook.com/documentation/instagram-platform/content-publishing.md
- Read: 2026-12-24
- Confirmed: yes

### ig.status

- Method and path: `GET /<IG_CONTAINER_ID>?fields=status_code,status`
- Fields:
  - `status_code`: `EXPIRED` "The container was not published within 24 hours and has expired."; `ERROR` "The container failed to complete the publishing process."; `FINISHED` "The container and its media object are ready to be published."; `IN_PROGRESS` "The container is still in the publishing process."; `PUBLISHED` "The container's media object has been published."
  - `status`: "If status_code is ERROR, this value will be an error subcode." IU asks `fields=id,status,status_code,video_status` and shows a sentence for another state (`"status": "Published: Media has been successfully published."`); no page shows an answer with `ERROR` (on the live list, `ig_status_error`). Only a value of digits is read, and only beside `ERROR`.
  - How often: "We recommend querying a container's status once per minute, for no more than 5 minutes."
- Answer: `{"status_code":"FINISHED","id":"17889455560000002"}`
- Must be there: `status_code`
- Page: https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-container.md , https://developers.facebook.com/documentation/instagram-platform/content-publishing.md , https://developers.facebook.com/documentation/instagram-platform/content-publishing/resumable-uploads.md
- Read: 2026-12-25
- Confirmed: yes

### ig.limit

The request and answer of `facts`; asked before each publishing.

- Method and path: `GET /<IG_USER_ID>/content_publishing_limit`
- Fields:
  - `fields=config,quota_usage`; limits and the 50 / 100 wording as under `facts`.
- Answer: `{"data":[{"quota_usage":49,"config":{"quota_total":50,"quota_duration":86400}}]}`
- Must be there: `data.0.quota_usage`, `data.0.config.quota_total`
- Page: https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/content_publishing_limit.md
- Read: 2026-12-24
- Confirmed: yes

### ig.publish

- Method and path: `POST /<IG_USER_ID>/media_publish`
- Fields:
  - `creation_id` required: "The ID of the IG Container to be published."
  - "An Instagram professional account can only publish 50 posts within a 24 hour moving period" (I1 says 100, see `facts`). A Page that requires Page Publishing Authorization or two-factor authentication: the request fails without them.
  - Needs: a token of a person with `MANAGE` or `CREATE_CONTENT` on the joined Page; `instagram_basic`, `instagram_content_publish`.
- Answer: `{"id":"17920238422000001"}`; partial success `{"id":"17920238422000001","config_issue":"CAPTION_NOT_ATTACHED"}`. `id`: "Always returned." `config_issue`: "A part of the request that was dropped even though the media published. Omitted when there is nothing to report." Values `CAPTION_NOT_ATTACHED`, `USER_TAGGING_FAILURE`. `caption_add_on_attachment_status`: `POLL_CREATION_FAILURE`, `PROMPT_CREATION_FAILURE`. "Both fields report a partial success. The publish itself succeeded and the media ID is valid".
- Must be there: `id`
- Page: https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media_publish.md
- Read: 2026-12-24
- Confirmed: yes

### fb.look.feed

- Method and path: `GET /<page-id>/feed`
- Fields:
  - `fields=id,message,created_time,is_published,from{id},application{id},attachments{unshimmed_url,url}`, `limit=50`, `after`. The page's sample asks `?fields=is_published` only.
  - `message` "The status message in the post."; `created_time` "The time the post was initially published." (the table's type is `float`, both samples show a text such as `2019-05-17T16:24:04+0000`); `application` "Information about the app that published this post."; `attachments` "Any attachments that are associated with the story."; attachment `url` "URL of the attachment" (default), `unshimmed_url` "Unshimmed URL of the attachment".
  - `from`: "The name and id of the Page, group, or event that created the post. If you read this field with a User access token, it returns only the current User." No name is asked for. "User information will not be in included in responses unless you make the request with a Page access token.", so the look goes out with the Page's token.
  - Whose posts stand there: "The Page Feed encompasses any interactions with a Facebook Page including: posts and links published by this Page, visitors to this Page, and public posts in which the Page has been tagged."
  - `is_published`: "Indicates whether a scheduled post was published (applies to scheduled Page Post only, for users post and instantly published posts this value is always true ). Note that this value is always false for page posts created as part of the Ad Creation process."
  - Unpublished posts, the page says both: "Published and unpublished posts will be returned when querying the `/{page-id}/feed` endpoint. Use the 'is_published` field to return only published posts." and "Unpublished Page posts are treated the same as published Page posts except that they do not appear in /feed ." Also: "All posts (published and unpublished) will be pulled in the feed endpoint. The only difference is unpublished posts will not be listed in the physical feed."
  - Largest `limit`: "You can only read a maximum of 100 feed posts with the limit field. If you try to read more than that you will get an error message to not exceed 100." "The API will return approximately 600 ranked, published posts per year." "If a Post has expired, you will no longer be able to view the content". Reels: "To get a list of Reels published to your Page, use the Page VideoReels edge".
  - Needs (F2): a person with `CREATE_CONTENT`, `MANAGE` or `MODERATE`; `pages_read_engagement`, `pages_read_user_content`.
- Answer: F1's sample with the other fields put in: `{"data":[{"id":"3001_9001","message":"Open on Saturday.","created_time":"2026-12-24T09:00:00+0000","is_published":true,"from":{"id":"3001"},"application":{"id":"5001"},"attachments":{"data":[{"url":"https://example.com/l/abc","unshimmed_url":"https://example.com/l/abc"}]}}],"paging":{"cursors":{"before":"QQ","after":"Qg"}}}`
- Must be there: `data`, `data.0.id`
- Page: https://developers.facebook.com/docs/graph-api/reference/page/feed , https://developers.facebook.com/documentation/pages-api/posts.md , https://developers.facebook.com/docs/graph-api/reference/story-attachment
- Read: 2026-12-25
- Confirmed: no
- Not confirmed: the field list with its expansions; the shape of `from`, `application` and `attachments` in the answer; what `from` says for a post of a visitor, and for our own post on a Page of the new kind; whether the list is newest first.

### fb.look.reel

The request of `fb.reel.status`.

- Method and path: `GET /<video-id>?fields=status`
- Fields:
  - as under `fb.reel.status`; `publish_status` `published` says it is public.
  - The guide has another read, "Get a List of Reels": `GET /<page-id>/video_reels` with `since` and `until`, answer `{"data":[{"description":"Open on Saturday.","updated_time":"<unix timestamp>","id":"8001"}]}` (`description` stands in one of its two entries).
- Answer: put together from the table of values: `{"status":{"video_status":"ready","uploading_phase":{"status":"completed"},"processing_phase":{"status":"completed"},"publishing_phase":{"status":"completed","publish_status":"published","publish_time":1798102800}}}`
- Must be there: `status`
- Page: https://developers.facebook.com/documentation/video-api/guides/reels-publishing.md
- Read: 2026-12-24
- Confirmed: no
- Not confirmed: a sample of a published Reel's status (the path and the values are shown, this combination is not).

### ig.look.container

The request of `ig.status`.

- Method and path: `GET /<IG_CONTAINER_ID>?fields=status_code,status`
- Fields:
  - as under `ig.status`.
- Answer: `{"status_code":"PUBLISHED","id":"17889455560000002"}` (the page's sample shape with another listed value; IU shows `status` beside it)
- Must be there: `status_code`
- Page: https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-container.md , https://developers.facebook.com/documentation/instagram-platform/content-publishing/resumable-uploads.md
- Read: 2026-12-25
- Confirmed: yes

### ig.look.media

- Method and path: `GET /<IG_USER_ID>/media`
- Fields:
  - `fields=id,caption,permalink,timestamp`, `limit=50`, `after`. The edge's page shows neither `fields` nor `limit`; it says "This endpoint supports time-based pagination. Include since and until".
  - "Returns a maximum of 10K of the most recently created media." "Story IG Media not supported".
  - `caption`: "Caption. Excludes album children. The @ symbol is excluded, unless the app user can perform admin-equivalent tasks on the Facebook Page connected to the Instagram account used to create the caption. Available for Instagram API with Facebook Login only." Under Limitations: "Captions don't include the @ symbol unless the app user is also able to perform admin-equivalent tasks on the app."
  - `permalink` "Permanent URL to the media." (not on album children); `timestamp` "ISO 8601-formatted creation date in UTC".
  - Needs `instagram_basic`, and `pages_read_engagement` or `pages_show_list`.
- Answer: the page's sample has ids only; with the node's fields put in: `{"data":[{"id":"17920238422000001","caption":"Open on Saturday. https://example.com/l/abc","permalink":"https://www.instagram.com/p/Abc123/","timestamp":"2026-12-24T09:00:00+0000"}],"paging":{"cursors":{"before":"QQ","after":"Qg"}}}`
- Must be there: `data`, `data.0.id`
- Page: https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media.md , https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media.md
- Read: 2026-12-24
- Confirmed: no
- Not confirmed: `fields`, `limit` and `after` on this edge; the order of the list; the shape with fields; whether `timestamp` ("creation date") is the moment of publishing or the one its container was made.

### fb.edit

- Method and path: `POST /<page_post_id>`
- Fields:
  - `message` "Supports Emoji".
  - `is_ai_generated` boolean, optional, since v27.0: "Set is_ai_generated to true to add the disclosure or false to clear it. If the parameter is omitted, the post's existing disclosure value is preserved." (v27 changelog). F6 also lists `is_published` boolean and `attached_media`, without a word on what they do.
  - "An app can only update a Page post if the post was made using that app."
  - "This endpoint does not return Reels." (F6). No page read shows changing a Reel's text by `description`. SDK only: `POST /<video-id>` takes `description`, `DELETE /<video-id>` exists, and `permalink_url` is a field of the video; nothing there speaks of Reels.
- Answer: `{"success": true}` (F6 Return Type `{ success: bool }`)
- Must be there: `success`
- Page: https://developers.facebook.com/docs/graph-api/reference/page-post , https://developers.facebook.com/documentation/pages-api/posts.md , https://developers.facebook.com/documentation/development/graph-api/changelog/version27.0
- Read: 2026-12-24
- Confirmed: yes

### fb.remove

- Method and path: `DELETE /<page_post_id>`
- Fields:
  - none ("This endpoint doesn't have any parameters.").
  - F6, under Deleting: "Only select developers can perform this operation using the API. You can use the Business Manager to delete posts." F1 describes the same delete without that sentence.
- Answer: `{"success": true}`
- Must be there: `success`
- Page: https://developers.facebook.com/docs/graph-api/reference/page-post , https://developers.facebook.com/documentation/pages-api/posts.md
- Read: 2026-12-24
- Confirmed: yes

### ig.remove

- Method and path: `DELETE /<IG_MEDIA_ID>`
- Fields:
  - none. The page's "Request Syntax" writes `POST https://graph.facebook.com/<API_VERSION>/<IG_MEDIA_ID>`, its heading and cURL example `DELETE` (the example also carries `?comment_enabled=true`).
  - "This api only supports Instagram API with Facebook login only. Non-ad posts, Stories, Reels and entire carousel albums are supported." A single child of a carousel cannot be deleted.
  - Needs a Facebook User token; `instagram_basic`, `instagram_manage_contents`; access to the joined Page.
- Answer: `{"success": true,"deleted_id":"17920238422000001"}`
- Must be there: `success`
- Page: https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media.md
- Read: 2026-12-24
- Confirmed: yes

### fb.notice

- Method and path: Meta `POST`s to our address; object `page`, field `feed`
- Fields:
  - `value.item`: `enum {album, address, comment, connection, coupon, event, experience, group, group_message, interest, link, mention, milestone, note, page, picture, platform-story, photo, photo-album, post, profile, question, rating, reaction, relationship-status, share, status, story, timeline cover, tag, video}` "The type of item".
  - `value.verb`: `enum {add, block, edit, edited, delete, follow, hide, mute, remove, unblock, unhide, update}` "The type of action taken".
  - `comment_id` "The comment ID"; `post_id` "The post ID"; `parent_id` (token with structure: Post ID) "The parent ID"; `created_time` datetime "The timestamp of when the object was created" (the guide's sample: a UNIX number); `from` `{ id, name }` "The sender information"; `message` "The message that is part of the content"; `post` object ('type', 'status_type', 'is_published', 'updated_time', 'permalink_url', 'promotion_status'); `is_hidden` bool "Whether the post is hidden or not" (in the guide's sample too); `edited_time` datetime.
  - "only fields with subscriptions at both the page and app levels will get Webhooks" (page `subscribed_apps`).
  - "Webhooks are not sent for Ad Posts, but are sent for Comments on Ad Posts."
  - The page: "a page admin with MODERATE privileges must grant the app the pages_manage_metadata permission"; the guide: `pages_manage_metadata` and `pages_show_list` "are required for the feed webhooks".
  - Delivery, for every object ("webhooks start"): "We sign all Event Notification payloads with a SHA256 signature and include the signature in the request's X-Hub-Signature-256 header, preceded with sha256= ."; "Generate a SHA256 signature using the payload and your app's App Secret"; answer "200 OK"; "a maximum of 1000 updates"; retries "over the next 36 hours", dropped after; `entry[].time` "when the Event Notification was sent (not when the change that triggered the notification occurred)". Check of the address: `GET` with `hub.mode=subscribe`, `hub.challenge`, `hub.verify_token`.
- Answer: the guide's sample shape (a post) with the listed comment fields put in (the sample wraps it in a list): `{"object":"page","entry":[{"id":"3001","time":1798102802,"changes":[{"field":"feed","value":{"from":{"id":"6001","name":"Example Person"},"item":"comment","verb":"add","post_id":"3001_9001","comment_id":"9001_9101","parent_id":"3001_9001","created_time":1798102800,"message":"Are you open on Sunday?"}}]}]}`
- Must be there: `entry.0.id`, `entry.0.changes.0.value.comment_id`
- Page: https://developers.facebook.com/docs/graph-api/webhooks/reference/page , https://developers.facebook.com/documentation/pages-api/webhooks-for-pages.md , https://developers.facebook.com/docs/graph-api/webhooks/getting-started , https://developers.facebook.com/docs/graph-api/reference/page/subscribed_apps
- Read: 2026-12-24
- Confirmed: no
- Not confirmed: a sample notification of a comment; what `parent_id` is for a comment directly on the post; which verbs come for comments.

### ig.notice

- Method and path: Meta `POST`s to our address; object `instagram`, field `comments`
- Fields:
  - Two forms. Business Login for Instagram: `entry[].id`, `entry[].time`, and `field` with `value` beside them (no `changes`): `value.id`, `value.from.{id,username}`, `value.text`, `value.media.{id,media_product_type}`. Facebook Login for Business: `entry[].changes[]` with `value.from.{id,username}`, `value.comment_id`, `value.parent_id` ("included if the comment was made on a comment"), `value.text` ("included if comment included text"), `value.media.{id,ad_id,ad_title,original_media_id,media_product_type}`.
  - `media.media_product_type` in the second form: "Product ID, included if the comment was on a specific product in an ad"; in the first form it is where the media was located, and on I3 one of `AD`, `FEED`, `STORY`, `REELS`. `ad_id`, `ad_title`, `original_media_id` "included if the comment was on an ad post".
  - `from.id` "Instagram-scoped ID of the Instagram user who made the comment".
  - Neither form has a word for a change, a removal or hiding; `media.id` is "Media's ID that was commented on", so for an ad made from a post the post is `original_media_id`.
  - Neither form has a time of the comment (`entry.time` is "Time Meta sent the notification") nor a word on whether the account that is notified wrote it.
  - With Business Login for Instagram a mention comes as `comments` too: "Mentions on apps that use Business Login for Instagram are included in the `comments` notifications." (webhooks examples, under `mentions` on media and on comments; read 2026-12-25). Its medium is then not one of ours, and no page shows its `value`. With Facebook Login for Business `mentions` is a field of its own.
  - `live_comments` is another field. "Advanced Access is required for comments and live_comments notifications." "The account that owns the media must be public."
  - Switched on with `POST /<FACEBOOK_PAGE_ID>/subscribed_apps?subscribed_fields=…` with a Page token (Facebook Login); the Page reference says: "You cannot use the subscribed_fields parameter to configure or subscribe to Webhooks for Instagram . You must use your app dashboard".
  - Signature and retries as under `fb.notice`.
- Answer: Facebook Login form (the page's sample wraps it in a list): `{"object":"instagram","entry":[{"id":"17841400000000001","time":1798102802,"changes":[{"field":"comments","value":{"from":{"id":"6002","username":"example.person"},"comment_id":"17870000000000001","text":"Are you open on Sunday?","media":{"id":"17920238422000001","media_product_type":"FEED"}}}]}]}`
- Must be there: `entry.0.id`, `entry.0.changes.0.value.comment_id`
- Page: https://developers.facebook.com/documentation/instagram-platform/webhooks/examples.md , https://developers.facebook.com/documentation/instagram-platform/comment-moderation.md , https://developers.facebook.com/documentation/instagram-platform/webhooks/setup.md
- Read: 2026-12-24
- Confirmed: yes

### fb.comments.list

- Method and path: `GET /<post-id>/comments`, or `/<comment-id>/comments` for the answers below a comment
- Fields:
  - `fields=id,message,created_time,from{id,name},parent{id}`, `limit=50`, `after`. The comments-mentions guide asks `?fields=from,message`.
  - `filter` `enum { toplevel, stream }`: "toplevel - This is the default. It returns all top-level comments in chronological order, as ordered on Facebook." "stream - All-level comments in chronological order."
  - `order` `enum{chronological, reverse_chronological}` is a parameter on the pages of `page-post/comments`, `video/comments` and `comment/comments`: "Preferred ordering of the comments. Accepts chronological (oldest first) and reverse chronological (newest first). If the comments can be ranked, then the order will always be ranked regardless of this modifier." So the newest first is **not** certain, and a reader must not stop at the first old comment. `object/comments` lists `order` only as a field of the **summary** answer ("Order in which comments were returned.") and says: "set the filter parameter to stream or use the order field."
  - `since` datetime "Lower bound of the time range to consider" (same three pages; not used).
  - The comment reference lists the fields `id`, `can_comment`, `can_reply_privately`, `comment_count`, `is_private`, `like_count`, `live_broadcast_timestamp`, `parent`, `private_reply_conversation`, `user_likes`. It does **not** list `message`, `from`, `created_time` or `is_hidden`, and **none of its fields names the post**. `message`, `from`, `created_time` show in the guide's sample answer. SDK only: `message`, `from`, `created_time`, `is_hidden` and `object` are fields of the Comment.
  - "For the following nodes, the /comments endpoint returns empty data if you read it with a User access token : Album Photo Post Video". "To access the comment IDs for a Page post you must be able to perform the MODERATE task". Largest `limit`: none named.
  - Needs (guide): a Page token; `pages_manage_engagement`, `pages_read_engagement`, `pages_read_user_engagement`; the tasks `MODERATE` and `CREATE_CONTENT`.
- Answer: `{"data":[{"created_time":"2026-12-24T09:05:00+0000","from":{"name":"Example Person","id":"6001"},"message":"Are you open on Sunday?","id":"9001_9101"}],"paging":{"cursors":{"before":"QQ","after":"Qg"}}}`
- Must be there: `data`, `data.0.id`, `data.0.created_time`
- Page: https://developers.facebook.com/docs/graph-api/reference/object/comments , https://developers.facebook.com/docs/graph-api/reference/page-post/comments , https://developers.facebook.com/docs/graph-api/reference/video/comments , https://developers.facebook.com/docs/graph-api/reference/comment/comments , https://developers.facebook.com/documentation/pages-api/comments-mentions.md , https://developers.facebook.com/docs/graph-api/reference/comment
- Read: 2026-12-24
- Confirmed: no
- Not confirmed: whether the newest really comes first; `parent{id}`; the full field list; `limit` and `after` on this edge; `from` for another person's comment.

### fb.comments.one

- Method and path: `GET /<comment-id>`
- Fields:
  - `fields=id,message,created_time,from{id,name},parent{id}`.
  - The page lists of these only `id` and `parent` "For comment replies, the comment this is a reply to". No field names the post.
- Answer: put together: `{"id":"9001_9101","message":"Are you open on Sunday?","created_time":"2026-12-24T09:05:00+0000","from":{"id":"6001","name":"Example Person"},"parent":{"id":"9001_9100"}}`
- Must be there: `id`, `created_time`
- Page: https://developers.facebook.com/docs/graph-api/reference/comment
- Read: 2026-12-24
- Confirmed: no
- Not confirmed: `message`, `created_time` and `from` as fields of the node; a sample answer; which post a comment belongs to.

### fb.comments.answer

- Method and path: `POST /<comment-id>/comments` (the page: `POST /v27.0/{object-id}/comments`)
- Fields:
  - `message` "The comment text."; one of `attachment_id`, `attachment_share_url`, `attachment_url`, `message`, `source` must be there.
  - `@[PSID]` in `message`, or several with commas, `@[PSID,PSID]` (the ID of a person at the Page, or of a Page), is a mention: "A notification will be sent to the person who has been mentioned by the Page." The guide names the feature Page Mentioning for it.
  - Needs: "A Page access token requested by a person who can perform the MODERATE task"; `pages_manage_engagement`. The can_comment field "indicates whether it is possible to reply to that comment."
  - The guide, under "Reply to a Comment", instead writes `POST` "to the ID for the comment" (`/comment_id`, `message` with `@[PSID]`), and `POST /page_post_id` to mention on a post; the comment reference says `POST /{comment_id}` with `message` **updates** the comment. The guide's "Comment on a Post" is `POST /page_post_id/comments`.
  - "If a Page is unpublished no one will be able to comment". "If you try to comment as a User you will see a 1705 error code".
- Answer: `{"id":"9001_9102"}`
- Must be there: `id`
- Page: https://developers.facebook.com/docs/graph-api/reference/object/comments , https://developers.facebook.com/documentation/pages-api/comments-mentions.md , https://developers.facebook.com/docs/graph-api/reference/comment
- Read: 2026-12-24
- Confirmed: yes

### fb.comments.hide

- Method and path: `POST /<comment-id>`
- Fields:
  - `is_hidden` boolean: "Is this comment hidden? Only applicable to Page comments". A parameter of the change; as a field to read it is SDK only.
- Answer: Return Type `{ success: bool }`: `{"success": true}`
- Must be there: `success`
- Page: https://developers.facebook.com/docs/graph-api/reference/comment
- Read: 2026-12-24
- Confirmed: yes

### fb.fields.read

- Method and path: `GET /<page-id>/subscribed_apps`
- Fields:
  - none ("This endpoint doesn't have any parameters."). Each entry is an Application node with `subscribed_fields` `list<enum>` "Webhook fields to which the app has subscribed on the page" (default).
  - "If your Page has not installed any apps, the API will return an empty data set."
  - Needs a Page token of a person with `CREATE_CONTENT`, `MANAGE` or `MODERATE`; `pages_manage_metadata`, `pages_show_list`.
- Answer: `{"data":[{"category":"Business","link":"https://example.com/app","name":"Example App","id":"5001","subscribed_fields":["feed"]}]}`, the sample of "messenger webhooks" for `GET /<PAGE_ID>/subscribed_apps` (there `"id": "<APP_ID>"`). The guide of the Page's webhooks writes the id of the same entry as `{page-id}` and has no `subscribed_fields`: see "Pages that differ".
- Must be there: `data`
- Page: https://developers.facebook.com/docs/graph-api/reference/page/subscribed_apps , https://developers.facebook.com/documentation/pages-api/webhooks-for-pages.md , https://developers.facebook.com/documentation/business-messaging/messenger-platform/webhooks.md
- Read: 2026-12-24
- Confirmed: no
- Not confirmed: that `id` of an entry is the app's id, for two samples contradict each other.

### fb.fields.write

- Method and path: `POST /<page-id>/subscribed_apps`
- Fields:
  - `subscribed_fields` `array<enum {feed, mention, …}>` "Page Webhooks fields that you want to subscribe", required. The samples give one name (`leadgen`, `feed`); the webhooks setup page says "Separate field names with commas."
  - "It is possible to subscribe to more fields at the page level than the app level. However, only fields with subscriptions at both the page and app levels will get Webhooks."
  - No page read says whether the call replaces the list or adds to it (looked for again on 2026-12-24, "messenger webhooks" too).
  - Needs as `fb.fields.read`.
- Answer: Return Type `{ success: bool }`; the guide's sample writes `{"success": "true"}` (a text), the setup page `{"success": true}`.
- Must be there: `success`
- Page: https://developers.facebook.com/docs/graph-api/reference/page/subscribed_apps , https://developers.facebook.com/documentation/pages-api/webhooks-for-pages.md , https://developers.facebook.com/documentation/instagram-platform/webhooks/setup.md
- Read: 2026-12-24
- Confirmed: yes

### ig.comments.list

- Method and path: `GET /<IG_MEDIA_ID>/comments`
- Fields:
  - `fields=id,text,timestamp,username,from{id,username},user,hidden,parent_id`, `limit=50`, `after`. The edge's page shows no `fields`, `limit` or `after` (its `ordered_comments` edge does).
  - "Returns results in reverse chronological order by default." "Returns only top-level comments. Replies to comments are not included unless you use field expansion to request the replies field." "Returns a maximum of 50 comments per query." "Comments cannot be filtered by timestamp." A promoted post also returns the ad's comments.
  - `user`: "ID of IG User who created the IG Comment. Only returned if the app user created the IG Comment, otherwise username will be returned instead." `from`: `id` "The Instagram-scoped ID (IGSID)", `username`. `username`: needs `instagram_manage_comments`. `hidden` `true`/`false`; `parent_id` "if this comment was created on another IG Comment"; `text`; `timestamp` "ISO 8601".
  - Not returned: comments on age-gated media; comments of restricted users.
  - The same page, "Creating" (the live tool's own first comment, no request of the wire): `POST /<IG_MEDIA_ID>/comments?message=<MESSAGE_CONTENT>`, `message` required, in the query; answer `{"id":"17870000000000003"}`; "Comments on live video IG Media are not supported." `instagram_basic`, `instagram_manage_comments`, `pages_read_engagement`.
- Answer: the page's sample with node fields put in: `{"data":[{"id":"17870000000000001","text":"Are you open on Sunday?","timestamp":"2026-12-24T09:05:00+0000","username":"example.person","from":{"id":"6002","username":"example.person"},"hidden":false}],"paging":{"cursors":{"before":"QQ","after":"Qg"}}}`
- Must be there: `data`, `data.0.id`, `data.0.timestamp`
- Page: https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-media/comments.md , https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-comment.md
- Read: 2026-12-24
- Confirmed: no
- Not confirmed: `fields` and `after` on this edge; the shape with these fields and with paging.

### ig.comments.replies

- Method and path: `GET /<IG_COMMENT_ID>/replies`
- Fields:
  - `fields` and `after` as in `ig.comments.list`; the page shows no parameters.
  - "You cannot get replies to a comment that has been deleted." Permissions there: `instagram_basic`, `pages_show_list`, `page_read_engagement` (spelled so).
- Answer: `{"data":[{"timestamp":"2026-12-24T09:10:00+0000","text":"Yes, from ten.","id":"17870000000000002"}]}`
- Must be there: `data`, `data.0.id`, `data.0.timestamp`
- Page: https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-comment/replies.md
- Read: 2026-12-24
- Confirmed: no
- Not confirmed: `fields`, `limit`, `after`, paging and the order on this edge.

### ig.comments.one

- Method and path: `GET /<IG_COMMENT_ID>?fields=…`
- Fields:
  - `fields=id,text,timestamp,username,from{id,username},user,hidden,parent_id,media{id}`; each is in the node's table (see `ig.comments.list`); `media`: `id` "ID of the IG Media upon which the IG Comment was made", `media_product_type`.
  - "Requests cannot be performed on comments discovered through the Mentions API unless the request is made by the comment owner."
- Answer: the page's sample asks `hidden,media,timestamp`: `{"hidden":false,"media":{"id":"17920238422000001"},"timestamp":"2026-12-24T09:05:00+0000","id":"17870000000000001"}`
- Must be there: `id`, `timestamp`, `media.id`
- Page: https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-comment.md
- Read: 2026-12-24
- Confirmed: yes

### ig.comments.answer

- Method and path: `POST /<IG_COMMENT_ID>/replies`
- Fields:
  - `message` required: "The text to be included in the comment." No length on the page.
  - "You can only reply to top-level comments; replies to a reply will be added to the top-level comment." "You cannot reply to hidden comments." Not on live video.
  - Needs (page `replies`): "A User access token from a User who created the comment"; I4 names a Page token and shows an answer without that condition. `instagram_basic`, `instagram_manage_comments`, `pages_show_list`, `page_read_engagement` (spelled so).
- Answer: `{"id":"17870000000000002"}`
- Must be there: `id`
- Page: https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-comment/replies.md , https://developers.facebook.com/documentation/instagram-platform/comment-moderation.md
- Read: 2026-12-24
- Confirmed: yes

### ig.comments.hide

- Method and path: `POST /<IG_COMMENT_ID>?hide=<true|false>`
- Fields:
  - `hide` required: "Set to true to hide the comment, or false to show the comment."
  - "Comments made by media object owners on their own media objects will always be displayed, even if the comments have been set to hide=true." Not on live video. "A user access token from the user who owns the media object that was commented on."
- Answer: `{"success": true}`
- Must be there: `success`
- Page: https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-comment.md
- Read: 2026-12-24
- Confirmed: yes

### fb.figures.post

- Method and path: `GET /<page_post_id>/insights` (the pages: `/{page-post-id}/insights`, `{object-id}/insights?metric={metric-1},{metric-2},…`)
- Fields:
  - `metric=post_media_view,post_total_media_view_unique,post_clicks`, `period=lifetime` (`enum{day, week, days_28, month, lifetime, total_over_range}`).
  - `post_media_view` "The number of times your content was played or displayed." (breakdowns `is_from_ads`, `is_from_followers`); `post_total_media_view_unique` "The number of total unique media viewers for FB post"; `post_clicks*` "The number of times people clicked on anywhere in your posts without generating a story." All `lifetime`. `*`: "a metric is refreshed several times during the day".
  - "Page Insights data is only available on Pages with 100 or more likes." "Most metrics will update once every 24 hours." "Only the last two years". "Interactions on Reels are not included." Without a metric: code 3001, subcode 1504028.
  - Needs a Page token of a person with `ANALYZE`; `read_insights`, `pages_read_engagement`.
  - "By June 15, 2026, a number of the Page Insights metrics will be deprecated for all API versions. The API returns an invalid metric error when calling any of these metrics."
  - No page read says that `/<post>/insights` serves a Reel; F6 says "This endpoint does not return Reels."
  - `post_impressions_unique`: the insights page lists `post_impressions_unique*` "Deprecated above Graph API v25"; the v25 announcement lists `{post-id}/insights/post_impressions_unique*` among the metrics "deprecated in June 2026 for all API versions"; the deprecated-metrics page lists `post_impressions_unique* (Alternative: post_total_media_view_unique)` under "By June 15, 2025".
- Answer: the form of the sample in "page insights guide" for `/{page-post-id}/insights`, which asks three reaction metrics (`"period":"lifetime"`, `"values":[{"value":226}]`, `"id":"{page-post-id}/insights/post_reactions_like_total/lifetime"`), with our metrics: `{"data":[{"name":"post_media_view","period":"lifetime","values":[{"value":13}],"title":"Views","description":"Text","id":"3001_9001/insights/post_media_view/lifetime"}],"paging":{}}`
- Must be there: `data`
- Page: https://developers.facebook.com/docs/graph-api/reference/insights , https://developers.facebook.com/docs/graph-api/reference/page-post/insights , https://developers.facebook.com/docs/graph-api/reference/insights-result , https://developers.facebook.com/documentation/pages-api/platforminsights/page.md
- Read: 2026-12-24
- Confirmed: no
- Not confirmed: a sample with our metrics (the shape is shown with others); what an empty `data` means here.
- Added on 2026-12-25: "page insights guide", "Common Error Codes", without a code: "An empty dataset is returned." "You need the `read_insights` permission in order to access this endpoint." So an empty `data` can be a missing permission; that it also comes for a post without figures no page says (`fb_figures_empty`).

### fb.figures.reel

- Method and path: `GET /<video-id>/video_insights`
- Fields:
  - `metric` "A list of available metrics", `period`; Reels metrics, all `lifetime`: `blue_reels_play_count` ("The number of times your reel starts to play after an impression is already counted. ... This metric excludes replays."), `fb_reels_replay_count`, `fb_reels_total_plays` ("... includes replays."), `post_impressions_unique` ("The number of people who saw your reel at least once ... This metric is estimated."), `post_video_avg_time_watched`, `post_video_followers`, `post_video_likes_by_reaction_type`, `post_video_retention_graph`, `post_video_social_actions`, `post_video_view_time`.
  - Still served: the video insights page carries no mark of an end on any of these. The v25 announcement lists `{video-id}/video_insights/post_impressions_unique` among the "Video Impressions" metrics to be "deprecated in June 2026 for all API versions". The v27 changelog (November 2026) says it has happened: "3-second video viewers and video Reach, which were deprecated with Graph API v26.0 after being announced with v25.0"; it does not name the metric itself, and the v26 changelog does not mention it. It ends `total_video_consumption_rate` for all versions. Neither the v25 list, the v27 changelog nor the deprecated-metrics page names `fb_reels_total_plays` or `blue_reels_play_count`.
  - "Data is only available for the past 2 years." Needs `pages_manage_engagement`, `read_insights`, a Page token of a person with `ANALYZE`.
- Answer: the form of the sample in "video insights guide" for `video_insights` (`"values":[{"value":89}]`, `"id":"323790578640877/video_insights/total_video_views/lifetime"`), with our metric: `{"data":[{"name":"fb_reels_total_plays","period":"lifetime","values":[{"value":13}],"title":"Plays","description":"Text","id":"8001/video_insights/fb_reels_total_plays/lifetime"}],"paging":{}}`
- Must be there: `data`
- Page: https://developers.facebook.com/docs/graph-api/reference/video/video_insights , https://developers.facebook.com/blog/post/2026/02/18/introducing-graph-api-v25-and-marketing-api-v25/ , https://developers.facebook.com/documentation/development/graph-api/changelog/version27.0 , https://developers.facebook.com/docs/platforminsights/page/deprecated-metrics , https://developers.facebook.com/documentation/video-api/guides/insights.md
- Read: 2026-12-24
- Confirmed: no
- Not confirmed: a sample with a metric of a Reel; whether `fb_reels_total_plays` and `blue_reels_play_count` are served today; that `post_impressions_unique` is refused now, as the announcements say.

### ig.figures

- Method and path: `GET /<IG_MEDIA_ID>/insights`
- Fields:
  - `metric=views,viewers,total_interactions` (required, comma separated). `period` is optional; the response "is automatically set to lifetime".
  - `views` "Total number of times IG Media has been played on Instagram. [Metric in development.]" (FEED, REELS, STORY); `viewers` "The number of Accounts Center accounts that have viewed the media at least once, not including views from ads. Not available for the Instagram API with Instagram Login. [Metric is estimated.]"; `total_interactions` "Number of likes, saves, comments, and shares on the reel, minus the number of unlikes, unsaves, and deleted comments. [Metric in development.]" (FEED, REELS, STORY).
  - "If insights data you are requesting does not exist or is currently unavailable, the API returns an empty data set instead of 0 for individual metrics." "delayed up to 48 hours". "stored for up to 2 years". "Insights data is not available for any media within an Instagram Media album." Story metrics under 5: code 10.
  - "If you request a metric that doesn't support breakdowns, the API will return an error"; no `breakdown` is sent.
  - Needs `instagram_basic`, `instagram_manage_insights`, `pages_read_engagement`; the page names a Facebook User token.
- Answer: `{"data":[{"name":"views","period":"lifetime","values":[{"value":13}],"title":"Views","description":"Text","id":"17920238422000001/insights/views/lifetime"},{"name":"viewers","period":"lifetime","values":[{"value":13}],"title":"Viewers","description":"Text","id":"17920238422000001/insights/viewers/lifetime"},{"name":"total_interactions","period":"lifetime","values":[{"value":8}],"title":"Post interactions","description":"Text","id":"17920238422000001/insights/total_interactions/lifetime"}]}`
- Must be there: `data`
- Page: https://developers.facebook.com/documentation/instagram-platform/insights.md , https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/insights.md
- Read: 2026-12-24
- Confirmed: yes

## Error codes

The shape (EH, IE): `{"error":{"message":"Text","type":"OAuthException","code":36000,"error_subcode":2207004,"is_transient":false,"error_user_title":"Text","error_user_msg":"Text","fbtrace_id":"AbC"}}`. `error_subcode`, `is_transient` and the texts for the person can be missing (RL's samples have none of them).

**The class is our reading; the words in quotes are Meta's.** What each class makes the caller do: `refused` ends the post, `later` and `sign_in` send it again, `not_found` drops the draft and begins anew, `unclear` looks and never sends blindly. So `later` and `not_found` stand only where the page's words say that this request did nothing, and what is in doubt is `unclear`. The last column is the reason. `error_subcode` is compared first, then `code`; a code in no row is `unclear`, also with 401 and 404.

**A class speaks of the one request that was answered, never of an earlier one.** `not_found` to a question about a draft, or to a second finish or `media_publish`, does not say that the first publishing did nothing: while a post is looked for, 100/33 and 803 change nothing and nothing is begun anew (`docs/DECISIONS.md`, TPO9S04: "no move"). In the same way an error of the class `refused` in answer to a question (code 100 without a subcode, say, or 200) refuses the question and not the post: it is not the state `refused` of a look. Only a named state (`EXPIRED`, `expired`) says that the draft is gone.

| Code | Subcode | Meta's meaning | Class | Code of ours | Page | Day | Why |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `4` | none, or any but 2207051 | "Indicates that the app whose token is being used in the request has reached its rate limit." | later | `rate` | RL, EH | 2026-12-24 | RL: once a limit is reached, "any subsequent requests made by your app will fail": the request was not carried out |
| `4/2207051` | 2207051 | "The publishing action is suspected to be spam. We restrict certain activity to protect our community." | refused | `blocked` | IE | 2026-12-24 | the act was restricted, not delayed; the page names no time, and trying again by itself looks like more spam |
| `17` | any | "Indicates that the User whose token is being used in the request has reached their rate limit." | later | `rate` | RL, EH | 2026-12-24 | RL: once a limit is reached, "any subsequent requests made by your app will fail": the request was not carried out |
| `32` | any | "Indicates that the User or app whose token is being used in the Pages API request has reached its rate limit." | later | `rate` | RL | 2026-12-24 | RL: once a limit is reached, "any subsequent requests made by your app will fail": the request was not carried out |
| `613` | any (1996: "inconsistent behavior in the API request volume") | "Calls to this api have exceeded the rate limit."; "Indicates that a custom rate limit has been reached." | later | `rate` | F4 `video_reels`, comment, `page-post/comments`, user permissions, RL | 2026-12-24 | RL: once a limit is reached, "any subsequent requests made by your app will fail": the request was not carried out |
| `80001` | any | "There have been too many calls to this Page account. Wait a bit and try again." | later | `rate` | F3, F6, F7, comment, `subscribed_apps`, page, user accounts, RL | 2026-12-24 | RL: once a limit is reached, "any subsequent requests made by your app will fail": the request was not carried out |
| `80002` | any | "There have been too many calls to this Instagram account. Wait a bit and try again." | later | `rate` | page, user accounts, RL | 2026-12-24 | RL: once a limit is reached, "any subsequent requests made by your app will fail": the request was not carried out |
| `9/2207042` | 2207042 | "You reached maximum number of posts that is allowed to be published by Content Publishing API." | later | `quota` | IE | 2026-12-24 | the maximum was reached before this post, so it was not published; the page says to try again "the following day" |
| `9007/2207027` | 2207027 | "The media is not ready for publishing, please wait for a moment" | later | `not_ready`, 60,000 ms | IE | 2026-12-24 | "not ready for publishing": nothing was published by this call. "Check the container status and publish when its status is `FINISHED`"; the state is asked at most once a minute (I1) |
| `102` | any but 492 | "API Session": "the login status or access token has expired, been revoked, or is otherwise invalid"; "Session key invalid or no longer valid" | sign_in | `signed_out` | EH, `subscribed_apps`, page, user permissions | 2026-12-24 | without a valid session nobody was asking; the page says "Get a new access token" |
| `190` | any but 492 and 2069032 | "Access token has expired"; "Invalid OAuth 2.0 Access Token" | sign_in | `signed_out` | EH and every page with a table of errors | 2026-12-24 | as 102 |
| `190/2069032` | 2069032 | "A Page access token is required for this call." | refused | `wrong_token` | PE | 2026-12-24 | our mistake: signing in again gives the same kind of token |
| `458` | (a subcode of 102 or 190) | "The User has not logged into your app. Reauthenticate the User." | sign_in | `signed_out` | EH | 2026-12-24 | the page asks for a new sign-in |
| `459` | (a subcode; a code of its own at F6, comment, user accounts, user permissions) | "The session is invalid because the user has been checkpointed"; "The User needs to log in at https://www.facebook.com or https://m.facebook.com to correct an issue." | sign_in | `signed_out` | EH, F6, comment, `video/comments`, user accounts, user permissions | 2026-12-24 | the session is invalid; the person has to act |
| `460` | (a subcode) | "Password Changed": "they must log in to the app again" | sign_in | `signed_out` | EH | 2026-12-24 | the page asks for a new sign-in |
| `463` | (a subcode) | "Login status or access token has expired, been revoked, or is otherwise invalid." | sign_in | `signed_out` | EH | 2026-12-24 | as 190. As a code of its own on no page read; it can only mean the same |
| `464` | (a subcode) | "Unconfirmed User": "The User needs to log in" at Facebook "to correct an issue" | sign_in | `signed_out` | EH | 2026-12-24 | as 459. As a code of its own on no page read |
| `467` | (a subcode) | "Access token has expired, been revoked, or is otherwise invalid." | sign_in | `signed_out` | EH | 2026-12-24 | as 190. As a code of its own on no page read |
| `483` | none | "The session is invalid because the user is in consent app blocking" | sign_in | `signed_out` | user accounts | 2026-12-24 | the session is invalid, as 459; not in TPO10S03 |
| `102/492`, `190/492` | 492 | "User associated with the Page access token does not have an appropriate role on the Page." | refused | `role_missing`; on a `DELETE` `by_hand` | EH | 2026-12-25 | it speaks of the person's role on **this one Page**, not of the sign-in, which can still hold for other Pages: `sign_in` ("the sign-in is dead") would say too much, and signing in again gives nobody a role. EH names it "Invalid Session" and says for `OAuthException` and 102 "If a subcode is present, see the subcode"; the code it comes beside is printed nowhere: on the live list (`fb_role_lost`, `fb_role_others`). Beside 10 or 200 their row holds |
| `104` | any | "Incorrect signature" | refused | `wrong_proof` | F3, `video_reels`, F6, F7, the lists of comments, `subscribed_apps`, user permissions | 2026-12-24 | the request was not accepted as ours. No page says that the sign-in is dead: a wrong secret on our side as `sign_in` would sign out every customer. Not in TPO10S03 |
| `3` | any | "Capability or permissions issue." | refused | `no_right`; on a `DELETE` `by_hand` | EH | 2026-12-24 | the app may not make this call |
| `10` | any | "Permission is either not granted or has been removed." | refused | `no_right`; on a `DELETE` `by_hand` | EH | 2026-12-24 | as said; at `ig.figures` it can also be "Not enough viewers for the media to show insights" (I5, stories only) |
| `200` | any but the three below | "Permissions error"; "Permission is either not granted or has been removed." | refused | `no_right`; on a `DELETE` `by_hand` | EH and every page with a table of errors | 2026-12-24 | as said |
| `201 to 299` | any | "API Permission (Multiple values depending on permission)"; 210 "User not visible"; 230 "Permissions disallow message to user"; 240 "Desktop applications cannot call this function for other users"; 283 "That action requires the extended permission pages_read_engagement and/or …" | refused | `no_right`; on a `DELETE` `by_hand` | EH, F3, F6, page, comment, `subscribed_apps` | 2026-12-24 | as 200 |
| `200/2069030` | 2069030 | "The endpoint in your call is not supported." | refused | `not_supported`; on a `DELETE` `by_hand` | PE | 2026-12-24 | not carried out, and it will not be later |
| `200/2069031` | 2069031 | "The field of the endpoint in your call is not supported." | refused | `not_supported`; on a `DELETE` `by_hand` | PE | 2026-12-24 | as 2069030 |
| `200/2069033` | 2069033 | "The corresponding UI feature of this API is deprecated or not available." | refused | `not_supported`; on a `DELETE` `by_hand` | PE | 2026-12-24 | as 2069030 |
| `1/2853006` | 2853006 | "Viewer doesn't have permission to perform this action." | refused | `no_right`; on a `DELETE` `by_hand` | PE | 2026-12-24 | the subcode is clear although the code is "unknown" |
| `25/2207050` | 2207050 | "The Instagram account is restricted." | refused | `account_restricted` | IE | 2026-12-24 | the person has to put it right in the Instagram app; "inactive, checkpointed, or restricted" |
| `368` | any | "The action attempted has been deemed abusive or is otherwise disallowed"; EH: "Temporarily blocked for policies violations", "Wait and retry the operation." | refused | `blocked` | EH, F3, `video_reels`, F6, comment, page, user accounts, user permissions | 2026-12-24 | disallowed, so not done. The advice to retry is left to a person: how long the block lasts is not said, and a machine that repeats what was called abusive makes it worse |
| `506` | any | "Duplicate posts cannot be published consecutively." | refused | `duplicate` | EH | 2026-12-24 | this one was not published; but the same text may stand there from an earlier try, so the caller has to look before a person sends it again |
| `1609005` | any | "There was a problem scraping data from the provided link. Check the URL and try again." | refused | `link` | EH | 2026-12-24 | "Error Posting Link"; F2: "If the viewer or app cannot see the url of link , the post will fail." |
| `324` | any | "Missing or invalid image file" | refused | `media` | F3 | 2026-12-24 | the picture was not taken |
| `352` | any (2207026 at Instagram) | "The video file you selected is in a format that we don't support."; "Unsupported video format." | refused | `media` | AV, IE | 2026-12-24 | the file has to be another one |
| `382` | any | "The video file you tried to upload is too small. Please try again with a larger file." | refused | `media` | V, AV | 2026-12-24 | as 352; not named at `video_reels` |
| `389` | any | "Unable to fetch video file from URL." | refused | `media` | V, AV | 2026-12-24 | Meta has no file, so there is nothing it could show; not named at `video_reels` |
| `6000` | any | "There was a problem uploading your video file. Please try again with another file." | refused | `media` | `video_reels`, V, AV | 2026-12-24 | "with another file": repeating the same one is of no use |
| `9004/2207052` | 2207052 | "The media could not be fetched from the supplied URI." | refused | `media` | IE | 2026-12-24 | said while the container is made: nothing public. 9004 with another subcode stands on no page: read alike |
| `36000` | 2207004 | "Image exceeded maximum file size of 8MiB." | refused | `media` | IE | 2026-12-24 | the file has to be another one |
| `36001` | 2207005 | "The image format" … "is not supported."; its advice speaks of a "Possible permission error due to missing permission or expired token" | refused | `media` | IE | 2026-12-24 | the message is about the file, and only the advice is not (see "Pages that differ"); said while the container is made, nothing public |
| `36003` | 2207009 | "The image's aspect ratio does not fall within our acceptable range." | refused | `media` | IE | 2026-12-24 | as 36000 |
| `1363040` | any | "The video you tried to upload has an aspect ratio that isn't supported on Facebook." | refused | `media` | F4 | 2026-12-24 | the file has to be another one |
| `1363127` | any | "The video you tried to upload has resolution that isn't supported on Facebook for this product." | refused | `media` | F4 | 2026-12-24 | as 1363040 |
| `1363128` | any | "The video you tried to upload has a duration that isn't supported on Facebook for this product." | refused | `media` | F4 | 2026-12-24 | as 1363040 |
| `1363129` | any | "The video you tried to upload has an average frame rate that isn't supported on Facebook for this product." | refused | `media` | F4 | 2026-12-24 | as 1363040 |
| `36004` | 2207010 | "The user exceeded the maximum amount of characters for a caption." | refused | `text` | IE | 2026-12-24 | the text has to be shorter; said while the container is made |
| `100/2207040` | 2207040 | "The app user exceeded the maximum number (20) of @ tags." | refused | `text` | IE | 2026-12-24 | as 36004 |
| `-1/2207073` | 2207073 | "The media type is not supported for this endpoint" | refused | `not_supported`; on a `DELETE` `by_hand` | I3 (its example of a failed delete) | 2026-12-24 | not carried out, and it will not be later |
| `803` | any | "Some of the aliases you requested do not exist" | not_found | `gone_or_no_right`; **on a `DELETE` `refused`, `gone_or_no_right`** | OR | 2026-12-24 | what was named is not there, so nothing was done to it. But the one page that shows it does so as the answer to a `DELETE` of somebody who "has lost access": it is no proof that a post is gone, and the code is the one of `100/33` (TPO10S12) |
| `100/33` | 33 | AE: "Unsupported post request.", and it "may occur if" a right is missing. AC has the long text, but as code 100 **without naming a subcode**: "Unsupported get request. Object with ID <OBJECT_ID> does not exist, cannot be loaded due to missing permissions, or does not support this operation." | not_found | `gone_or_no_right`; **on a `DELETE` `refused`, `gone_or_no_right`** | AE, AC | 2026-12-24 | that both pages speak of one error is our reading of the same first words. All three meanings say that this request did nothing (AC: "it rejects the call"). None proves that a post is gone, so a delete must not count it as removed. The same text without the subcode is row `100`: `refused`, also on a `DELETE` |
| `-2/2207020` | 2207020 | "The media you are trying to access has expired. Please try to upload again."; "Generate a new container ID and use it to try again." | not_found | `draft_gone`; **on a `DELETE` `refused`, `gone_or_no_right`** | IE | 2026-12-24 | `ig-container`: `EXPIRED` is "The container was not published within 24 hours and has expired.": nothing is public. In answer to a `DELETE` it speaks of a container and not of the post, which may still stand there: as 803 and 100/33 it must not count as removed |
| `100` | any but 33 and 2207040 (2207023 "The media type" … "is unknown.", 2207028 "Your post won't work as a carousel.") | "Invalid parameter"; "(#100) Missing parameter"; "(#100) The After Cursor specified exceeds the max limit supported by this endpoint" | refused | `invalid` | every page with a table of errors, F4, paging, IE | 2026-12-24 | the request itself is wrong and was not carried out |
| `2500` | any | "Error parsing graph query" | refused | `invalid` | F6, F7, comment, user accounts | 2026-12-24 | as 100: it could not be read |
| `3001` | any (1504028: "No metric was specified to be fetched.") | "Invalid query" | refused | `invalid` | F6, F7 | 2026-12-24 | as 100 |
| `2874008` | none | "Facebook Page insights are only available for Pages with at least 100 Page followers." | refused | `no_figures` | PE | 2026-12-24 | only reads of figures; not in TPO10S03. TPO10S11 makes "not given" of it |
| `2932001` | none | "To access this info, the post needs to be set to public." | refused | `no_figures` | PE | 2026-12-24 | as 2874008 |
| `2932004` | none | "To access this info, you need to be the creator of the post." | refused | `no_figures` | PE | 2026-12-24 | as 2874008 |
| `2932010` | none | "This info isn't available right now."; "Insights are not available for this post." | refused | `no_figures` | PE | 2026-12-24 | as 2874008 |
| `1` | any but 2853006 | "Possibly a temporary issue due to downtime. Wait and retry the operation."; "An unknown error occurred." | unclear | `unknown` | EH, AE | 2026-12-24 | unknown is unknown: no word that nothing was done |
| `2` | any | "Temporary issue due to downtime. Wait and retry the operation." | unclear | `unknown` | EH | 2026-12-24 | a service can go down after the post was made |
| `341` | any | "Application limit reached": "Temporary issue due to downtime or throttling." | unclear | `unknown` | EH | 2026-12-24 | by throttling nothing was done, by downtime perhaps; the page does not say which |
| `1705` | any | "There was an error during posting."; "(#1705) There was an error posting to this wall" | unclear | `unknown` | comment, `video/comments`, comments and mentions | 2026-12-24 | an error **during** posting: it may stand there |
| `6001` | any | "There was a problem uploading your video. Please try again." | unclear | `unknown` | V, AV | 2026-12-24 | no cause; an upload is not public, so asking for its state is enough |
| `24/2207006` | 2207006 | "The media with" … "cannot be found"; "Possible permission error due to missing permission or expired token." | unclear | `unknown` | IE | 2026-12-24 | two causes, and no word that nothing was published |
| `24/2207008` | 2207008 | "The media builder with creation id =" … "does not exist or has been expired."; "Temporary error publishing a container. Try again 1–2 times in the next 30 seconds to 2 minutes." | unclear | `unknown` | IE | 2026-12-24 | message and advice speak against each other: the container is gone, or the publishing hangs. The state of the container tells |
| `-1` | any but 2207073 (2207001 "Instagram server error. Try again."; 2207032 "Failed to create a media container. Try again."; 2207053 "An unknown error occured during upload.") | "Negative-value error codes are internal Facebook errors." | unclear | `unknown` | IE, AE | 2026-12-24 | a fault inside Meta, at any point of the work |
| `-2/2207003` | 2207003 | "A timeout occured while downloading the media. Try again." | unclear | `unknown` | IE | 2026-12-24 | said while a container is made; every other code below 0 is read like this too |

Names of the pages: see "Pages read" (`F…`, `I…` as there; EH, RL, PE, IE, V, AV, AE, TR, AC, OR, SR added by TPO10S01b). "every page with a table of errors" is F3, F4 `video_reels`, F6, F7, comment, the lists of comments, page, `subscribed_apps`, user accounts, user permissions.

**What the pages do not tell**

- **`page/feed` (F2) has no table of errors.** So for the request that makes a post public at once, and that is never sent again blindly, every class rests on the general pages (EH, RL, PE) and on the tables of its neighbours. An answer to a comment has the table under "Creating" of the comment page, with 1705.
- No page read names the HTTP status of a code, but IE: 400 for all, 403 for 200 and 10/9053.
- No page read names a header `retry-after`. The wait stands in `x-business-use-case-usage`, member `estimated_time_to_regain_access` "Time, in minutes, until calls will not longer be throttled." It is 0 in samples that are not throttled: **0 says nothing about a wait** and is read as missing. `x-app-usage` has no time.
- `is_transient` (TR): "Errors will sometimes indicate that the issue is transient (that is, "is_transient": true ). Wait, then retry the request later." No word that nothing was done, nor that the sign-in is dead for good: beside `refused`, `not_found` or `sign_in` it makes `unclear`, or one passing failure would sign a customer out of every channel; `later` stays.
- The v27 changelog names an error for `is_ai_generated` at a post that cannot be changed so, "the existing content-editing-not-supported error", without its code. If its code has no row it is `unclear`; a change does no harm when it is asked again.
- `type` decides nothing. EH reads `OAuthException` without a subcode as a dead sign-in, but the samples of IE, RL, I3, F4 and OR carry the same type with 36000, 32, -1, 100 and 803. Only `code` and `error_subcode` are read.
- `3600` in the introduction of IE is a slip of the page; its sample and table say 36000.

**The upload host** (`rupload.facebook.com`). F4 names kinds of error without showing an answer: `OffsetInvalidError`, `PartialRequestError`, `ProcessingFailedError` ("Please try uploading again. … If the upload does not work, initialize a new upload session."). The form `{"debug_info":{"retriable":false,"type":"ProcessingFailedError","message":"Text"}}` is shown by I1 only, for Instagram's own upload. An upload is never public. `retriable` `false` with a 4xx: `refused`, code **`upload`**; everything else `unclear`.

**Where the pages speak against, or beyond, the table of TPO10S03** (TPO10S03 follows this page):

1. **803 on a `DELETE`** is `refused`, `gone_or_no_right`, not `not_found`: `not_found` after a removal is booked as removed, and the only page that shows 803 shows it to one who lost access.
2. **`debug_info`** gets the code `upload`, not `media`: the message in I1's sample is "unauthorized user request", which is a matter of rights and not of the file. The class stays.
3. **104** is added: `refused`, `wrong_proof` (it would be `unclear`, and a post nobody accepted would be looked for).
4. **483** is added: `sign_in`. 458 and 460 are named; as subcodes of 102 and 190 they are `sign_in` anyway. **492** is not: `refused`, `role_missing` (corrected on 2026-12-25, built in TPO10S05).
5. **2874008, 2932001, 2932004, 2932010** are added: `refused`, `no_figures`.
6. **`estimated_time_to_regain_access` 0** is no wait of 0.
7. 368: the page says "Wait and retry the operation."; the class stays `refused`, see its row. 36001 and 24/2207008: the message and the advice differ; the classes stay.
8. 463, 464, 467 stand on the pages only as subcodes; 382, 389, 6001 only at requests that are not ours. The classes stay.

**Named by these pages and not for our requests**, so without a row: 1/2207057 (`thumb_offset`, never sent), 100/2207035 to 2207037 (product tags), 100/9050 to 9064 and 10/9053 (sound for ads), 1713216, 2446158 (ads), 2932003, 2932005 to 2932007, 2932009 (figures of shared posts, mentions, profile and cover pictures, live video), 80000, 80003 to 80014 and 17/2446079 (ads, leads, Messenger, WhatsApp, catalogues), at the page node 105, 160, 192, 320, 371, 374, 375, 413, 415, 551, 3944, 3977, 3982, 42001, and at user accounts 152 and 194 (making a Page). Should one come back all the same, the row of its code holds where that row says "any": 100 and 10 `refused`, 17 `later`, 1 `unclear`. Every other one is `unclear`.

## Pages that differ

What each page says, and what is built. Where one is stricter, the stricter is built.

| About | One page | Another page | Built |
| --- | --- | --- | --- |
| **A Reel as `DRAFT` first** | F4 and `page/video_reels` list `video_state` `DRAFT`, `SCHEDULED`, `PUBLISHED`; F4 lists `publish_status` `draft` | **No page shows a Reel finished as `DRAFT` and finished again as `PUBLISHED`** (read twice on 2026-12-24, and again for this section) | The unseen first step is the upload that is not finished. The one finish is `PUBLISHED`; `DRAFT` is never sent (Q58.1003) |
| **100/33** | AE: 100/33 is "Unsupported post request.", explained by a missing right | AC: code 100, no subcode named: "does not exist, cannot be loaded due to missing permissions, or does not support this operation" | Three things at once: not there, no right, not possible. It never proves that a post is gone: `not_found`, but `refused` on a `DELETE` |
| 803 | OR: "Some of the aliases you requested do not exist" | the same page shows it as the answer to a `DELETE` for one who "has lost access"; no page shows it for a post | `not_found`, but `refused` on a `DELETE` |
| **Several ids in one request (`ids=`)** | RL: "We strongly recommend specifying multiple IDs in one API request when possible" | v27 announcement: "Starting today, new apps cannot use the following legacy features", first of them "Multi-ID requests ( ids )" (4 November 2026) | Never used: figures are asked for one post at a time |
| **Posts a day at Instagram** | I1: "limited to 100 API-published posts within a 24-hour moving period" | I1 lower down: "limited to 50 published posts within a 24-hour period"; I6: 50; `content_publishing_limit`: "(currently 50)" | 50 is the ceiling, also when the account's own `quota_total` says more; when it says less, that |
| **Instagram's webhook fields** | `P/webhooks/setup`: `POST /<FACEBOOK_PAGE_ID>/subscribed_apps?subscribed_fields=<WEBHOOK_FIELDS>` for Facebook Login | `page/subscribed_apps`: "You cannot use the subscribed_fields parameter to configure or subscribe to Webhooks for Instagram . You must use your app dashboard" | Instagram's field `comments` is chosen in the app dashboard by hand. The wire only puts our app on the Page behind the account, with Facebook's own fields |
| **The mark for AI on a Facebook post** | F6 lists `is_ai_generated` among the parameters for changing a Page post; v27 changelog: "Set is_ai_generated to true to add the disclosure" | F3 (`photos`) and F2 (`feed`) do not name it | Not sent for a picture; the line in the text stays (`line_if_photographic`). Marking by a change afterwards is on the live list. A Reel has the field (F4) |
| Deleting a Page post | F1 describes it for a person with the right task | F6: "Only select developers can perform this operation using the API." | It is tried; a missing right is `refused`, `by_hand` |
| `upload_phase` of the finish | F4's table: "To publish this should be `complete`" | F4's samples and `page/video_reels`: `finish` | `finish` |
| The state of a phase | F4's table: `completed` | F4's samples: `complete` | Both are read as the same |
| Address of the upload | F4, step 1: `upload_url` without a version | F4's samples of step 2: `/video-upload/v27.0/` | Exactly the address Meta handed out |
| Shape of the video | F4: "9 x 16" | F4, error 1363040: "between 16x9 and 9x16" | 9:16, the stricter |
| Unpublished posts in `/feed` | F2: "Published and unpublished posts will be returned when querying the `/{page-id}/feed` endpoint." | F2: "Unpublished Page posts are treated the same as published Page posts except that they do not appear in /feed ." | `is_published` is asked for, and an entry with `false` is left out |
| `created_time` in `/feed` | F2's table: `float` | F1's and F2's samples: a text with an offset | Both are read |
| `attached_media` at `feed` | F3 shows it for a new post | F2's table does not name it | Sent as F3 shows it |
| Planned time | F1: up to 30 days | F2: up to 75 days | Never sent: we plan ourselves |
| Pictures in a row at Instagram | I1, I2: up to 20 | IE, 100/2207028: "Carousels need at least 2 photos/videos and no more than 10 photos/videos." | 10 |
| **A container that says `PUBLISHED`** | `ig-container`, I1: "The container's media object has been published." | IU shows `PUBLISHED` also for "An interrupted ig container creation" whose upload is `in_progress` | The definition. IU's sample is of an upload in parts, which is never made; before our publishing `PUBLISHED` is `unclear`, never ready. On the live list |
| `children` of a row | I1: "A comma separated list" | I2: "An array" | Joined by commas, as I1's sample |
| Largest picture at Instagram | I2: "8 MB maximum" | IE: "It should be less than 8 MiB." | 8,000,000 bytes, the stricter |
| 36001 and 24/2207008 at Instagram | the message: format not supported; container gone | the advice: "Possible permission error"; "Temporary error publishing a container." | See their rows: `refused`, and `unclear` |
| 368 | EH: "Wait and retry the operation." | every reference page: "deemed abusive or is otherwise disallowed" | `refused`: only a person sends it again |
| A failed upload | F4: "Please try uploading again." | I1's sample of the same kind of error: `retriable` `false` | `retriable` decides; without it `unclear` |
| **Whose token at Instagram** | I1, I4: a "Facebook Page access token" | I3, I5, `content_publishing_limit`, `ig-container`, `ig-comment`, `ig-media/comments`: a "Facebook User access token"; `ig-comment/replies` even "a User who created the comment" | The wire names no kind (the sender puts the token in; TPO1). On the live list |
| Who may post to Instagram | pages overview: the task `MODERATE` | I2, I6: `MANAGE` or `CREATE_CONTENT` | `CREATE_CONTENT` or `MANAGE` (or their `PROFILE_PLUS_…`), the stricter |
| Deleting at Instagram | I3, "Request Syntax": `POST` | I3, heading and example: `DELETE` | `DELETE` |
| The sample of `content_publishing_limit` | it asks `rate_limit_settings` | the table and the answer: `config` | `config` |
| Answering a comment on Facebook | comments-mentions, "Reply to a Comment": `POST /<comment_id>` | comment: that call **updates** the comment; `object/comments`: `POST /{object-id}/comments` | `POST /<comment-id>/comments`; the other would overwrite |
| `order` of comments | `page-post/comments`, `video/comments`, `comment/comments`: a parameter, but "If the comments can be ranked, then the order will always be ranked regardless of this modifier." | `object/comments` lists `order` only in the summary of the answer | Sent as a parameter; nobody may stop reading at the first old comment. On the live list |
| Fields of a comment | the guide asks `from,message` and shows `created_time` | comment: its table has none of the three, and no field that names the post | Asked for; the post is taken from the notice, else from the id of the comment |
| `success` of `subscribed_apps` | webhooks guide: `"true"`, a text | reference: `bool` | Both are read |
| **People reached by a Reel (`post_impressions_unique`)** | `video_insights` lists it without a mark of an end | v25 announcement: ended in June 2026 for all versions; v27 changelog: video Reach has ended | **Not asked for**: one refused metric can fail the whole request. `fb_reels_total_plays` is asked alone, and "reached" of a Reel is "not given" until the live check |
| Figures of a small Page | insights: "100 or more likes" | PE: "at least 100 Page followers" | No number is built: what Meta does not give is "not given" |
| The window of a Page's limit | RL, "Pages": "a rolling 24 hour window" | RL, header `call_count`: "over a rolling one hour period" | No window is built: only the wait Meta names |
| The signature of a notice | "webhooks start", for all objects: "We sign all Event Notification payloads … X-Hub-Signature-256"; `P/webhooks/setup` the same | the pages of the Page's webhooks (F5) do not speak of it | The same check for both: silence is no other rule, and the general page covers every object |
| **Tasks for a post on a Page** | F2 (`feed`, Publishing), F3 (`photos`), F4 (Reels) and "pages start": `CREATE_CONTENT` | F1: "must be able to perform the `CREATE_CONTENT`, `MANAGE`, and `MODERATE` tasks", with `pages_manage_engagement` and `pages_read_user_engagement` besides; "manage pages" writes "and/or" | `CREATE_CONTENT`, here not the stricter: each request's own page asks for it alone, F1 covers changing and deleting too, and all three would shut out an editor who may post. If F1 is right, we expect Meta to refuse the post (code 10 or 200 to 299, `no_right`), so nothing would be public |
| **Id of an entry of `subscribed_apps`** | "messenger webhooks": `"id": "<APP_ID>"`, beside `subscribed_fields` | F5 guide: `"id": "{page-id}"`, without `subscribed_fields` | The app's id: the reference calls each entry an Application node, and the fuller sample names it. When our app is in no entry, one with the Page's own id may be ours: its fields count, and without any the answer is `unclear`, never "our app is not there" (TPO9S11). On the live list (`fb_fields_own`) |

## For the live check

What no page tells. `(live tool)`: `tools/posts/live-meta.mjs` asks it (TPO10S13), in this order. `(by hand)`: it needs a
person's token, the app dashboard, a second person, a look at the Page, or a day of waiting; or it would change what
another part of the app needs (`fb_fields_replace`: the tool never writes that list). Until a question is answered, the
careful value under "Pages that differ" or in the request's section holds. The codes Meta answers with are noted beside each answer.

- fb_text_longest: Does Meta take an unpublished Page post of 63,206 UTF-16 units and give the whole text back? (live tool)
- fb_text_over: Does Meta refuse an unpublished Page post of 63,207 UTF-16 units? (live tool)
- fb_mention_signs: Does an unpublished Page post with `@[<page id>]` in its text give these signs back unchanged in `message`? (live tool)
- fb_second_step: Does `POST /<post>` with `is_published=true` make a post public that was made with `published=false`? (live tool)
- fb_feed_unpublished: Does `/<page>/feed` list a post that was made with `published=false`? (live tool)
- fb_feed_fields: Does `/<page>/feed` answer our whole list of fields, with `application.id`, `from.id` (for our own post the id of the Page) and `attachments.data[].unshimmed_url`? (live tool)
- fb_feed_newest_first: Does `/<page>/feed` give the newest post first? (live tool)
- fb_post_id_page: At a Page of the new kind (`has_transitioned_to_new_page_experience`), does the id of a post begin with the Page's own id? (live tool)
- fb_photo_ai: Does `/<page>/photos` take `is_ai_generated=true` without an error? (live tool)
- fb_post_ai: Does `/<page>/feed` take `is_ai_generated=true` for a post with pictures without an error? (live tool)
- fb_edit_ai: Does `POST /<post>` with `is_ai_generated=true` answer `success` for a post with a picture? (live tool)
- fb_ai_shown: Does a picture post show Meta's mark for AI on the Page after one of the three requests before? (by hand)
- fb_ai_file: Does a picture whose file says `trainedAlgorithmicMedia` show Meta's mark for AI on the Page without any field? (by hand)
- fb_remove_ours: Does `DELETE /<post>` by our app answer `success` for a post our app made? (live tool)
- fb_remove_refused: When Meta refuses that delete, is the code 10 or one of 200 to 299? (live tool)
- fb_remove_twice: Is a second delete of the same Page post answered with 100/33? (live tool)
- fb_upload_address: Does the upload address of a Reel work exactly as Meta hands it out, without a version in it? (live tool)
- fb_reel_ready: Does an uploaded Reel that is not finished come to `video_status` `ready` or `upload_complete`? (live tool)
- fb_reel_draft: Can a Reel finished as `DRAFT` be finished again as `PUBLISHED`? (live tool)
- fb_reel_twice: Does a second finish as `PUBLISHED` of the same video leave only one Reel on the Page? (live tool)
- fb_reel_public: Does the status of a published Reel say `publishing_phase.publish_status` `published`? (live tool)
- fb_reel_post_id: Does the answer to the finish of a Reel hold a `post_id`? (live tool)
- fb_reel_address: Does `GET /<video>?fields=permalink_url` give the address of a published Reel? (live tool)
- fb_reel_edit: Does `POST /<video>` with `description` change the text of a published Reel? (live tool)
- fb_reel_remove: Does `DELETE /<video>` remove a published Reel? (live tool)
- fb_upload_kept: Can a Reel whose upload is 24 hours old still be finished? (by hand)
- fb_upload_proof: Is an upload to `rupload.facebook.com` taken without a proof when the app demands a proof of the secret ("Require App Secret")? (by hand)
- ig_page_token: Do all requests for Instagram work with the token of the Page? (live tool)
- ig_limit_fifty: Does `content_publishing_limit` name a `quota_total` of 50? (live tool)
- ig_ready_not_published: Does a container that is finished and was never published answer `FINISHED`, not `PUBLISHED`? (live tool)
- ig_status_error: Does a container with the state `ERROR` give digits alone, one of the subcodes of the error page, in `status`? (live tool)
- ig_publish_running: Does a container answer `IN_PROGRESS`, not `FINISHED`, while its `media_publish` still runs? (live tool)
- ig_publish_twice: Is a second `media_publish` of the same container refused, with only one post on the account? (live tool)
- ig_published_kept: Does the container of a published post still answer `PUBLISHED` after 25 hours, not `EXPIRED`? (by hand)
- ig_media_fields: Does `/<ig>/media` take `fields`, `limit` and `after` and answer `caption`, `permalink` and `timestamp`? (live tool)
- ig_media_newest_first: Does `/<ig>/media` give the newest post first? (live tool)
- ig_media_time: Is `timestamp` in `/<ig>/media` the moment of `media_publish`, not the moment its container was made? (live tool)
- ig_remove_twice: Is a second delete of the same Instagram post answered with 100/33? (live tool)
- fb_comments_fields: Does `/<post>/comments` answer `message`, `created_time`, `from` and, below a comment, `parent`, with `limit` and `after`? (live tool)
- fb_comments_order: Does `/<post>/comments` take `order=reverse_chronological` and give the newest first? (live tool)
- fb_comment_one: Does `GET /<comment>` answer `message`, `created_time` and `from`? (live tool)
- fb_comment_post: Is the first number of a comment's id the second number of its post's id? (live tool)
- fb_comment_hidden: Does `GET /<comment>` with `fields=is_hidden` say whether a comment is hidden? (live tool)
- fb_comment_object: Does `GET /<comment>` with `fields=object` name the post the comment belongs to? (live tool)
- fb_comment_answer: Does an answer made with `POST /<comment>/comments` stand under that comment? (live tool)
- fb_comment_own: Does `GET /<comment>` name the Page's own id in `from` for an answer the Page wrote? (live tool)
- fb_answer_second: Does an answer made with `POST /<answer>/comments` stand under that answer, not under the first comment? (live tool)
- fb_answer_mention: Does an answer with `@[<page id>]` in its text give these signs back unchanged in `message`? (live tool)
- fb_comment_stranger: Does Meta name `from` for a comment of a person who has nothing to do with the app? (by hand)
- ig_comments_fields: Does `/<media>/comments` take our `fields`, `limit` and `after` and answer them? (live tool)
- ig_replies_fields: Does `/<comment>/replies` take our `fields`, `limit` and `after` and answer them? (live tool)
- ig_replies_newest_first: Does `/<comment>/replies` give the newest answer first? (live tool)
- ig_comment_own: Does `GET /<comment>` tell the account's own answer by `user`, or by the account's own id in `from`? (live tool)
- fb_notice_comment: Does the notice of a new comment on a Page post hold `comment_id`, `post_id`, `from`, `message` and `created_time`? (by hand)
- fb_notice_parent: Is `parent_id` in the notice of a comment directly on a post the id of the post? (by hand)
- fb_notice_verbs: Do changing, removing, hiding and showing a comment each send a notice with one of the verbs `edited`, `remove`, `hide` and `unhide`? (by hand)
- fb_notice_own: Does the notice of a comment the Page itself wrote name the entry's id in `from.id`, also at a Page of the new kind? (by hand)
- ig_notice_page: Do notices of Instagram comments come when `comments` is chosen in the app dashboard and the Page has our app with Facebook's fields alone? (by hand)
- fb_fields_own: Does `GET /<page>/subscribed_apps` answer an entry whose `id` is our app's id, with `subscribed_fields`? (live tool)
- fb_fields_replace: Does `POST /<page>/subscribed_apps` replace the list of `subscribed_fields` instead of adding to it? (by hand)
- accounts_fields: Does `/me/accounts` with a person's token answer our list of fields, the joined Instagram account included? (by hand)
- accounts_limit: Does `/me/accounts` take `limit=100` and give the rest by `after`? (by hand)
- accounts_tasks: Does a Page of the new kind answer `tasks` with `CREATE_CONTENT` or one of the `PROFILE_PLUS_…` names? (by hand)
- fb_page_one: Does `GET /<page>` with `fields=id` and the Page's token answer the Page's own id? (live tool)
- fb_role_lost: Does a call with the Page's token answer the subcode 492, beside code 190 or 102, once its person has lost the role on that Page? (by hand)
- fb_role_others: Does the same sign-in still work for the person's other Pages then? (by hand)
- granted_me: Does `/me/permissions` with a person's token answer `permission` and `status` for each permission asked for? (by hand)
- fb_figures_value: Does `/<post>/insights` answer each metric at `data[].values[0].value`, with a `data[].id` that begins with the id of the post? (live tool)
- fb_figures_empty: Does a post without figures yet answer an empty `data`, neither 0 nor an error? (live tool)
- fb_reel_plays: Does `/<video>/video_insights` still serve `fb_reels_total_plays`, at `data[].values[0].value`? (live tool)
- fb_reel_plays_first: Does `/<video>/video_insights` still serve `blue_reels_play_count`? (live tool)
- fb_reel_reached: Does `/<video>/video_insights` still serve `post_impressions_unique`? (live tool)
- fb_reel_as_post: Does `/<post>/insights` serve our three post metrics for the `post_id` of a Reel? (live tool)
