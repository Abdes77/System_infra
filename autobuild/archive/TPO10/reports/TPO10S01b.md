STATUS: DONE

# TPO10S01b: Facts: errors, contradictions, the live check

Written: in `docs/research/posting-meta.md` the sections `## Error codes` (68 rows), `## Pages that differ` (34 rows) and `## For the live check` (58 questions: 43 for the live tool, 15 by hand), 14 rows in `## Pages read`; three lines at the end of `docs/DECISIONS.md`.

## Done when

- **The gate's commands exit 0**, run after the last change to both files:
  - `node autobuild/steps/tpo10-checks.mjs judged` printed `tpo10 judged : ok`.
  - `node tools/verify.mjs --only check` printed `check ok: layout, ..., selftest` and `verify: ok in 95.0 s`.
- **Every class has its reason**: last column "Why" of the table. The rows where page and `TPO10S03.md` differ are below.
- **`For TPO9:`** is below.

Besides: a script looked up every quotation of the sections "Error codes" and "Pages that differ" in the fetched pages. 179 pieces were compared; the 7 not found are no quotations of Meta (our own words in quotes, or a cut between two quotations). Each of the 13 sections with `Confirmed: no` was compared with the questions; each open point has one.

## Where the pages and `TPO10S03.md` differ

| Row | TPO10S03 | Research page | Why |
| --- | --- | --- | --- |
| 803 on a `DELETE` | `not_found`, `gone` | `refused`, `gone_or_no_right` | the only page read with 803 shows it as the answer to a `DELETE` for one who "has lost access"; `not_found` would book a standing post as removed. Elsewhere it stays `not_found` |
| upload host, `debug_info`, `retriable` false | `refused`, `media` | `refused`, `upload` | Meta's sample is "unauthorized user request", not a bad file. The form is shown for Instagram's upload only |
| 104 | no row (`unclear`) | `refused`, `wrong_proof` | "Incorrect signature", named by nearly all our requests; as `sign_in` a wrong secret of ours would sign out every customer |
| 483 | no row | `sign_in`, `signed_out` | user accounts: "The session is invalid ..." |
| 458, 460, 492 | no row | `sign_in`, `signed_out` | subcodes of 102 and 190; same result as by the code |
| 2874008, 2932001, 2932004, 2932010 | no row | `refused`, `no_figures` | only reads of figures |
| `estimated_time_to_regain_access` 0 | not said | no wait known | Meta's samples show 0 when nothing is throttled |
| 368 | `refused`, `blocked` | the same | EH says "Wait and retry the operation."; the reference pages "deemed abusive or is otherwise disallowed". Class kept |
| 36001, 24/2207008 | `refused`; `unclear` | the same | message and advice of the page speak against each other. Classes kept |
| 463, 464, 467; 382, 389, 6001 | as codes | the same | on the pages only as subcodes; only at requests that are not ours. Classes kept |

Nothing else differs. `page/feed` has no table of errors at all.

## For the steps that follow

- **TPO10S03**: the rows above.
- **TPO10S05**: an upload refused by `debug_info` has the code `upload`.
- **TPO10S08**: `DELETE` answered by 803 is `refused`, `gone_or_no_right`.
- **TPO10S10**: `order` is a documented parameter of the comments of a post and of a video (TPO10S01a had it as not confirmed; corrected in `fb.comments.list`). But "If the comments can be ranked, then the order will always be ranked regardless of this modifier.": the newest first is not certain, so a caller must not stop at the first old comment (also for TPO6).
- **TPO10S11**: do not ask for `post_impressions_unique` of a Reel; `fb_reels_total_plays` alone, `reached` null. 2932004 has no figures either.
- **TPO10S13**: 43 keys for `QUESTIONS`. Its variables hold only the Page's token, so the four questions about `/me/accounts` and `/me/permissions` are by hand, and its walk through "accounts and permissions" needs a person's token or cannot work. `fb_reel_twice`, `ig_publish_twice` and `fb_reel_draft` can leave a second post: the tool must look for it and delete it.

For TPO9: values of `packages/posts/src/rules/{facebook,instagram}.json` that a page contradicts or completes

- `facebook.json`
  - `text.max` 63,206, `text.count`, `pictures.max` 10: no page names a number or a way of counting; stay `confirmed: false`.
  - `pictures.formats` `jpeg`: the page also takes bmp, png, gif, tiff (narrower by choice). `pictures.altMax` null: right, no length named.
  - `video.codecs` null: F4 names H.264, H.265, VP9, AV1. 24 to 60 frames a second has no member in the rules.
  - `video.ratioFrom`, `ratioTo` 0.5625: F4 says 9 x 16, its error 1363040 "between 16x9 and 9x16"; the stricter value is right.
  - `aiMark.picture` `line_if_photographic`: still no field at `photos` or `feed`, but since v27.0 `is_ai_generated` exists for changing a post (F6). On the live list. F8 could not be read again; its day stays 2026-12-23.
  - `edit` `text`: only posts made by our app (F1), and F6 "does not return Reels"; no page shows changing a Reel's text.
  - `remove` `api`: stays `confirmed: false`; no page shows deleting a Reel either.
  - `once.video` `two_step`: the unseen step is the unfinished upload, not `DRAFT`.
  - `figures` `shown`, `reached`, `clicks`: a Reel has no clicks, and `reached` seems to have ended. `figureDays` null: "Only the last two years".
- `instagram.json`
  - `pictures.altMax` null: I2 says 1,000 characters.
  - `pictures.max` 10: I1 and I2 allow 20, the error page (100/2207028) "no more than 10"; 10 is right, the note should name both.
  - `pictures.bytes` 8,000,000: I2 "8 MB", error page "8 MiB"; the stricter value is right.
  - `perDay` 50 with `confirmed: true` and no note: I1 itself says 100 and 50; the note should say so.
  - `video.codecs` null: HEVC, H264. `video.ratioFrom`, `ratioTo` null: 0.01 to 10. At most 1,920 columns and 23 to 60 frames a second have no member.
  - `text.count`: no page names a way of counting. `figureDays` null: "stored for up to 2 years".
- Both: `figures`, `pictures.formats` and `video.formats` have no row in `sources`, though the pages name them.

## Pages read

Fetched on 2026-12-24: error handling, rate limiting, Pages error codes, Instagram error codes, F3, F4 (guide and `video_reels`), F6, `page/feed`, `page/videos`, ad videos, ads error reference, troubleshooting, access verification, orders, secure requests, `subscribed_apps`, comment, `object/comments`, `page-post/comments`, `post/comments`, `video/comments`, F7 (three pages), user accounts, user permissions, page, video, photo, post, v27 changelog and announcement. The Instagram and webhook pages were read from the copies TPO10S01a fetched the same day. **F8**: only its title could be read.

Deviations:

- The table of errors has an eighth column, "Why", beyond the brief's form.
- `fb.comments.list` was corrected (`order`), with page and day; the head of the file names both steps.
- More pages than listed were read, because 382, 389, 6001, 803, 100/33 and `is_transient` stand on none of the listed ones.
- No tests and no full `pnpm verify`: no code, as the brief says.

Rule 14: nothing generic in this step.

Skipped: the live check itself (`docs/HUMAN_TODO.md`, 12.TPO-8; its tool comes with TPO10S13).
