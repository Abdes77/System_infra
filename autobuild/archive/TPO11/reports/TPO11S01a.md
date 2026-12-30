STATUS: DONE

TPO11S01a: `docs/research/posting-linkedin.md` written (pages read, terms L8 to L12 and Profile API, common to every
request, error texts per page without class, subscription to notices, 29 request sections).

## Done when

- The gate's commands exit 0:
  - `node autobuild/steps/tpo11-checks.mjs facts` -> `tpo11 facts : ok`
  - `node tools/verify.mjs --only check` -> `check ok: ...`, `verify: ok` (no full verify, as the brief says).
- Every page above was opened on the day written (2026-12-24, with `tpo11-checks.mjs page`), or is named with what
  happened: all returned status 200, except `community-management/shares/article-ads-api`, status 404 (row
  `article-old` in "Pages read"; the article facts come from `article-ads-integrations`).
- The report lists what differs from "Look for these by name": below. Everything not listed stands on the page as the
  brief has it.

## What differs from "Look for these by name", or goes beyond it

- `posts-api`: the view address is shown only as `.../feed/update/urn:li:ugcPost:<id>/`, not for a share or a general `<urn>`.
- States: besides the two names of the schema, the note at "Get Posts" says `PROCESSING` and the `ugc` page also
  `DELETED`; the schema page writes `PUBLISHED_FAILED` once (`reviewStatus`).
- `little`: the JSON sample writes `{hashtag|\\#|MyTestTag}` (in the string `{hashtag|\#|MyTestTag}`), the table
  `{hashtag\|#\|mytag}`, the grammar `'{hashtag|' ( # | ＃) '|' Text}'`.
- `videos-api`: no sample shows the last byte of a shorter last part (the sample asks for 1,055,736 bytes and shows
  `lastByte` 4194303); `split -b 4194303` against ranges of 4,194,304 bytes; size "Between 75kb and 500MB" against
  "Maximum allowed Videos size is 5GB". The sentence "no token on the video upload" stands on `vector-asset-api` only.
  `etag`: the header sample has no marks, the field table writes `ETag: "..."`.
- `images-api`: the page itself shows neither PUT, token nor 201; they stand on `vector-asset-api` for an upload address
  of the older Assets API, so `image.upload` is `Confirmed: no`. A batch keys `results` by the unencoded URN.
- `comments`: the 404 sentence says "a request to fetch comments or shares". No status is named for a new comment.
  The page's words "not a reliable identifier" are about `x-resourceidentity-urn` of an edit, not about `x-restli-id`
  of a new comment (the brief TPO11S09 reads them as "the headers"). The batch address is written two ways. The comment
  roles are `ADMINISTRATOR`, `DIRECT_SPONSORED_CONTENT_POSTER`, `RECRUITING_POSTER` (read:
  no `RECRUITING_POSTER`); `CONTENT_ADMIN` is not among them.
- Notices: the decorated comment `entity` writes `urn:li:comment:(urn:li:activity:..., 12345)`, `generatedActivity`
  `urn:li:comment:(activity:..., 12345)`. The key's `user` is written `urn:li:user:` in one sample and `urn:li:person:`
  elsewhere; some rows of the finder's sample say `member` for `user`.
- `share-statistics`: the time-bound sample writes `uniqueImpressionsCounts` once; the per-post samples leave out
  `uniqueImpressionsCount`.
- L8 also says: a detected "use of an automation tool" may limit the visibility of posts.

## Deviations

- "Pages read" counts `community-management-overview` etc. by short names of the file; the address column holds the full
  URL (which contains the form without `https://`).
- In quotations the HTML entities the fetch leaves (`&rsquo;`, `&hellip;`, `&ndash;`) stand as their characters
  (`docs/DECISIONS.md`, TPO11S01a).
- Error tables are copied cell by cell from the fetched text; the integration requirements' CM rules are summarised in
  one short paragraph below their quoted first sentence.
- Rule 14: nothing generic in this step.

## Skipped

None (no live check in this step; the list for it is TPO11S01b).
