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
- If the research names another host for videos than `graph.facebook.com`, that host is added to `HOSTS` and the report
  says so: TADF2's policy of the gate depends on it.

## Tags

- `ad-one-each:` two headlines, texts, descriptions, images or videos throw; no headline or text throws; no description sends one space
- `ad-throws:` `paths`, `longHeadlines`, `logos` or `productIds` in use, a video without a still, a name without the marker
- `ad-lead-form:` link `https://fb.me/` and only the allowed buttons
- `ad-call:` a phone gives `CALL_NOW` with `tel:`; without the Page it throws
- `ad-no-changes:` every switch of the table is sent as opted out, `product_extensions` among them
- `media-limit:` a body over 6,291,456 bytes throws, one just under passes and sets `maxRequestBytes`; `bytes` null throws
- `media-hash:` the `hash` of the answer is the id, whatever key Meta uses; without a hash `unknown`
- `video-state:` ready, error and everything else
- `ad-no-id:` a 200 without an id is `unknown`, `unknown`

## Done when

- `node autobuild/steps/tadf-checks.mjs cases s07`, `node autobuild/steps/tadf-checks.mjs open s07` and `node autobuild/steps/tadf-checks.mjs fixtures all` pass: createAd, uploadImage, uploadVideo, videoState are built and all their fixtures pass
- the report has an accepted `Verify:` line and the lines `Rule 14:`, `Copied files:`, `Fixture corrections:`, `Shared ground changed:`

## Out of scope

- Instagram accounts (track TADF2); Dynamic Creative, carousels.

## For the reviewer

- Is every text, link and picture of the input in the request exactly once and unchanged, and nothing else?
- Compare the list of switches with the page once more: one that is missing changes what people see.
