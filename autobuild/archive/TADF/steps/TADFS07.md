# TADFS07 · Ad and media

## Outcome

The wire writes one ad with its creative in one request, uploads images as bytes and videos by link, and reads a video's
state. What people see is exactly the text and picture that was checked: Meta's own changes are switched off by name.

## Read

- autobuild/steps/TADF-common.md (all of it)
- `node autobuild/steps/tadf-checks.mjs show 719 720 createAd uploadImage uploadVideo videoState Tables "Open points"`
- packages/ads-wire-meta/src/wire.ts (the types of these operations); the exported signatures of src/{request,errors,money,time,json,tables}.ts
- test/fixtures/ of createAd, uploadImage, uploadVideo, videoState

## Owns

- src/{ad,media}.ts and their tests
- src/registry.ts (own entries), test/conformance/open.json (own names leave `code`), test/fixtures/ (own operations: adding, correcting by the common file's section 4)
- test/conformance.test.ts, test/conformance/{run,context}.ts: only to repair a mistake in the runner; the report says which

## Do not change

- `src/wire.ts`, `autobuild/steps/tadf-checks.mjs`, every other package

## Rules

Rule 14: no search (the fixed line of the common file).

- The switched-off changes are the list in the research's `## Tables`; a comment names page and day.
- Base64 without `node:` modules; a 4.7 MB image must not overflow the call stack.
- Groups 1 (25 names) and 2 (19) are sent as `OPT_OUT`, group 3 is not. Outside that list, on the creative:
  `contextual_multi_ads` `{"enroll_status":"OPT_OUT"}` and `destination_spec`
  `{"destination_type":"WEBSITE_AND_SHOP_OPT_OUT"}`. Music has a switch whose form no page shows: not sent.
- createAd sends `requestId` as `repeatKey`. The host for videos is `graph.facebook.com`, as for all.
- A call ad: `link_data.link` is `finalUrl`, the button's link is `tel:`. In every other ad both links are equal.
- The answer to an uploaded video is read by `id`, else `video_id`.

## Tags

- `ad-one-each:` two headlines, texts, descriptions, images or videos throw; no headline or text throws; no description sends one space
- `ad-throws:` `paths`, `longHeadlines`, `logos` or `productIds` in use, a video without a still, a name without the marker
- `ad-lead-form:` link `https://fb.me/` and only the allowed buttons
- `ad-call:` a phone gives `CALL_NOW` with `tel:`; without the Page it throws
- `ad-no-changes:` all 44 switches are sent as opted out, `product_extensions` among them, and so are the shop and the ads of other advertisers; nothing of group 3, no `asset_feed_spec`
- `ad-repeat-key:` `requestId` is in the header; a bad one throws
- `media-limit:` a body over 6,291,456 bytes throws, one just under passes and sets `maxRequestBytes`; `bytes` null throws
- `media-hash:` the `hash` of the answer is the id, whatever key Meta uses; without a hash `unknown`
- `video-state:` ready; `error` and `expired` are failed; everything else is running
- `ad-no-id:` an ad without an id, and a video with neither `id` nor `video_id`, is `unknown`, `unknown`

## Done when

- `node autobuild/steps/tadf-checks.mjs cases s07`, `node autobuild/steps/tadf-checks.mjs open s07` and `node autobuild/steps/tadf-checks.mjs fixtures all` pass: createAd, uploadImage, uploadVideo, videoState are built and all their fixtures pass
- the report has the line `Verify: exit 0` and the lines `Rule 14:`, `Copied files:`, `Fixture corrections:`, `Shared ground changed:`

## Out of scope

- Instagram accounts (track TADF2); Dynamic Creative, carousels.

## For the reviewer

- Is every text, link and picture of the input in the request exactly once and unchanged, and nothing else?
- Compare the list of switches with the page once more: one that is missing changes what people see.
