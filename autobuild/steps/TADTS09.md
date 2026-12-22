# TADTS09 · Status, budget, end day and bid

## Outcome

A campaign, ad group or ad can be started, stopped and removed, and budget, end day and bid changed, and the
answer is success only when TikTok said that this very object was changed. The safety pause of the
watchdog rests on this: a stop that failed must be seen as failed, so that it is sent again.

## Read

- autobuild/SPEC.md Q41.904 (last sentences), Q41.911; docs/design/part-41.md 4.4 and 4.6 (safety pause)
- docs/research/advertising-wire-tiktok.md: `setStatus`, `setBudget`, `setEndDay`, `setBid`
- packages/ads-wire-tiktok/src/{answer,errors,amount,days,bid}.ts, test/support.ts

## TikTok's pages

1843312888885314, 1843314908153858, 1843317423164482 (status), 1843312876001282 (campaign update), 1843314914438466 (ad group budget), 1843314894279682 (ad group update).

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

- packages/ads-wire-tiktok/src/change.ts; its lines in src/index.ts, src/notes.ts, src/vendor/words.json, test/open.ts;
  test/change.test.ts; fixtures of the four operations; the two document sections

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

Write the failing cases first (fixtures `error-list*.json`), then the code.

- **setStatus**: `POST /smart_plus/{campaign,adgroup,ad}/status/update/` with one id; `active` `ENABLE`, `paused` `DISABLE`, `removed`
  `DELETE`; `keyword` is `not_supported`.
- **What counts as success** (`confirmChange`, one function for all paths): `code` 0, our id in the answer's list of
  changed objects, the asked status where the answer states one, and our id not in `error_list`.
  What each page returns, as read on 21 December 2026 (check again):

  | Path | Changed | Failed |
  | --- | --- | --- |
  | campaign, ad group status | `campaign_list[]`, `adgroup_list[]` with id and `status` | `error_list[]` with id and `error_message`, no code |
  | ad status | `smart_plus_ad_ids[]`, one `status` for all | no `error_list` on the page |
  | campaign update, ad group update | the object itself, with its id and values | not described |
  | ad group budget | **an empty `data`** | not described |

- An entry for our id in `error_list` is an error: its own code if it has one, else code `error_list`; its message; class by the
  table, else `unknown`; outcome `unknown` when the class is. An `error_list` that is not empty but names only others, or none, is
  `unknown`. **An answer without our id is `unknown`, the empty `data` of the ad group budget included** (Q41.911, the careful
  reading): that path can never answer success, and the server reads the value back. `WIRE_NOTES.setBudget` and a DECISIONS line say so.
- **Campaign update and ad group update** return the object: besides our id, the value we asked for must be **present and equal**
  (`budget`; `schedule_end_time`; `conversion_bid_price` or `bid_price`), else `unknown`. For `setEndDay` the answer must also say
  `schedule_type: 'SCHEDULE_START_END'`: with `SCHEDULE_FROM_NOW` TikTok ignores the end time (doc 1843314894279682).
- **setBudget**: `campaign`: `POST /smart_plus/campaign/update/` with `campaign_id` and `budget` only; `ad_group`: `POST
  /smart_plus/adgroup/budget/update/`, one `budget` entry, never `scheduled_budget`. 0 is `amount_zero`,
  negative or fractional `amount_invalid`.
- **setEndDay**: `POST /smart_plus/adgroup/update/` with `adgroup_id` and `schedule_end_time` only (`endOfDayUtc`);
  an end instant not after `ctx.now` or an impossible day is `day_invalid`; `adGroupIds` must hold exactly one (`ad_group_count`).
- **setBid**: the same path; `ad_group` only; `conversion_bid_price` for `target_cost`, `bid_price` for `max_clicks` with an amount;
  everything else `bid_not_supported`, because TikTok cannot change the way of bidding. An answer that states a `bid_type` other than `BID_TYPE_CUSTOM` is
  `unknown`: the amount then has no effect. The note says that TikTok changes the bid of **every** ad group of the campaign, and that the page does not
  name a lead form for `conversion_bid_price`.
- Only the named fields are in each body besides `advertiser_id`: a test pins the exact keys, so that an update never resets something.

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
nohup setsid bash .tmp/tadt/verify.sh TADTS09 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tadt/verify-TADTS09.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tadt/verify-TADTS09.log
```

Repeat the last line until `VERIFY-END` shows. Only `VERIFY-END exit 0` counts; the report then holds the line
`Verify: exit 0 in <n> s`. The gate reads `.tmp/tadt/verify-TADTS09.json` and refuses a run that started before the last change in
the package: after any later edit there, run it again. A failing test outside this package (autobuild/CHAIN_E.md,
difference 12): run that file alone; when it passes alone, add a row to autobuild/FINDINGS.md (finding id with TADT in it: file, test,
runs, passes alone) and the same to the report, and run the full verify again, alone in the container (nothing else runs beside it), until it
ends with exit 0. Only a test that also fails alone, or the same test red in four full runs, is `STATUS: BLOCKED` with the outputs. Never
raise a limit, skip, loosen or repair another track's test.

## Done when

- the plan's fixture check passes: every operation of this step has build, answer and error fixtures with page and day, a complete `WIRE_NOTES` entry, and is out of `test/open.ts`
- `test/change.test.ts` has a describe `a stop that TikTok did not make` with at least eight answers for each of the three kinds that must not read as success (our id in `error_list`, in both lists, in none, another id only, the other status, empty `data`, no `data`, `data` a list)
- budget, end day and bid: an answer without the value, with another value, or with another schedule type or bid type is `unknown`; the empty `data` too
- exact body keys are pinned for each request; every refusal has a test, an end already past among them
- ids of 19 digits given as numbers by TikTok still compare equal to ours
- the gate's commands under "Commands" exit 0, the full verify ran to its end, and the report has its `Verify:` line
- the report has `Not confirmed:` and `For the chain session:` ("none" when there is nothing), and `Rule 14:` when something generic was written or taken

## For the reviewer

You did not see the work. Open TikTok's pages yourself and compare every fixture with them, then the code with the fixtures, then the tests with the requirement. Construct answers yourself that say "nothing was stopped" in any way the page allows, and run them. One that reads as success is a MUST.
If you changed a file, run `pnpm test packages/ads-wire-tiktok` and the three `node tools/verify.mjs --only …` phases until they pass. You do not
run the full `pnpm verify`: this sentence replaces 'keep "pnpm verify" passing' of your prompt (nothing outside this package
imports it, and TADTS15 runs the full verify on the final code).
This review was owed to Fable and runs on Opus: append to autobuild/FABLE_OWED.md the line
`- TADT TADTS09: independent review of the changes: a stop TikTok did not make must never read as success (was fable high, ran on opus high) — commits: <sha of "TADTS09: …">, review commit of TADTS09`
(`git log --format=%h --grep='^TADTS09: ' -1`). This brief allows you that one line there; the gate looks for it.

## Out of scope

- Reading back and sending again (TADS). `setAccountCap`: TikTok's limit is the balance (TADTS13).
