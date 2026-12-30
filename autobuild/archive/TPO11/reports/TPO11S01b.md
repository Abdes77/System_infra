STATUS: DONE

TPO11S01b: `docs/research/posting-linkedin.md` now has `## Errors`, `## Pages that differ`, `## For the live check`,
`### accounts.facts` (the 30th request) and a line `- Live check:` in each of the 10 sections with `Confirmed: no`. Three lines
at the end of `docs/DECISIONS.md`. No code.

## Done when

- **The gate's commands exit 0** (run after the last change):
  - `node autobuild/steps/tpo11-checks.mjs judged` -> `tpo11 judged : ok`, exit 0
  - `node tools/verify.mjs --only check` -> `check ok: ...`, `verify: ok in 88.0 s`, exit 0
  - No full `pnpm verify`: the brief excludes it.
- **Every class has its reason**: 60 rows in "The table", each with page, day and reason; 14 x 10 cells "The same by request"; 3 rows
  for entries of a batch. A script of mine (scratch folder, not in the repository) found every quotation of "Errors" and "Pages that
  differ" in the fetched pages, but for our own words, and every cell of the second table equal to its row in the first.
- **Rows where the page and `TPO11S03.md` differ** (also in the page, "Where a page speaks against the table of TPO11S03"):
  1. `412`, `414`: `unclear`, there `refused`. 414 stands on no fetched page; 412 only on the page for advertising addresses.
  2. `422/picture_upload`, `422/part_upload`: `refused`, `media`, there `unclear`. `vector` names 422 "(e.g., invalid image/video)" in the
     same table as 413 and 415.
  3. `400/NOT_FOUND` to `file_state`: `not_found`, `upload_gone`, there `refused`, `invalid`. `images` tells a missing picture by 400.
  4. Readable also needs `message` as a string; there `status` alone.
  5. LinkedIn's names count from `code`, else as a whole word in `message`: `posts`, `images`, `videos`, `vector` print them in the column
     "Error Message", and the samples of `images` and `videos` have no `code`. TPO11S03 does not say where they stand.
  6. `401/author_access`: matched by "have author access", there "doesn't have author access" (its apostrophe may be another sign).
  7. `404/comments` has the class `empty` here and `unclear` there: the same behaviour, for `classify` stays `unclear` and the reader
     makes the empty list.
- **`For TPO9:`** below.

## For TPO9:

Values of `packages/posts/src/rules/linkedin.json` that a page contradicts or completes:

- `linkTitle.max` is null: `article`: "The length must be less than 400 characters." That is 399.
- `pictures.altMax` 4086: right for one picture and several (`images`, `multiimage`: "Maximum length is 4,086 characters"); for the
  thumbnail of an article `article` says "less than 4,086", so 4085 there. Its source entry names `posts-api`, which does not hold the
  number; it stands on `images-api` and `multiimage-post-api`.
- `pictures.max` 10, note "the page says several": `multiimage` says "minimum of 2 images and maximum of 20 images". 10 may stay as our own
  limit; note and page need the correction.
- `pictures.formats` `["jpeg"]`: `images` allows "JPG, GIF, and PNG formats". Stricter, no conflict.
- `video.bytes` is null: `videos` says "File size: Between 75kb and 500MB." and elsewhere "Maximum allowed Videos size is 5GB."; the
  stricter value is 500 MB. The file has no member for the least size (75 kB).
- `commentNameHours` 24: L11 allows "24 Hour Caching"; `profile` says "You may never store data returned from the Profile API for members
  other than the authenticated member." Whether that forbids a cache is not said; the strict value would be not to keep names.
- `planAhead` false has a source with `confirmed: true` and no note. The API terms forbid to "automate posting"; no page speaks of
  planning ahead. Design 3.2 calls it "the careful choice, not a rule we found": it should be `confirmed: false` with that note.
- `figures`, `reached`: the samples for single posts leave out `uniqueImpressionsCount`, so it can be unknown for every post.
- `text.count`: still open whether escaping signs count (question `escapes_not_counted`).
- Compared and in agreement: `text.max`, `linkTitle.required`, `pictures.maxPixels`, `pictures.by`, `video.formats`, `secondsFrom`,
  `secondsTo`, `parts.most`, `edit`, `remove`, `commentTextHours`, `figureDays`, `perDay` (no page names a number).

## Notes for later steps

- TPO11S02b, TPO11S03, TPO11S12a: made-up errors need `message` as well as `status`; a body with `status` alone is one of the unreadable ones.
- TPO11S11: 57 questions, 42 for the live tool, in the order of the page. An application in development has 100 calls a day for a member;
  the run should answer several questions with one post (the hashtag questions, `text_as_sent` and `link_unshortened` fit into one).
- TPO11S07: `share_view_address` is the question for the address of a `share`.

## Review of my own (as the brief asks)

- Pages fetched again on 2026-12-25, 18 of them, each byte for byte the copy the review of TPO11S01a left: `errors`, `limits`,
  `marketing-errors`, `posts`, `schema`, `little`, `multiimage`, `article`, `images`, `videos`, `vector`, `ugc`, `comments`, `actions`, `lookup`,
  `acl`, `notices`, `stats`. Of `errors` and `limits` I read the whole; of the others the tables of errors and the passages that are
  quoted. `profile` was read in the copy of the same day; `protocol`, L11 and L8 through the research page and the script.
- Rows compared: all 60 of the table with the words of the page, and every cell of the table of `TPO11S03.md`.
- `later` stands once (429): "blocked", "throttled"; for the rare 429 of "infrastructure protection" no page says that nothing was done, and
  there `wire.ts` decides. `not_found` stands only for questions and for uploads, which nobody sees.
- `refused` at the sending of a post: the 400 family, 401 "unauthorized to create", 403, 405, 411, 426. None leaves room for a post
  that stands there by the page's words; 404, 409, 412, 413, 414, 415 and 422 are `unclear`.
- No `Confirmed: no` is without its questions (10 of 10; `judged` holds it).

Deviations:

- "The words of the page that nothing was done" are not literal for `not_found` of an upload: the page says that the address has expired. It
  stands because an upload is no post, so beginning anew doubles nothing; the reason in the row says so.
- "What an expired address answers" became three questions by hand (a part, whether its body is readable, a picture), the rights of a
  content administrator five (comments as well).
- Questions beyond the brief's list: readable errors, the member `code`, the upload of a picture, the list of notices, the answers below
  a comment, the address of a `share`.
- Rule 14: nothing generic in this step.

Skipped: none. The live questions are for TPO11S11; nothing was sent to LinkedIn's interface.
