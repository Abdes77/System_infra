STATUS: DONE

# TPO10S01a: Facts: the pages and the requests

Written: `docs/research/posting-meta.md` (`## Pages read`, `## Requests` with all 38 keys: 25 `Confirmed: yes`, 13 `no`), and one line at the end of `docs/DECISIONS.md`.

## Done when

- The gate's commands exit 0.
  - `node autobuild/steps/tpo10-checks.mjs facts` printed `tpo10 facts : ok`.
  - `node tools/verify.mjs --only check` printed `check ok: layout, ..., selftest` and `verify: ok in 85.7 s`. One sentence of the research file was reworded afterwards; `facts` was run again (ok), `check` was not.
- Every page above was opened on the day written (2026-12-24), or is named with what happened. All pages of the brief answered 200 and were fetched with `tpo10-checks.mjs page`; none failed. Each is a row of `## Pages read`, with what it does not show. Seven more pages were read and are marked "(added)": IG user, insights result, permission node, pages overview, v25 announcement, v26 changelog, deprecated metrics. Two of the listed addresses redirect or are mirrored under `/documentation/` (noted for deprecated metrics).
- What differs from "Look for these by name": below.

## What differs from "Look for these by name"

F4 (Reels)
- The publish table says `upload_phase *enum{start,finish}* ... To publish this should be complete`; samples and reference use `finish`.
- `complete` (samples) and `completed` (table) both appear, as expected. `bytes_transfered` is spelled so.
- The return type of `page/video_reels` names `post_id` (and `video_id`, `upload_url`, `success`, `message`), as expected.
- `robots.txt` / `facebookexternalhit/1.1` and "urls requiring authentication are not currently supported": as expected. Also: Meta CDN addresses are rejected.
- How long an upload is kept: no page read names a time; only the status `expired`.
- The `upload_url` of step 1 has no API version, the upload samples have `/video-upload/v27.0/`.

F2, F3
- F2 says both that unpublished posts are returned by `/feed` and that they "do not appear in /feed". Largest `limit` is 100.
- `scheduled_publish_time`: up to 30 days (F1), up to 75 days (F2).
- `attached_media` is not in the feed page's parameter table; it is shown on F3 (with `/me/feed` in the sample).
- F3: `alt_text_custom` has no length; an unpublished picture is kept about 24 hours.

Instagram
- `children`: I1 "comma separated list", I2 "An array".
- `is_ai_generated` never on a child, `alt_text` 1,000 characters, status once a minute for at most 5 minutes, `config_issue`: as expected.
- Caption without `@`: unless the app user can perform admin-equivalent tasks (two wordings on I3).
- Daily limit: 100 (I1, rate limit), 50 (I1 lower down, I6, `content_publishing_limit`).

Webhooks
- F5: the verbs are `add, block, edit, edited, delete, follow, hide, mute, remove, unblock, unhide, update`. No sample notification of a comment.
- `P/webhooks/examples`: both forms of `comments`, no comment time (only `entry.time`, the sending), no word on who the account is: as expected.

Comments
- `ig-comment`: `user` "Only returned if the app user created the IG Comment": as expected.
- `object/comments`: `filter` is a parameter; `order` is listed only as a field of the summary, not as a parameter (the text says "use the order field").
- `comment`: the field list has no `message`, `from`, `created_time` or `is_hidden`, and no field naming the post. `message`, `from`, `created_time` appear only in the sample of `comments-mentions`.
- `comments-mentions` answers a comment with `POST /comment_id`; the reference says that call updates the comment, and shows `POST /{object-id}/comments`.

F7
- `fb_reels_total_plays`, `blue_reels_play_count`: listed on `video_insights` without a mark of an end; no deprecation page read names them.
- `post_impressions_unique`: listed on `video_insights` as a Reel metric, but the v25 announcement deprecates `{video-id}/video_insights/post_impressions_unique` and `{post-id}/insights/post_impressions_unique*` "in June 2026"; the insights page says "Deprecated above Graph API v25"; the deprecated-metrics page says "By June 15, 2025".
- `/<post>/insights` for a Reel: no page read says it works; "Interactions on Reels are not included" and `page-post` "does not return Reels".

Also seen
- F6: deleting a post: "Only select developers can perform this operation using the API."
- I3: the delete "Request Syntax" writes `POST`, its heading and example `DELETE`.

Deviations: the brief lists `D/docs/graph-api/reference/page`, `.../user/accounts` and others for facts they only partly carry, so seven more pages were read (see above). `Confirmed: yes` also requires the answer's shape on a page (line in `docs/DECISIONS.md`). No tests: this step has no code. No full `pnpm verify`, as the brief says.

Rule 14: nothing generic in this step.

Skipped: nothing.
