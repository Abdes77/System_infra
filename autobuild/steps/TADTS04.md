# TADTS04 · Accounts and identities

## Outcome

The server can see which advertising accounts a connection or our Business Center reaches, whether each can
be used, and under which TikTok identities an ad can be shown. This is also the example the later steps
follow: a list in stages, its fixtures per stage, its note.

## Read

- autobuild/SPEC.md Q41.907, Q41.909 and, for the shared list, `findAccounts` in Q41.919
- docs/research/advertising-wire-tiktok.md: `listAccounts`, `getAccount`, `listIdentities`, `manager.findAccounts`
- packages/ads-wire-tiktok/src/** and test/support.ts, test/open.ts, test/conformance.test.ts

## TikTok's pages

1739593083610113, 1739432717798401, 1737115687501826, 1739939106470913, 1740218420781057, 1738958351620097.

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

- packages/ads-wire-tiktok/src/{accounts,bc-accounts,identities}.ts; its lines in src/index.ts, src/notes.ts,
  src/vendor/words.json, test/open.ts; test/accounts.test.ts, test/identities.test.ts; fixtures of the
  three operations; the two document sections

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

- **bc-accounts.ts** (used here and by TADTS13; the spec gives it to both): one page of
  `GET /advertiser/balance/get/` for a Business Center: `buildBcAccounts(ctx, bcId, page, keyword)` and
  `parseBcAccounts(...)`, 50 rows, rows as `WireAccount` (`usable` only for `SHOW_ACCOUNT_STATUS_APPROVED`)
  plus the raw balance fields TADTS13 needs. With a keyword the rows are filtered again: the text must
  stand in the name, exactly.
- `/advertiser/info/` is **always** asked with `fields`: `advertiser_id`, `name`, `currency`, `timezone`, `status`, `owner_bc_id`, here and in
  `listAccounts`, pinned in the build fixtures: without it TikTok sends names, addresses and telephone numbers of people. The balance list
  cannot be narrowed: its `company`, `contact_name` and `contact_email` appear in no value, raw row or error (tested with marked texts).
- **getAccount**: `GET /advertiser/info/` with `advertiser_ids: [ctx.accountId]`; `usable` only for
  `STATUS_ENABLE`; `payable` null; `cap` null; `managerId` is `owner_bc_id` or `ctx.managerId`. An answer
  about another account, or without a row, is an error, never a guess.
- **listAccounts**: with `ctx.managerId` the list above with that Business Center. Without: stages `/bc/get/`,
  then per Business Center `/bc/asset/get/` (`asset_type: 'ADVERTISER'`, 50 rows), then one
  `/advertiser/info/` per account. The cursor carries what is left to read. Rows only from the last
  stage; an empty page with a `nextCursor` is normal. The last stage needs what the stages before it read, so the cursor carries at most one page
  of Business Centers and one page of accounts still to read (50 each, ids and roles), never more; say in the note how many requests that costs.
  `/bc/asset/get/` states `advertiser_role`: an account where it is `ANALYST` (views only) is not `usable`, whatever its status; the cursor hands
  the role on, because `/advertiser/info/` does not say it.
- **listIdentities**: `GET /identity/get/`, 100 rows, stages by `identity_type`: `TT_USER`; `BC_AUTH_TT` only
  with a `managerId`, sent as `identity_authorized_bc_id`; `CUSTOMIZED_USER`. `AUTH_CODE` left out; an
  `available_status` that is present and not `AVAILABLE` left out, and so is an identity with `is_gpppa: true` or `can_push_video: false`: no ad can
  be made with it. The rows stand in `identity_list`, those of the balance path in `advertiser_account_list`, not in `list`. `kind: 'identity'`.
- **The text of an identity id**: `<type>:<id>`, for `BC_AUTH_TT` `<type>:<id>:<bc id>`. `identityText(…)` and
  `readIdentity(text)` stand in identities.ts; anything else is `identity_shape`. TADTS08 uses them.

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
nohup setsid bash .tmp/tadt/verify.sh TADTS04 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tadt/verify-TADTS04.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tadt/verify-TADTS04.log
```

Repeat the last line until `VERIFY-END` shows. Only `VERIFY-END exit 0` counts; the report then holds the line
`Verify: exit 0 in <n> s`. The gate reads `.tmp/tadt/verify-TADTS04.json` and refuses a run that started before the last change in
the package: after any later edit there, run it again. A failing test outside this package (autobuild/CHAIN_E.md,
difference 12): run that file alone; when it passes alone, add a row to autobuild/FINDINGS.md (finding id with TADT in it: file, test,
runs, passes alone) and the same to the report, and run the full verify again, alone in the container (nothing else runs beside it), until it
ends with exit 0. Only a test that also fails alone, or the same test red in four full runs, is `STATUS: BLOCKED` with the outputs. Never
raise a limit, skip, loosen or repair another track's test.

## Done when

- the plan's fixture check passes: every operation of this step has build, answer and error fixtures with page and day, a complete `WIRE_NOTES` entry, and is out of `test/open.ts`
- each stage has a build and an answer fixture; paging ends at `nextCursor: null` and never gives back the cursor it got (tested over a made-up account list of three Business Centers)
- every account status of the enumeration has its `usable` in a test; an unknown one, null, and the role `ANALYST` are false
- identity texts go both ways; six malformed ones are refused
- the gate's commands under "Commands" exit 0, the full verify ran to its end, and the report has its `Verify:` line
- the report has `Not confirmed:` and `For the chain session:` ("none" when there is nothing), and `Rule 14:` when something generic was written or taken

## For the reviewer

You did not see the work. Open TikTok's pages yourself and compare every fixture with them, then the code with the fixtures, then the tests with the requirement. Walk the stages by hand with an empty first Business Center, a full page and a last page.
If you changed a file, run `pnpm test packages/ads-wire-tiktok` and the three `node tools/verify.mjs --only …` phases until they pass. You do not
run the full `pnpm verify`: this sentence replaces 'keep "pnpm verify" passing' of your prompt (nothing outside this package
imports it, and TADTS15 runs the full verify on the final code).

## Out of scope

- `manager.*` (TADTS13). `/oauth2/advertiser/get/`, which needs the app's secret (spec, "Decisions").
