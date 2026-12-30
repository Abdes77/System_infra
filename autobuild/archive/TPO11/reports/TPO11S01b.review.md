# TPO11S01b: review

No class at the sending of a post or an answer was wrong. Five places in `docs/research/posting-linkedin.md` would have misled a later
step; all are corrected there. No code, no test and no frozen contract file changed.

## Found and changed

1. **Medium. "Entries of a batch answer" spoiled the list of accounts.** It said that every entry not in its table is `unclear`, and had no row
   for `accounts.names`. TPO11S14 lists an organisation with an entry of 404 as `blocked`, `not_available`; since the page wins over the brief,
   one closed organisation would have kept a person from all others. Added rows for `accounts.names` (404) and for `names.organizations` and
   `names.people` (a missing author only has no name, as TPO11S15 has it).
2. **Medium. "Pages that differ", "A picture that is missing", contradicted "Errors".** It said that a 404 entry of a batch is `not_found`,
   `upload_gone`; the table of entries and TPO11S05 say `unclear` for a picture, and a video is never asked for in a batch. Reworded.
3. **Medium. Two questions of the live check had the wrong direction.** The section says that "yes" lets what is built stand. "yes" to
   `expired_picture_401` means that a living sign-in is reported as dead; "yes" to `no_answers_404` means that every comment without answers
   reads as a failure. Both now stand at the head of their group, with what has to change.
4. **Low. Row `404`.** The `errors` page also gives 404 for "a restricted API", which the table used for `account_one` alone. The row now says that a
   404 to `read` is no word about an account or a post, and one to `comment_one` proves that a comment is gone only when the address is
   known to take the thread (`comment_one_activity`). The classes are unchanged.
5. **Low. Rows `404/part_finish`, `404/file_state`** quoted "Could not find entity" as if the page showed it for these requests; it stands there for an
   entry of a batch of videos alone. Said so, and the `errors` page named beside it.

One line added at the end of `docs/DECISIONS.md` (`TPO11S01b (review)`).

## Checked

- **Pages fetched again by me** (14): `errors`, `limits`, `marketing-errors`, `posts`, `ugc`, `images`, `videos`, `vector`, `comments`, `actions`,
  `multiimage`, `lookup`, `stats`, `notices`. Read whole: `errors`, `limits`. Of `posts`, `ugc`, `images`, `videos`, `vector`, `comments` and `lookup` the
  tables of errors; of the rest the passages quoted. For `schema`, `little`, `article`, `acl`, `profile`, `protocol`, L8 and L11 I used the copies already in
  `.tmp/linkedin-posting`, not fetched anew.
- **Rows:** a script of my own looked for every quotation in "Errors", `accounts.facts`, "Pages that differ" and "For the live check" in the
  pages. The only ones not found are our own words, headings and invented sample values. I read the class and reason of each row of the main
  table and compared it with the table of `TPO11S03.md`; the differences are those the page lists.
- **`later`** stands once, at 429 ("blocked", "throttled", "retry after a delay"). For the rare 429 of "infrastructure protection" no page
  says that nothing was done; `wire.ts` decides there, as the row says.
- **`not_found`** stands only for questions and for uploads, never for a post, an answer, a change or a removal.
- **`refused` at the sending of a post** (400, 401 "unauthorized to create", 403, 405, 411, 426): no page leaves room for a post that
  stands there. 404, 409, 412, 413, 414, 415, 422 and every 5xx are `unclear`.
- **`Confirmed: no`:** all 10 name their questions. 57 questions, 42 of them for the live tool; the brief's list is covered.
- `For TPO9:` of the builder's report: the lengths, sizes and formats agree with the pages.

## For later steps

- An expired address of a video whose 400 has only the sentence "The Video upload URL is expired", without the name, reads as `refused`:
  nothing is doubled, but the post ends instead of beginning anew. `keptUntil` normally catches it first (TPO11S03, TPO11S06).

## Commands, after the last change

- `node autobuild/steps/tpo11-checks.mjs judged`: `tpo11 judged : ok`, exit 0
- `node tools/verify.mjs --only check`: `verify: ok in 106.1 s`, exit 0
- No full `pnpm verify`: the brief excludes it, and only `.md` files below `docs/` changed.
