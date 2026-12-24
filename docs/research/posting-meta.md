# What posting on Facebook and Instagram sends to Meta and what comes back

Track TPO10, step TPO10S01a. What Meta's pages say, for version v27.0. Error codes, contradictions judged and the
list for the live check are added by TPO10S01b.

How to read it:

- **Confirmed: yes** means the pages named show the path, the fields and the shape of the answer. A request or an
  answer put together from several pieces, or not shown, is **no**, and `Not confirmed` says what.
- Text in quotes is the page's own words. Where two pages disagree, both are quoted and neither is chosen.
- All ids, names and texts in the examples are invented.
- Each fetched page is in `.tmp/meta-posting/` (git-ignored, gone with the container).
- `D` is `https://developers.facebook.com`, `P` is `D/documentation/instagram-platform`, `Q` is
  `P/instagram-graph-api/reference`.
- `access_token` stands in many of Meta's examples; the package never writes it.
- Nothing here comes from Meta's SDK, and no request was sent to Meta.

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
  - Never ask for `access_token`: a Page node can give the Page's token.
- Answer: put together from the edge's and the nodes' fields: `{"data":[{"id":"3001","name":"Example Plumbing","username":"exampleplumbing","tasks":["CREATE_CONTENT","MODERATE"],"instagram_business_account":{"id":"17841400000000001","username":"example.plumbing","name":"Example Plumbing"}}],"paging":{"cursors":{"before":"QQ","after":"Qg"}}}`
- Must be there: `data`, `data[].id`, `data[].name`
- Page: https://developers.facebook.com/docs/graph-api/reference/user/accounts , https://developers.facebook.com/docs/graph-api/reference/page , https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user.md , https://developers.facebook.com/documentation/pages-api/overview.md
- Read: 2026-12-24
- Confirmed: no
- Not confirmed: the field list with the expansion; `limit` and its maximum; the shape of the answer; which tasks a Page of the new kind answers.

### granted

- Method and path: `GET /me/permissions` (the page shows `GET /v27.0/{user-id}/permissions`)
- Fields:
  - no fields asked. Parameters of the edge: `permission` "Permission name", `status` `enum{granted, declined, expired}` "Permission status".
  - Permission node: `permission` string "Name of the permission" (default), `status` enum "Permission status" (default).
- Answer: put together: `{"data":[{"permission":"pages_show_list","status":"granted"},{"permission":"pages_manage_posts","status":"declined"}],"paging":{}}`. The page's own words: `data` "A list of Permission nodes.", `paging`.
- Must be there: `data`, `data[].permission`, `data[].status`
- Page: https://developers.facebook.com/docs/graph-api/reference/user/permissions , https://developers.facebook.com/docs/graph-api/reference/permission
- Read: 2026-12-24
- Confirmed: no
- Not confirmed: the path with `me`; a sample answer.

### facts

The read of the day's limit; `ig.limit` is the same request.

- Method and path: `GET /<IG_USER_ID>/content_publishing_limit`
- Fields:
  - `fields=config,quota_usage`. "If omitted, the quota_usage field will be returned by default."
  - `since`: "A Unix timestamp no older than 24 hours." "If the since parameter is omitted, this value will be the number of times the app user has published a container within the last 24 hours."
  - `config.quota_total`: "The maximum number of IG Containers the app user can publish within the quota_duration time period (currently 50)." `config.quota_duration` "(currently 86400 seconds, or 24 hours)".
  - Other pages: "Instagram accounts are limited to 100 API-published posts within a 24-hour moving period. Carousels count as a single post." and, lower on the same page (I1), "Accounts are limited to 50 published posts within a 24-hour period." I6: "can only publish 50 posts within a 24 hour moving period".
  - The page's example request asks `fields=quota_usage,rate_limit_settings`, a name its table does not have; its answer shows `config`, as the table does.
  - Token on this page: Facebook User access token (Facebook Login).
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
  - `message`: "The main body of the post. The message can contain mentions of Facebook Pages , @[page-id]". F2: "Either link or message must be supplied." No length on the pages.
  - `link`: "The URL of a link to attach to the post." "If the viewer or app cannot see the url of link , the post will fail."
  - `published`: default true; "Set to true to publish the post immediately (default) or false to publish later". `scheduled_publish_time`: F1 "between 10 minutes and 30 days from the time of the API request"; F2 "between 10 minutes and 75 days".
  - `attached_media`: not on F1 and not among the fields of F2. F6 lists it for changing a post, `list<Object>` with `media_fbid` numeric string. For a new post it is shown on F3: `attached_media[0]={"media_fbid":"1002088839996"}`, `attached_media[1]=…`; "you can publish a multi-photo post using the returned ids by using the /page-id/feed endpoint" (its sample writes `/me/feed`). F3: "When publishing to a page using the Graph API Explorer the media_fbid s must appear as an array in one Value box, [{"media_fbid":"photo_id"},{"media_fbid":"photo_id"}]".
  - Needs: a Page token of a person with `CREATE_CONTENT`; `pages_manage_posts`, `pages_read_engagement`, `pages_show_list`.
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

- Method and path: `GET /<IG_CONTAINER_ID>?fields=status_code`
- Fields:
  - `status_code`: `EXPIRED` "The container was not published within 24 hours and has expired."; `ERROR` "The container failed to complete the publishing process."; `FINISHED` "The container and its media object are ready to be published."; `IN_PROGRESS` "The container is still in the publishing process."; `PUBLISHED` "The container's media object has been published."
  - `status`: "If status_code is ERROR, this value will be an error subcode."
  - How often: "We recommend querying a container's status once per minute, for no more than 5 minutes."
- Answer: `{"status_code":"FINISHED","id":"17889455560000002"}`
- Must be there: `status_code`
- Page: https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-container.md , https://developers.facebook.com/documentation/instagram-platform/content-publishing.md
- Read: 2026-12-24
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
  - `fields=id,message,created_time,is_published,application{id},attachments{unshimmed_url,url}`, `limit=50`, `after`. The page's sample asks `?fields=is_published` only.
  - `message` "The status message in the post."; `created_time` "The time the post was initially published." (the table's type is `float`, both samples show a text such as `2019-05-17T16:24:04+0000`); `application` "Information about the app that published this post."; `attachments` "Any attachments that are associated with the story."; attachment `url` "URL of the attachment" (default), `unshimmed_url` "Unshimmed URL of the attachment".
  - `is_published`: "Indicates whether a scheduled post was published (applies to scheduled Page Post only, for users post and instantly published posts this value is always true ). Note that this value is always false for page posts created as part of the Ad Creation process."
  - Unpublished posts, the page says both: "Published and unpublished posts will be returned when querying the `/{page-id}/feed` endpoint. Use the 'is_published` field to return only published posts." and "Unpublished Page posts are treated the same as published Page posts except that they do not appear in /feed ." Also: "All posts (published and unpublished) will be pulled in the feed endpoint. The only difference is unpublished posts will not be listed in the physical feed."
  - Largest `limit`: "You can only read a maximum of 100 feed posts with the limit field. If you try to read more than that you will get an error message to not exceed 100." "The API will return approximately 600 ranked, published posts per year." "If a Post has expired, you will no longer be able to view the content". Reels: "To get a list of Reels published to your Page, use the Page VideoReels edge".
  - Needs (F2): a person with `CREATE_CONTENT`, `MANAGE` or `MODERATE`; `pages_read_engagement`, `pages_read_user_content`.
- Answer: F1's sample with the other fields put in: `{"data":[{"id":"3001_9001","message":"Open on Saturday.","created_time":"2026-12-24T09:00:00+0000","is_published":true,"application":{"id":"5001"},"attachments":{"data":[{"url":"https://example.com/l/abc","unshimmed_url":"https://example.com/l/abc"}]}}],"paging":{"cursors":{"before":"QQ","after":"Qg"}}}`
- Must be there: `data`, `data.0.id`
- Page: https://developers.facebook.com/docs/graph-api/reference/page/feed , https://developers.facebook.com/documentation/pages-api/posts.md , https://developers.facebook.com/docs/graph-api/reference/story-attachment
- Read: 2026-12-24
- Confirmed: no
- Not confirmed: the field list with the two expansions; the shape of `application` and `attachments` in the answer; whether the list is newest first.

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

- Method and path: `GET /<IG_CONTAINER_ID>?fields=status_code`
- Fields:
  - as under `ig.status`.
- Answer: `{"status_code":"PUBLISHED","id":"17889455560000002"}` (the page's sample shape with another listed value)
- Must be there: `status_code`
- Page: https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-container.md
- Read: 2026-12-24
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
- Not confirmed: `fields`, `limit` and `after` on this edge; the order of the list; the shape with fields.

### fb.edit

- Method and path: `POST /<page_post_id>`
- Fields:
  - `message` "Supports Emoji".
  - `is_ai_generated` boolean, optional, since v27.0: "Set is_ai_generated to true to add the disclosure or false to clear it. If the parameter is omitted, the post's existing disclosure value is preserved." (v27 changelog). F6 also lists `is_published` boolean and `attached_media`, without a word on what they do.
  - "An app can only update a Page post if the post was made using that app."
  - "This endpoint does not return Reels." (F6). No page read shows changing a Reel's text by `description`.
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
  - Delivery, from the setup page of the Instagram webhooks (same Webhooks product): header `X-Hub-Signature-256` "preceded with sha256=", a SHA256 signature "using the payload and your app's App Secret"; answer "200 OK"; "a maximum of 1000 updates"; retries "over the next 36 hours", dropped after; `entry[].time` "when the Event Notification was sent (not when the change that triggered the notification occurred)". Check of the address: `GET` with `hub.mode=subscribe`, `hub.challenge`, `hub.verify_token`.
- Answer: the guide's sample shape (a post) with the listed comment fields put in (the sample wraps it in a list): `{"object":"page","entry":[{"id":"3001","time":1798102802,"changes":[{"field":"feed","value":{"from":{"id":"6001","name":"Example Person"},"item":"comment","verb":"add","post_id":"3001_9001","comment_id":"9001_9101","parent_id":"3001_9001","created_time":1798102800,"message":"Are you open on Sunday?"}}]}]}`
- Must be there: `entry.0.id`, `entry.0.changes.0.value.comment_id`
- Page: https://developers.facebook.com/docs/graph-api/webhooks/reference/page , https://developers.facebook.com/documentation/pages-api/webhooks-for-pages.md , https://developers.facebook.com/documentation/instagram-platform/webhooks/setup.md , https://developers.facebook.com/docs/graph-api/reference/page/subscribed_apps
- Read: 2026-12-24
- Confirmed: no
- Not confirmed: a sample notification of a comment; what `parent_id` is for a comment directly on the post; which verbs come for comments; whether the signature header is the same for Pages (only the Instagram page read says so).

### ig.notice

- Method and path: Meta `POST`s to our address; object `instagram`, field `comments`
- Fields:
  - Two forms. Business Login for Instagram: `entry[].id`, `entry[].time`, and `field` with `value` beside them (no `changes`): `value.id`, `value.from.{id,username}`, `value.text`, `value.media.{id,media_product_type}`. Facebook Login for Business: `entry[].changes[]` with `value.from.{id,username}`, `value.comment_id`, `value.parent_id` ("included if the comment was made on a comment"), `value.text` ("included if comment included text"), `value.media.{id,ad_id,ad_title,original_media_id,media_product_type}`.
  - `media.media_product_type` in the second form: "Product ID, included if the comment was on a specific product in an ad"; in the first form it is where the media was located, and on I3 one of `AD`, `FEED`, `STORY`, `REELS`. `ad_id`, `ad_title`, `original_media_id` "included if the comment was on an ad post".
  - `from.id` "Instagram-scoped ID of the Instagram user who made the comment".
  - Neither form has a time of the comment (`entry.time` is "Time Meta sent the notification") nor a word on whether the account that is notified wrote it.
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
  - `order`: the page lists it as a field of the **summary** answer (`enum { chronological, reverse_chronological }` "Order in which comments were returned."), not as a parameter. Its text also says: "set the filter parameter to stream or use the order field."
  - The comment reference lists the fields `id`, `can_comment`, `can_reply_privately`, `comment_count`, `is_private`, `like_count`, `live_broadcast_timestamp`, `parent`, `private_reply_conversation`, `user_likes`. It does **not** list `message`, `from`, `created_time` or `is_hidden`, and **none of its fields names the post**. `message`, `from`, `created_time` show in the guide's sample answer.
  - "For the following nodes, the /comments endpoint returns empty data if you read it with a User access token : Album Photo Post Video". "To access the comment IDs for a Page post you must be able to perform the MODERATE task". Largest `limit`: none named.
  - Needs (guide): a Page token; `pages_manage_engagement`, `pages_read_engagement`, `pages_read_user_engagement`; the tasks `MODERATE` and `CREATE_CONTENT`.
- Answer: `{"data":[{"created_time":"2026-12-24T09:05:00+0000","from":{"name":"Example Person","id":"6001"},"message":"Are you open on Sunday?","id":"9001_9101"}],"paging":{"cursors":{"before":"QQ","after":"Qg"}}}`
- Must be there: `data`, `data.0.id`, `data.0.created_time`
- Page: https://developers.facebook.com/docs/graph-api/reference/object/comments , https://developers.facebook.com/documentation/pages-api/comments-mentions.md , https://developers.facebook.com/docs/graph-api/reference/comment
- Read: 2026-12-24
- Confirmed: no
- Not confirmed: `order` as a parameter; `parent{id}`; the full field list; `limit` and `after` on this edge; `from` for another person's comment.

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
  - `is_hidden` boolean: "Is this comment hidden? Only applicable to Page comments".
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
- Answer: the guide's sample with `subscribed_fields` put in (its sample has `category`, `link`, `name`, `id` and writes the id as `{page-id}`): `{"data":[{"name":"Example App","id":"5001","subscribed_fields":["feed"]}]}`
- Must be there: `data`
- Page: https://developers.facebook.com/docs/graph-api/reference/page/subscribed_apps , https://developers.facebook.com/documentation/pages-api/webhooks-for-pages.md
- Read: 2026-12-24
- Confirmed: no
- Not confirmed: a sample answer with `subscribed_fields`; that `id` of an entry is the app's id.

### fb.fields.write

- Method and path: `POST /<page-id>/subscribed_apps`
- Fields:
  - `subscribed_fields` `array<enum {feed, mention, …}>` "Page Webhooks fields that you want to subscribe", required. The samples give one name (`leadgen`, `feed`); the webhooks setup page says "Separate field names with commas."
  - "It is possible to subscribe to more fields at the page level than the app level. However, only fields with subscriptions at both the page and app levels will get Webhooks."
  - No page read says whether the call replaces the list or adds to it.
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
- Answer: put together from InsightsResult (`name`, `period`, `values` "list<InsightsValue>", `title`, `description`, `id`): `{"data":[{"name":"post_media_view","period":"lifetime","values":[{"value":13}],"title":"Views","description":"Text","id":"3001_9001/insights/post_media_view/lifetime"}],"paging":{}}`
- Must be there: `data`
- Page: https://developers.facebook.com/docs/graph-api/reference/insights , https://developers.facebook.com/docs/graph-api/reference/page-post/insights , https://developers.facebook.com/docs/graph-api/reference/insights-result
- Read: 2026-12-24
- Confirmed: no
- Not confirmed: a sample answer (the shape of `values[]`); what an empty `data` means here.

### fb.figures.reel

- Method and path: `GET /<video-id>/video_insights`
- Fields:
  - `metric` "A list of available metrics", `period`; Reels metrics, all `lifetime`: `blue_reels_play_count` ("The number of times your reel starts to play after an impression is already counted. ... This metric excludes replays."), `fb_reels_replay_count`, `fb_reels_total_plays` ("... includes replays."), `post_impressions_unique` ("The number of people who saw your reel at least once ... This metric is estimated."), `post_video_avg_time_watched`, `post_video_followers`, `post_video_likes_by_reaction_type`, `post_video_retention_graph`, `post_video_social_actions`, `post_video_view_time`.
  - Still served: the video insights page carries no mark of an end on any of these. The v25 announcement lists `{video-id}/video_insights/post_impressions_unique` among the "Video Impressions" metrics to be "deprecated in June 2026 for all API versions". The v27 changelog (November 2026) says it has happened: "3-second video viewers and video Reach, which were deprecated with Graph API v26.0 after being announced with v25.0"; it does not name the metric itself, and the v26 changelog does not mention it. It ends `total_video_consumption_rate` for all versions. Neither the v25 list, the v27 changelog nor the deprecated-metrics page names `fb_reels_total_plays` or `blue_reels_play_count`.
  - "Data is only available for the past 2 years." Needs `pages_manage_engagement`, `read_insights`, a Page token of a person with `ANALYZE`.
- Answer: put together: `{"data":[{"name":"fb_reels_total_plays","period":"lifetime","values":[{"value":13}],"title":"Plays","description":"Text","id":"8001/video_insights/fb_reels_total_plays/lifetime"}],"paging":{}}`
- Must be there: `data`
- Page: https://developers.facebook.com/docs/graph-api/reference/video/video_insights , https://developers.facebook.com/blog/post/2026/02/18/introducing-graph-api-v25-and-marketing-api-v25/ , https://developers.facebook.com/documentation/development/graph-api/changelog/version27.0 , https://developers.facebook.com/docs/platforminsights/page/deprecated-metrics
- Read: 2026-12-24
- Confirmed: no
- Not confirmed: a sample answer; whether `fb_reels_total_plays` and `blue_reels_play_count` are served today; that `post_impressions_unique` is refused now, as the announcements say.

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
