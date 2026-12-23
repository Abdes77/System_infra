# TADTS01 · Read TikTok's pages and write the research document

## Outcome

`docs/research/advertising-wire-tiktok.md` says, for every operation this track builds, what TikTok's own
page says today: path, fields we send, fields we read, limits, error behaviour, page and day, and what the
page leaves open. Every later step starts from it, so a wrong field name here is copied fourteen times.
The document also names the existing code the track uses, and corrects the spec where the page differs.
No code, no fixture.

## Read

- autobuild/SPEC.md, whole (the requirements Q41.901 to Q41.920, with a doc number for most operations)
- autobuild/specs/part-41/wire.ts.txt (the inputs and outputs the vendor's fields must feed)
- docs/design/part-41.md sections 3.1, 11 (points 13 to 17, "Notes for tracks") and 13.2
- docs/research/advertising-apis-social.md section 2 and docs/research/advertising-managed-accounts.md
  section 4 (a start, not the truth)

## TikTok's pages

All 37 doc numbers the spec names answered on 21 December 2026. Those it does not name:

| Path | Doc | Path | Doc |
| --- | --- | --- | --- |
| `/smart_plus/campaign/get/` | 1843312818332930 | `/bc/get/` | 1737115687501826 |
| `/smart_plus/adgroup/get/` | 1843314879617026 | `/crm/list/` | 1780896521680898 |
| `/smart_plus/ad/get/` | 1843317378982914 | `/crm/create/` | 1861366342223874 |
| `/smart_plus/campaign/update/` | 1843312876001282 | `/offline/get/` | 1765596808589313 |
| `/smart_plus/adgroup/budget/update/` | 1843314914438466 | Bidding | 1745292444424193 |
| `/campaign/get/` | 1739315828649986 | Identities | 1738958351620097 |
| `/adgroup/get/` | 1739314558673922 | Time zones | 1737586324313089 |
| `/ad/get/` | 1735735588640770 | Web campaign, lead campaign | 1847302878676994, 1843324592169986 |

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

- docs/research/advertising-wire-tiktok.md (new)
- docs/DECISIONS.md: a new last section `## Final build, track TADT` with `- TADTS01: …` lines
- docs/HUMAN_TODO.md: a new last section `## Advertising: the TikTok wire (track TADT)` that opens with two
  sentences (what the package is; that nothing was tried against TikTok) and a line `- **TADT-5** …`
  with the command `node tools/ads/live-tiktok.mjs` (built by TADT2; a stopped campaign is made, read,
  removed, nothing is spent). Later steps add their unconfirmed shapes below it; TADTS15 adds TADT-1 to 4.

## Do not change

- Any code, any other document, autobuild/ beyond your report.

## Interfaces (the document's form; the gate reads it)

- `## What is reused`: for each need of the track the repository code or package: `packages/stock` and
  `packages/ledger` (shape of a pure package, `test/imports.test.ts`, the pair `x.test.ts` and
  `x.node.test.ts`), `@noble/hashes`, `libphonenumber-js`, `fflate` (in the catalog), `csv-parse` 7 (new;
  MIT, no dependency; one short search confirms it is the best fit), `Intl.DateTimeFormat` for zones,
  the platform's gate `@erp/egress` (named, not imported), and why `tiktok-business-api-sdk-official` is
  not used. Say that the owner's customer-support repository has nothing to port (design 13.1).
- `## Operations`: one `### <name>` per operation, named exactly: `listAccounts`, `getAccount`,
  `listIdentities`, `listObjects`, `getObject`, `findByMarker`, `findTargets`, `readFigures`,
  `createCampaign`, `createAdGroup`, `createAd`, `setStatus`, `setBudget`, `setEndDay`, `setBid`,
  `uploadImage`, `uploadVideo`, `videoState`, `listLeadForms`, `listLeads`, `listConversions`,
  `createConversion`, `sendResults`, `manager.createAccount`, `manager.findAccounts`,
  `manager.readBalance`, `manager.moveBalance`, `leadHook`. Each holds the lines `- Page: <https address>`
  (one per page), `- Read: <YYYY-MM-DD>`, `- Path: <method and path>`, `- Sends:`, `- Reads:`,
  `- Limits:`, `- Open:` ("nothing" when nothing is). Only the fields this track uses, with type, allowed
  values and the page's words where the meaning matters; no copied tables.
- `## Paths this package does not have`: `### /identity/create/`, `### /bc/account/transaction/get/`,
  `### /bc/industry/get/`, `### /bc/advertiser/disable/`, with the same lines, for later tracks.
- `## Error codes`: every code of doc 1737172488964097 with the class it gets. Start from the table of
  Q41.905; the page also has codes it leaves out (40052, 40107 to 40109, 40112, 40115 to 40117, 40121,
  40122, 40131, 40200, 41000 to 41002): give each a class or `unknown`, with the reason in three words.
- `## Corrections to the spec` and `## Not confirmed`: one line each, with the requirement id.

## Found while planning (check each on its page and write it down)

- **Call to action.** Docs 1843317390059522 (`identity_type` in `creative_info`) and 1847302878676994 say that
  with a `TT_USER` or `BC_AUTH_TT` identity a dynamic call to action, `call_to_action_id`, is
  **required** where TikTok is a placement; doc 1843324592169986 says `call_to_action_list` is "not
  specified" for a lead form. The contract has no field for that id. Quote the pages exactly.
- The answers of the status paths for campaigns and ad groups name failures with `error_message` only (no
  code); the one for ads has `smart_plus_ad_ids` and `status` and no `error_list`; the one for ad group
  budgets is an empty `data`.
- `conversion_bid_price` is described for `CONVERT`, `TRAFFIC_LANDING_PAGE_VIEW`, `INSTALL` and
  `IN_APP_EVENT`, not for `LEAD_GENERATION`. Is a cost target allowed for a lead form?
- `special_industries` is only for advertisers registered in the US or Canada. `qualification_info` must
  not be sent for a Business Center of type `DIRECT`. Only an account admin may make a lead task, and leads
  moved to a Business Center need `library_id`.

## Done when

- the document has the sections above; every operation has its five facts, read on the page itself today
- every number of the spec's tables that a page contradicts stands under `## Corrections to the spec`
- docs/DECISIONS.md and docs/HUMAN_TODO.md end with the two new sections; no other line changed
- `node tools/verify.mjs --only check` exits 0 (no code changed, so no full `pnpm verify` here)
- the report has `Rule 14:` (what was searched and chosen) and `For the chain session:` (what a later track
  or the contract must know, the call to action first)

## For the reviewer

Open at least twelve pages yourself, among them the three create pages, the error codes, `/bc/transfer/`,
`/event/track/` and the lead notification, and compare field names, allowed values and limits. Correct the
document where it differs.

## Out of scope

- The package (TADTS02), fixtures (each step writes its own), any edit of autobuild/SPEC.md.
