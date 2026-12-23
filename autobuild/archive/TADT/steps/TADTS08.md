# TADTS08 · Media and ads

## Outcome

Pictures and videos can be handed to TikTok by link, and an ad can be created from them under either kind of
identity, with only the texts and pictures we checked: everything by which TikTok would add material of
its own is switched off explicitly.

## Read

- autobuild/SPEC.md Q41.909 (text of an identity id), Q41.910 (ad, both kinds of identity), Q41.916, and
  "Decisions taken by default", first point
- docs/research/advertising-wire-tiktok.md: `createAd`, `uploadImage`, `uploadVideo`, `videoState`, "Corrections"
- packages/ads-wire-tiktok/src/{identities,names,create-ad-group}.ts, src/vendor/words.json, test/support.ts

## TikTok's pages

1843317390059522 (135 KB: grep), 1847839781968897 (identity against ad type), 1847302878676994 and 1843324592169986 (worked web and lead campaigns), 1739067433456642, 1737587322856449, 1740050161973250.

Read them this way (tried on 21 December 2026; the portal page itself is an empty shell for a program):

```sh
mkdir -p .tmp/tadt; id=1843314887930946; f=.tmp/tadt/doc-$id.md
[ -s $f ] || curl -sS -m 60 "https://business-api.tiktok.com/gateway/api/doc/client/node/get/?doc_id=$id&language=ENGLISH" | node -e 'let s="";process.stdin.on("data",(d)=>{s+=d}).on("end",()=>{const j=JSON.parse(s);if(j.code!==0)throw new Error(s.slice(0,300));console.log("# "+j.data.title+"\n"+j.data.content)})' > $f
wc -c $f; grep -nE '^[|#]+ *(request_id|budget) ' $f | cut -c1-900
```

Pages reach 156 KB: grep the rows you need (`|`, `#|`, `##|` give the nesting), never print a whole
one. An unknown id: grep the title in the tree, `…/gateway/api/doc/client/platform/tree/get/?identify_key=c0138ffadd90a955c1f0670a56fe348d1d40680b3c89461e09f78ed26785164b&language=ENGLISH`.
Enumerations are doc 1737174886619138. Help articles (`https://ads.tiktok.com/help/article/<slug>`):
`curl -sSL`. WebFetch reads the same addresses but answers through a small model: never take a field
name from it alone. **On that host only `/gateway/api/doc/client/` may be requested; `/open_api/` is the
advertising API and is never called.** If the network refuses an address, do not work around it: write
the shape as not confirmed. (The line "Network" of the rules' environment is older than this.)

## Owns

- packages/ads-wire-tiktok/src/{media,create-ad}.ts; its lines in src/index.ts, src/notes.ts, src/vendor/words.json,
  test/open.ts; test/media.test.ts, test/create-ad.test.ts; fixtures of the four operations; the two
  document sections

## Do not change

- `packages/ads-wire-tiktok/src/wire.ts`, `test/wire-copy.test.ts`, `package.json`; the frozen `test/conformance.test.ts`, `test/support.ts`, `test/account-of.test.ts` (TADTS03b: they define what every operation must meet); any other package, app or tool; autobuild/ beyond your report

## Rules of this track

- No call to TikTok's API, no account, no real credential, nothing that spends money. Ids, names and
  addresses in fixtures are made up; the only credential text is `{{secret:oauthAccessToken}}`.
- What wins: `src/wire.ts` (the contract), then TikTok's page for a vendor fact, then this brief, then
  autobuild/SPEC.md. A page that says otherwise than the spec: follow the page, write a
  `docs/DECISIONS.md` line. A mistake in the contract itself: `STATUS: BLOCKED`, naming the member.
- Node runs these files without a build step: imports end in `.ts`, JSON with `with { type: 'json' }`,
  no `enum`, namespace or parameter property. No `node:` module and no `@erp/` package in `src`.
- `no-crm-code` refuses the words `company`, `contact`, `deal`, `companies` in `src` code, as names and in
  strings (`contact_info` passes). TikTok's key `company` stands in `src/vendor/words.json` only.
- What could not be confirmed: `confirmed: false` with the reason in the fixture and in `WIRE_NOTES`, a
  line under `Not confirmed:` in the report, and a line `- TADT-5, <operation>: …` at the end of the
  section `## Advertising: the TikTok wire (track TADT)` of docs/HUMAN_TODO.md (live check:
  `node tools/ads/live-tiktok.mjs`, built by track TADT2).
- Refusals use `refuse(code, field)`: beside the codes of Q41.906 there are `day_invalid` (an impossible day, an end not
  after its start), `amount_invalid` (negative, fractional or unsafe), `id_invalid` (an id of another form) and `marker_missing`.
- Decisions: lines `- <step id>: …` at the end of the section `## Final build, track TADT` of
  docs/DECISIONS.md. No other line of a document changes.

## Fixtures (written from the page before the code)

`packages/ads-wire-tiktok/test/fixtures/<operation>/{build,answer,error}<-name>.json`; the folder of a manager
operation is `manager.<name>`. The form is the comment at the top of `test/support.ts`: each file has
`source: { page, read, confirmed, note }` (`page` is `https://business-api.tiktok.com/portal/docs?id=<number>`,
`read` the day you read it), `ctx`, `input`, and `request` with `account` (build), `response` with `value`
(answer) or `response` with `error` (error). A body with ids of 16 digits and more is given as
`bodyText`. `test/conformance.test.ts` runs every fixture; take the built names out of `test/open.ts`.

## Interfaces

- **uploadImage** `POST /file/image/ad/upload/`, **uploadVideo** `POST /file/video/ad/upload/`, both `UPLOAD_BY_URL` in JSON.
  `bytes` or `uploadUrl` without `url` is `not_supported`. File names at most 100 characters (`too_long`); a taken name is
  class `conflict`. The video answer is a list with one entry; `flaw_detect` and `auto_fix_enabled` are sent as false.
- **videoState** `GET /file/video/ad/info/`: `displayable: true` `ready`; `false` `failed`; the video missing in the answer, or a row without `displayable`
  (the page's own example), `running`: TikTok also leaves out videos that can never be used, so the note says that the caller's time limit decides.
- **createAd** `POST /smart_plus/ad/create/`: `operation_status` always; `adgroup_id`, `ad_name` (checked by names.ts). Each
  video is one `creative_list` entry, format `SINGLE_VIDEO`, with a cover: the first image of the same ratio, else the
  first image; none `cover_missing`; no video `video_missing`; at most 50 (`too_many`). `ad_text_list` from
  `primaryTexts` (1 to 5). A lead ad (`leadFormId` set) sends `page_list`; a lead goal cannot be seen in the input, so
  `leadFormId` null means `landing_page_url_list` with `finalUrl`; an empty `finalUrl` then is `lead_form_missing`.
  Non-empty `headlines`, `longHeadlines`, `descriptions`, `paths`, `logos`, `productIds`: `text_not_supported`; `phone` or a kind
  other than `feed`: `not_supported`. `businessName` is not sent (the identity carries it); the note says so.
- **Nothing added by TikTok**: always `ad_configuration.creative_auto_add_toggle: false`, for website and lead ads. `auto_add_rule` is **never** sent: "You cannot
  set `creative_auto_add_toggle` and `auto_add_rule` at the same time" (doc 1843317390059522; this corrects Q41.910). `dark_post_status: 'ON'` with `TT_USER` and
  `BC_AUTH_TT` only: it is valid only with a linked TikTok account, so it is left out with `CUSTOMIZED_USER`. Read the page for further switches of that
  kind that default to on, and switch them off. Always `ad_configuration.creative_auto_enhancement_strategy_list: []`:
  TikTok's own default may dub, change music or resize; the page does not say in so many words that `[]` means none: say so in the note.
- **Identity**: `TT_USER` and `BC_AUTH_TT` in each entry's `creative_info`, `CUSTOMIZED_USER` in `ad_configuration`; null is
  `identity_missing`, another text `identity_shape`. No preference between them; the note says that TikTok no longer takes a custom identity on
  TikTok itself from any account, old ones included. `BC_AUTH_TT` also sends `identity_authorized_bc_id`.
- **Call to action.** Send `call_to_action_list` with the one value from words.json, for website and lead ads. TikTok's pages say more: with a linked
  TikTok account they require `call_to_action_id`, the id of a call-to-action portfolio, and the lead guide (doc 1843324592169986) knows only that, with
  the list "Not specified". The id belongs to one account, goal and language. `CreateAdInput` has no member for it. Do not invent one, do not put it into another field, do not change the contract. Build as said, mark those
  fixtures and `WIRE_NOTES.createAd` `confirmed: false` with the page's sentence quoted, add the TADT-5 line, and put it
  first under `For the chain session:`: TADT2 needs an extra operation for the portfolio and a way to pass its id.
- `checkMarked` on the name; `adGroupId`, `leadFormId` by `checkId` (`id_invalid`).
- **Not sent, and that is allowed** (these and no others; the note names them): `marker` (it stands in the name and the address), `campaignId` (the ad group
  implies it), `requestId` (TikTok has no field), `businessName`, `finalUrl` beside a `leadFormId`, images that no video needs as a cover.
- The ad has **no** `request_id`: `WIRE_NOTES.createAd` says that after a lost answer only `findByMarker` tells whether it exists.
- The answer's id is `smart_plus_ad_id`; without it, or with a returned `operation_status` other than the one sent, `unknown` (`sameAsSent`).

## Commands

First `pnpm --filter @erp/ads-wire-tiktok typecheck`, `pnpm exec biome check packages/ads-wire-tiktok`,
`pnpm test packages/ads-wire-tiktok`. Then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
(the gate runs these again). Last, when every other file is final, one full verify to its end, in the
background, with nothing edited meanwhile (measured here on 21 December 2026: 1,437 s):

```sh
mkdir -p .tmp/tadt; cat > .tmp/tadt/verify.sh <<'SH'
L=.tmp/tadt/verify-$1; rm -f $L.json; pg_ctlcluster 16 main start; s=$(date +%s)
pnpm verify > $L.log 2>&1; c=$?; cp .tmp/verify/vitest.json $L.json
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tadt/verify.sh TADTS08 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tadt/verify-TADTS08.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tadt/verify-TADTS08.log
```

Repeat the last line until `VERIFY-END` shows. Only `VERIFY-END exit 0` counts; the report then holds the line
`Verify: exit 0 in <n> s`. The gate reads `.tmp/tadt/verify-TADTS08.json` and refuses a run that started before the last change in
the package: after any later edit there, run it again. A failing test outside this package (autobuild/CHAIN_E.md,
difference 12): run that file alone; when it passes alone, add a row to autobuild/FINDINGS.md (finding id with TADT in it: file, test,
runs, passes alone) and the same to the report, and run the full verify again, alone in the container (nothing else runs beside it), until it
ends with exit 0. Only a test that also fails alone, or the same test red in four full runs, is `STATUS: BLOCKED` with the outputs. Never
raise a limit, skip, loosen or repair another track's test.

## Done when

- the plan's fixture check passes: every operation of this step has build, answer and error fixtures with page and day, a complete `WIRE_NOTES` entry, and is out of `test/open.ts`
- build fixtures: website ad and lead ad, each with `TT_USER`, `BC_AUTH_TT` and `CUSTOMIZED_USER`; two videos with covers by ratio
- a test reads every create body of the package for its status, and every ad body for the switches named above
- answers without an id or with another status than asked are `unknown`
- every refusal named above has a test; each non-empty member of `CreateAdInput` is sent, refused, or one of the named exceptions
- the gate's commands under "Commands" exit 0, the full verify ran to its end, and the report has its `Verify:` line
- the report has `Not confirmed:` and `For the chain session:` ("none" when there is nothing), and `Rule 14:` when something generic was written or taken

## For the reviewer

You did not see the work. Open TikTok's pages yourself and compare every fixture with them, then the code with the fixtures, then the tests with the requirement. Search the page for every field whose default lets TikTok change, add or repost something, and check that it is sent.
If you changed a file, run `pnpm test packages/ads-wire-tiktok` and the three `node tools/verify.mjs --only …` phases until they pass. You do not
run the full `pnpm verify`: this sentence replaces 'keep "pnpm verify" passing' of your prompt (nothing outside this package
imports it, and TADTS15 runs the full verify on the final code).

## Out of scope

- `/identity/create/` and a call-to-action portfolio (TADT2, own files). Text rules (track TADW). Posts of other people.
