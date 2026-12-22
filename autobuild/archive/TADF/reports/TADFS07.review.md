# TADFS07 review: Ad and media

## Found and changed

1. **A video with a long link was refused (medium).** `uploadVideo` used the same check as an ad's link, so it threw on a link over 1,000
   characters. Meta names that limit for links in a creative (`adcreative-md.txt`, "Maximum length of a URL"); its pages on `file_url`
   (`advideos-md.txt`, `fbvideoads-md.txt`) name none. Links that storage signs for a short time are often longer, so such a video could
   never have been uploaded. The limit now stands in `packages/ads-wire-meta/src/ad.ts` only; `webLink` in
   `packages/ads-wire-meta/src/media.ts` checks the form alone. New test: "media: a signed link over 1,000 characters goes out unchanged"
   in `packages/ads-wire-meta/test/media.test.ts`. The existing test that an ad throws on such a link is unchanged and passes.

## Checked, no change needed

- **Switches.** All 44 names were compared by script and by eye with the saved pages. Every name in the reference of v27.0 and in the guide's
  table is in group 1, 2 or 3. Two other names appear only in the guide's examples: `image_template` (the guide's table and the reference say
  `image_templates`) and `text_extraction` (a customization inside other switches). The opt-outs for the shop and for other
  advertisers' ads match the change log of v26.0 and the page on multi-advertiser ads.
- **The input in the request.** Texts, links and pictures go out unchanged; both links of an ordinary ad are equal; more than one of anything
  throws. Not sent: `campaignId`, `businessName`, and `finalUrl` with a lead form or in a call ad with a video. The builder's report says so.
- **Media.** The size limit is measured on the encoded body; base64 is made in pieces and compared with Node's. The answers of image, video and
  video state are read as the brief says. An answer without any `video_status` is an error, not `running`: a sensible departure, recorded in
  `docs/DECISIONS.md`.
- **Tests.** Each tag of the brief has a test that proves its sentence. No fixture and no runner file was changed by the step.

## Left for the live check

As in the research: whether Meta takes all 44 names, `destination_spec` inside `POST /ads`, and `name` beside `bytes`. A call ad with a video is
shown on no page.

## Commands run after the change

- `pnpm test packages/ads-wire-meta`: 21 files, 1,284 tests passed
- `tadf-checks.mjs` `cases s07`, `open s07`, `fixtures all`, `scope TADFS07`, `drift TADFS07`, `package`: ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok
- No full `pnpm verify`, as `autobuild/steps/TADF-common.md` says for reviewers: no code outside the package was changed.

Fixture corrections: none

Shared ground changed: none

Copied files: none

Frozen contract files changed: none
