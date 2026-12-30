# TPO11S01b: Facts: errors, contradictions, the live check

## Gate

`node autobuild/steps/tpo11-checks.mjs judged`, then `node tools/verify.mjs --only check`. No code, so no full verify.

## Outcome

`docs/research/posting-linkedin.md` is complete: every error with a class and a reason, every contradiction between pages with what is built, and the questions only a live check can answer. A wrong word here doubles or loses a post on a customer's page.

## Read

- `autobuild/steps/TPO11-COMMON.md`; `docs/research/posting-linkedin.md` as TPO11S01a left it
- `autobuild/steps/TPO11S03.md`, "The rules, in this order" (the classes the plan expects)
- `docs/design/part-58.md` lines 83 to 135 (3.1 to 3.5) and 196 to 229 (section 6); `packages/posts/src/wire.ts`, `WireErrorClass`; `packages/posts/src/rules/linkedin.json`
- `## Error texts` of the research page is your source. Open a page yourself only for a doubt: `S/api-guide/concepts/{error-handling,rate-limits}`, `M/error-responses`, `M/community-management/shares/{posts-api,ugc-post-api,images-api,videos-api,comments-api,network-update-social-actions}`

## Owns

`docs/research/posting-linkedin.md`; `docs/DECISIONS.md` (lines at its end).

## Do not change

Every other file.

## Form

- `### accounts.facts` under `## Requests`, behind `accounts.names`, with the lines of the other sections: one account asked for by its id (`facts` of `wire.ts`), `GET /rest/organizationsLookup?ids=List(<our number>)`. `Must be there`: `results.<number>.id`. `Confirmed: no`: no page shows how this address tells an organisation that is inactive or not there (the table of errors: 404, "Organization xxxx is inactive"; a batch of `organizations`: `statuses` 403 and an entry in `errors`). It is the 30th request; TPO11S01a had 29, and `judged` asks for it.
- `## Errors`: first the forms of an error's body the pages show (`{message, serviceErrorCode, status}`, `{message, status}`, one with `code`) and **from when a body counts as readable**. Then a table with the columns case, LinkedIn's meaning, class, code of ours, page, day, reason. A row for each of these first cells, written exactly so: `400`, `400/FIELD_LENGTH_TOO_LONG`, `400/MEDIA_ASSET_PROCESSING_FAILED`, `400/MEDIA_ASSET_WAITING_UPLOAD`, `400/EXPIRED_UPLOAD_URL`, `401`, `401/unauthorized`, `401/part_upload`, `403`, `404`, `404/post`, `404/remove`, `404/comments`, `404/answer`, `405`, `408`, `409`, `411`, `412`, `414`, `422`, `422/post`, `422/answer`, `426`, `429`, `500`, `503`, `504`; and one for every other code the pages name for our requests. The word behind the stroke is LinkedIn's code or the `About` of `TPO11S03.md`. One cell of each row is the class, one of `refused`, `later`, `sign_in`, `not_found`, `unclear` (or `empty` for a list without entries). Judge besides every cell of the table by status and `About` in `TPO11S03.md`. `later` and `not_found` only with the page's words that nothing was done. Where a page speaks against `TPO11S03.md`, say so under the table: TPO11S03 follows this page.
- `## Pages that differ`: what each page says and what is built. Among them: the states in the schema against `PROCESSING`; what an expired upload address answers; parts of 4,194,304 bytes against `split -b 4194303` in the sample; 500 MB against 5 GB; `CONTENT_ADMINISTRATOR` against `CONTENT_ADMIN`; `{hashtag|#|…}` against `{hashtag|\#|…}`; the duplicate that the older page of posts names (422, "Content is a duplicate of …") and the newer one does not; 409 with "Retry the request", which does not say that nothing was done; `ugcPosts[0]` beside a header of protocol 2.0.0; the states `PUBLISHED_EDITED`, `PROCESSING_FAILED` and `ARCHIVED` of the older page, which the newer schema leaves out; one page that lets names be cached for 24 hours (L11) and one that says "never store" (Profile API); `object` of a comment and of an answer (an `activity`, or the share or ugcPost); the roles for posts, videos and images (the images page names no content administrator); the `author` read back as `urn:li:company:` on one page; "doesn't support pagination" beside `paging.count`.
- `## For the live check`: one line for each question, exactly `- <key>: <a question that yes or no can answer, ending with "?"> (live tool)` or `(by hand)`; `<key>` is `^[a-z][a-z0-9_]*$` and stands once. Every `### <key>` with `Confirmed: no` gets the line `- Live check: <key>, <key>` that names its questions. At least: whether a hashtag may hold `_`, an accent and digits in the template, and whether escaped signs count towards the 3,000; whether the text comes back as it was sent once the templates of hashtags are taken back (the page returns a hashtag as a template), links unshortened; whether a picture must be `AVAILABLE` before the post; the form of `etag` and the last byte of the last part; what an expired address answers (`by hand`); a second post of the same words within ten minutes; the state of a post of each form right after 201 (one question a form); whether a deleted post answers 204 again and 404 to a look; the order and the paging of comments; 404 for a post without comments; how the notice writes a comment's URN (`by hand`); whether the URN of a comment under an `activity` answers `comments.one` (`live tool`: the tool gets one from its own comment); whether the notice names the share (`by hand`); whether an answer to a comment comes back with status 201; whether its body holds `commentUrn`; whether it takes an `activity` as `object`; an answer to an answer; whether `organizationsLookup` tells a number that belongs to no organisation by an entry with 404 in `errors` (`live tool`), and an inactive one too (`by hand`); names of persons, and of a person who hides them (`by hand`); `ugcPosts=List(…)`, both lists in one request, more than ten ids, and a post without any figure; the statistics of a post right after it; whether a content administrator can upload a picture, post, read notices and figures (`by hand`); whether a subscription to notices lives on and how it is renewed (`by hand`).

## Done when

- The gate's commands exit 0.
- Every class has its reason; the report lists each row where the page and `TPO11S03.md` differ.
- The report has `For TPO9:` with every value of `packages/posts/src/rules/linkedin.json` that a page contradicts or completes. Seen when this was planned: "less than 400 characters" for an article's title, where the file has `max` null; "less than 4,086" for an alternative text, where it has 4,086 (the article's thumbnail alone; one picture and several allow 4,086).

## Out of scope

Code; collecting requests again (correct a section only where you found it wrong, with page and day).

## Review

`TPO11-COMMON.md` section 5 is for code; here: open the error pages yourself and compare every row word by word. For each `later` and `not_found` ask: does the page really say that nothing was done? For each `refused` at the sending of a post: could the post stand there all the same? Then look for a `Confirmed: no` without its question. The report lists pages read and rows compared.
