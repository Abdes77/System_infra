STATUS: DONE

# TADFS07: Ad and media

In `packages/ads-wire-meta/src`: `ad.ts` (`createAd`) and `media.ts` (`uploadImage`, `uploadVideo`, `videoState`), entered in
`src/registry.ts`; the four names left `code` in `test/conformance/open.json`. Tests: `test/ad.test.ts`, `test/media.test.ts`.

## Done when

- `node autobuild/steps/tadf-checks.mjs cases s07` -> `tadf-checks cases s07: ok`
- `node autobuild/steps/tadf-checks.mjs open s07` -> `tadf-checks open s07: ok`
- `node autobuild/steps/tadf-checks.mjs fixtures all` -> `tadf-checks fixtures all: ok`
- All fixtures of the four operations pass: `KAD14 meta: 14 of 31 operations complete (45 %)`
- The full verify, run once on the finished code: `verify: ok in 1530.7 s`, `TADF-EXIT 0`

Verify: exit 0

- Also run: `tadf-checks.mjs scope TADFS07`, `drift TADFS07` and `package` -> `ok`; the two new test files through `tsc` -> no error.

Rule 14: nothing generic in this step; design 13.2 holds the search

Copied files: none

Fixture corrections: none

Shared ground changed: none

The conformance runner was not touched.

Deviations:
- `videoState`: the brief says "everything else is running". Every other word is; an answer with no `video_status` at all is an error
  (`unknown`), because the video would else be waited for without end.
- An ad also throws, beyond the brief, on: a blank headline, text or description; `call_now` without a phone (outside a lead form); a phone
  beside a lead form; a phone that is not E.164; a link that is no web address or has over 1,000 characters; any ad without the Page.
- An image also throws on a name over 100 characters with its ending, and on empty `bytes`. An answer with more than one image is `unknown`.
- These choices, but for the plain checks of form, are in `docs/DECISIONS.md`.

For the reviewer and later steps:
- Parts of the input that are not in the request: `campaignId` and `businessName` always; `finalUrl` with a lead form (Meta allows only
  `https://fb.me/`) and in a call ad with a video (`video_data` has no link beside the button's `tel:`). Such ads are found by the marker in
  the name. The call ad guide shows only `link_data`; a call ad with a video is not confirmed by a page.
- The button of the input changes in two cases, as the brief says: with a phone it is always `CALL_NOW`, with a lead form every button but
  `SIGN_UP`, `GET_QUOTE` and `LEARN_MORE` becomes `LEARN_MORE`. A preview should show the button that is sent.
- The switches were compared with the saved texts of Meta's guide and reference: each name there is in group 1, 2 or 3, and the test holds
  the 44 names a second time. Still for the live check: that Meta takes each of them, `destination_spec` inside `POST /ads`, and `name`
  beside `bytes`.
- `uploadImage` ignores `url` and `uploadUrl` when `bytes` are there, because `mediaBy` is `bytes`.

Skipped: none
