# TADTS05 · Reading campaigns, ad groups and ads, and finding by marker

## Outcome

The server can read what really runs at TikTok, campaigns made by hand included, with status, review,
budget and end day in the common form, and can find a creation whose answer was lost. A budget it cannot
be sure of is null, never a guess: the guard then refuses to raise anything.

## Read

- autobuild/SPEC.md Q41.904, Q41.907, Q41.912, Q41.913; docs/design/part-41.md 4.2 (the paragraph on an
  unreadable budget) and 4.4 point 5 (read back)
- docs/research/advertising-wire-tiktok.md: `listObjects`, `getObject`, `findByMarker`
- packages/ads-wire-tiktok/src/** (accounts.ts is the example), test/support.ts, test/open.ts

## TikTok's pages

1843312818332930, 1843314879617026, 1843317378982914 (Smart+), 1739315828649986, 1739314558673922, 1735735588640770 (others), 1737174886619138 (statuses), 1854103649826817 (which list shows what).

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

- packages/ads-wire-tiktok/src/{objects,find,days}.ts; its lines in src/index.ts, src/notes.ts, src/vendor/words.json,
  test/open.ts; test/objects.test.ts, test/find.test.ts, test/days.test.ts, test/days.node.test.ts;
  fixtures of the three operations; the two document sections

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

- **days.ts** starts here, because `endDay` needs it (the spec has it in TADTS06, which adds the other
  direction): `dayInZone(utcText, timeZone)` turns TikTok's `YYYY-MM-DD HH:MM:SS` in UTC into the local
  day by `Intl.DateTimeFormat`, no package; an unknown zone or text answers null. TikTok's own zone names
  (doc 1737586324313089, `Etc/GMT+5` among them) are tested, and days with a clock change.
- **listObjects**: stage one the Smart+ path, stage two the ordinary path, from which rows with
  `campaign_automation_type` `UPGRADED_SMART_PLUS` **or `UPGRADED_SMART_PLUS_CREATIVE`** are dropped: `/ad/get/` gives the second value to each creative
  of our own ads (doc 1854104036724929), which would otherwise look like ads made by hand. 200 rows for campaigns and ad groups, 20
  for ads; `maxResponseBytes` 4,194,304. `keyword` is `not_supported`. **Removed objects too**: by default TikTok leaves deleted ones out (docs
  1843314879617026, 1739314558673922, 1739315828649986, 1735735588640770), so every list path, `getObject` and `findByMarker` send
  `filtering.primary_status: 'STATUS_ALL'` (enumeration "Primary Status"); where a page does not name that default, the fixture's note says so.
  `parentId` narrows to the campaign
  (ad groups) or the ad group (ads) by the page's own filter.
- **Rows**: `ENABLE` active, `DISABLE` paused, `FROZEN` and deleted `removed`, unknown `active`. Review from the
  secondary status by one table in words.json covering every value of the enumeration (doc 1737174886619138, two of its values are misprinted: see the
  research document) and the six more that `/smart_plus/ad/get/` has; what is missing is `unknown`, and so is a paused object, whose status says
  nothing about its review. Deleted is read from the secondary status (`…_DELETE`, `…_CAMPAIGN_DELETE`, `…_ADGROUP_DELETE`). `reviewReasons` holds that status when `limited` or `rejected`.
- **Budget**: `BUDGET_MODE_DAY` and `BUDGET_MODE_DYNAMIC_DAILY_BUDGET` give `dailyMinor`, `BUDGET_MODE_TOTAL`
  `lifetimeMinor`; rounded up. An auto adjust strategy other than `UNSET` gives `dailyMinor: null`; an unknown mode
  gives null in both; an ad group below a campaign budget (`BUDGET_MODE_INFINITE` with `budget: 0`) has null in both. The ordinary campaign path has no
  `budget_auto_adjust_strategy`: missing there is no reason for null; missing on the Smart+ path is.
- An ad's `id` is `smart_plus_ad_id` (ordinary ads: `ad_id`), never the id of a creative; `finalUrl` the first
  landing address. `sharedBudgetId` null.
- **getObject** reads the Smart+ path by id; an empty list is `null`; a row with another id is an error.
- **findByMarker**: `campaign` by the loose name filter, then filtered again here; `ad_group` and `ad` by the
  Smart+ list under the parent (null there is refused with `not_supported`). The marker must stand in the
  name or the landing address exactly, with its case. **All** matches; an empty page may have a `nextCursor`.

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
nohup setsid bash .tmp/tadt/verify.sh TADTS05 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tadt/verify-TADTS05.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tadt/verify-TADTS05.log
```

Repeat the last line until `VERIFY-END` shows. Only `VERIFY-END exit 0` counts; the report then holds the line
`Verify: exit 0 in <n> s`. The gate reads `.tmp/tadt/verify-TADTS05.json` and refuses a run that started before the last change in
the package: after any later edit there, run it again. A failing test outside this package (autobuild/CHAIN_E.md,
difference 12): run that file alone; when it passes alone, add a row to autobuild/FINDINGS.md (finding id with TADT in it: file, test,
runs, passes alone) and the same to the report, and run the full verify again, alone in the container (nothing else runs beside it), until it
ends with exit 0. Only a test that also fails alone, or the same test red in four full runs, is `STATUS: BLOCKED` with the outputs. Never
raise a limit, skip, loosen or repair another track's test.

## Done when

- the plan's fixture check passes: every operation of this step has build, answer and error fixtures with page and day, a complete `WIRE_NOTES` entry, and is out of `test/open.ts`
- build and answer fixtures for each kind and stage; a hand-made campaign beside a Smart+ one appears once, and rows of `/ad/get/` with either Smart+ value never
- every secondary status of the enumeration stands in the review table (a test compares with the list copied into the test)
- a budget that raises itself, an unknown budget mode, an unknown status and an id of 19 digits each have a test
- every build fixture of the three operations holds `STATUS_ALL`; a deleted campaign, ad group and ad each come back as `removed`
- `findByMarker` returns two matches when there are two, and none for a marker that only resembles
- the gate's commands under "Commands" exit 0, the full verify ran to its end, and the report has its `Verify:` line
- the report has `Not confirmed:` and `For the chain session:` ("none" when there is nothing), and `Rule 14:` when something generic was written or taken

## For the reviewer

You did not see the work. Open TikTok's pages yourself and compare every fixture with them, then the code with the fixtures, then the tests with the requirement. Ask of each default: if TikTok sends something new, does the server believe less is spent than is? Then the default is wrong.
If you changed a file, run `pnpm test packages/ads-wire-tiktok` and the three `node tools/verify.mjs --only …` phases until they pass. You do not
run the full `pnpm verify`: this sentence replaces 'keep "pnpm verify" passing' of your prompt (nothing outside this package
imports it, and TADTS15 runs the full verify on the final code).

## Out of scope

- Creating and changing (TADTS06 to TADTS09). TikTok's own rejection reasons, `/smart_plus/ad/review_info/` (TADT2).
