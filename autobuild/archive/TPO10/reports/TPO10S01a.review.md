# TPO10S01a: review

Nothing in the page was invented and no `Confirmed: yes` had to be taken back. Ten facts were missing or wrong; all are corrected in `docs/research/posting-meta.md`. No code, so no tests. No frozen file was changed.

## Found and changed

Serious (a later step would have built on it):

1. **`fb.figures.reel`: the changelog of the version we use was not read.** The v25 and v26 pages were, v27 was not. The v27 changelog says "3-second video viewers and video Reach, which were deprecated with Graph API v26.0 after being announced with v25.0". It does not name `post_impressions_unique`, but the v25 announcement lists that metric among those to go. Added with both v27 pages. **TPO10S11 plans to ask for `post_impressions_unique`; one refused metric can fail the whole request.**
2. **Whose token at Instagram: the pages differ, and the file did not say so.** I1 (publishing) and I4 (comments) name a Facebook Page token, the reference pages a Facebook User token. Added under "Paging". It needs a row in "Pages that differ" and a live question (TPO10S01b).
3. **`fb.edit`: `is_ai_generated` was missing**, new in v27.0 for changing a post. Added with Meta's words, and that F6 also lists `is_published` (TPO10S05 asks about it) and `attached_media`.
4. **Permissions were missing**: `pages_read_engagement` and `pages_read_user_content` for `fb.look.feed`; `read_insights` and `pages_read_engagement` for `fb.figures.post`; the three of the guide for `fb.comments.list`; those of `ig.comments.answer`, with the odd sentence that the token must be of the user "who created the comment".

Medium:

5. `accounts`: `/me/accounts` was "not confirmed", but the pages overview, which the section cites, shows it. Corrected; the section stays `no` for its other points. Added: the overview gives posting to Instagram to `MODERATE`, I2 and I6 to `MANAGE` or `CREATE_CONTENT`.
6. `fb.post`: "`attached_media`: on F3 only" was wrong; F6 lists it too, with its type.
7. `fb.notice`, `fb.fields.write`: only fields switched on at the Page **and** at the app send notices; the type of `subscribed_fields` is an array; `is_hidden` and `edited_time` of the notice.
8. `ig.child`, `ig.reel`: an address with signs outside US ASCII makes the request fail; more limits of the video. `ig.container`: no Reels in a carousel. `fb.reel.start`: codec and sound.

Small:

9. `fb.reel.status`: both samples are of trouble, no page shows a video that is ready; the references of Video and VideoStatus do not show the phases. `fb.look.reel`: the guide's list of a Page's Reels.
10. `facts`: the page's example asks for `rate_limit_settings`, which its table does not have. `fb.look.feed`: `created_time` is `float` in the table, a text in the samples. `ig.notice`: what `media_product_type` means in each form. Paging: the error when the cursor limit is reached.

## Checked

- **Gate**, after the last change to the research file: `node autobuild/steps/tpo10-checks.mjs facts` ok; `node tools/verify.mjs --only check` ok (79.0 s). No full `pnpm verify`, as the brief says.
- **Pages:** all 34 of the brief and the 7 added ones fetched again on 2026-12-24, all status 200. Their text was the same as the builder's copies. Also read: v27 changelog, v27 announcement, `video`, `video-status`.
- **Quotations:** a script looked up every quotation of 12 signs or more (outside the `Answer` lines) in the fetched pages. What it did not find was only its own cutting of text, or signs of formatting; those were compared by eye.
- **Keys compared with their pages:** `fb.reel.start`, `.upload`, `.status`, `.finish`, `ig.publish`, `ig.status`, `fb.look.feed`, `fb.notice`; and `accounts`, `granted`, `facts`, `fb.photo`, `fb.post`, `fb.look.reel`, `ig.child`, `ig.container`, `ig.reel`, `ig.look.media`, `fb.edit`, `fb.remove`, `ig.remove`, `ig.notice`, `fb.comments.list`, `.one`, `.answer`, `.hide`, `fb.fields.read`, `.write`, `ig.comments.list`, `.replies`, `.one`, `.answer`, `.hide`, `fb.figures.post`, `fb.figures.reel`, `ig.figures`. `ig.limit` and `ig.look.container` are the requests of `facts` and `ig.status`.
- **Diff:** only the files the step owns, its report and the orchestrator's state. Nothing copied, so no row in `THIRD_PARTY.md`.
