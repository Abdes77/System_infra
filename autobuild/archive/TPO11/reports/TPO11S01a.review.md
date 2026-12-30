# Review of TPO11S01a

Changed: `docs/research/posting-linkedin.md`, and one line at the end of `docs/DECISIONS.md`. No frozen contract file and no
path under "Do not change" was touched. Section names below are those of the research page.

## Found and repaired

Serious (a later step or track would have built the wrong thing):

1. **L10 was garbled.** Its sentences stood out of order and without their headings. The rule that AI may not create or modify
   posts or comments from the content of people who are not our users (II.B, 4a) read like a use case, and one list item from
   II.A stood under it. Now quoted in the page's order: III, I, II.A (our users' content), II.B whole.
2. **L9 had lost its negation.** "Use the Content or the APIs to automate posting ..." stood without "you agree not to ... do the
   following:". Added that sentence, and the points on pre-filled content, purpose, mass messages, call limits, combining
   content, and deletion at a user's request.
3. **`comments.answer` was `Confirmed: yes` with an invented status 201.** No page names a status or shows the answer to a nested
   comment. Now `no`, with "Not confirmed" and "Careful behaviour"; line in `docs/DECISIONS.md`.
4. **`look.one`, `look.list`: a post's text does not always come back as sent.** The page sends `#coding` and reads
   `{hashtag|\#|coding}`. A search for a lost post by its text depends on this. Added.
5. **`comments.list`, `comments.one` left out what the `actions` page shows:** an answer with `paging` (`total` 1), and threads
   and `object` as `urn:li:ugcPost:`. The page said that no sample had `paging` and that samples name an activity. Also added:
   "An accurate key for a comment can always be constructed from the comment's object field ... and its ID", on which TPO11S09 rests.
6. **`comments.notice`: `decoratedSourcePost` was named but not described or shown.** It carries the `share` id, which TPO11S08
   needs. Also added: `text` is only in the sample, no member gives the comment's time, and three different events of the sample
   share one `notificationId`.

Medium:

7. Permissions: images and videos were put together with posts. For images the page asks for "ADMIN or DSC permissions" and names
   no content administrator; the videos page says both. Now listed apart.
8. `post.video`: the quotation given for `altText` was the one for `id`. Corrected.
9. `figures.ugc`: quoted the sentence about shares, and lacked the sentence that a missing UGC post counts as 0, on which its
   careful behaviour rests. `figures.shares`: the comma in `List(...)` is plain in one sample, `%2C` in the other.
10. `image.status`: the batch answer, which TPO11S05 uses, was only described. Sample added, and the `vector` page's sentence on
    posting before an image is processed.
11. `accounts.names`, `names.organizations`: the sample answered one of two ids, against its own "Must be there". Both now answer both.
12. Subscription: the answer to the challenge lacked status 200, `Content-Type` and lowercase hex.

Small: length of `altText` for one picture; ownership of pictures in `multiImage`; `post.article` and `post.picture` quoted another
page than the one they name; which video fields are empty; the end date of version 202601; our word "Allowed:" stood inside the
quotations of L11; L8 does show "Last updated: 3 months ago".

## Checked

- Pages: all 31 pages of the brief that still exist were fetched again on 25 December 2026. `article-ads-api` (404) was not. Read:
  the pages behind every key below, L8 to L12, `webhook-validation`, `profile-api`, the four concept pages, `versioning`,
  `community-management-overview`, the app review and the integration requirements. Of `ugc-post-api`,
  `network-update-social-actions`, `organization-lookup-api` and `error-responses` I read the parts used, not the whole.
- The 19 pages of which a copy of 24 December was still there are the same text, so the day written stays.
- By script: every block quotation, longer inline quotation and table cell was searched in the pages; what was not found was
  looked at by hand. The error tables of 10 pages, and the 88 coded rows of `error-responses`, were compared by status, code and
  text: none missing. "Last updated" of 29 pages agrees. Every JSON sample parses.
- Keys compared with their pages: `video.start`, `video.part`, `video.finish`, `video.status`, `image.upload`, `post.text`,
  `post.article`, `post.picture`, `post.pictures`, `post.video`, `look.list`, `comments.notice`, `figures.ugc`, and besides
  `accounts.list`, `accounts.names`, `image.start`, `image.status`, `look.one`, `edit`, `remove`, `notices.list`,
  `figures.shares`, `comments.list`, `comments.under`, `comments.one`, `comments.answer`, `names.people`.
- A `yes` the page does not carry: only `comments.answer`.

## For TPO11S01b

`comments.answer` now needs its line "Live check", with a question on the status of a new answer.

## Commands

After the last change: `node autobuild/steps/tpo11-checks.mjs facts`: `tpo11 facts : ok`; `node tools/verify.mjs --only check`:
`verify: ok`. No full `pnpm verify`: the brief and `TPO11-COMMON.md` section 5 exclude it, and no code changed.
