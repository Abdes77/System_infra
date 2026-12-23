# TADTS13 · The Business Center: accounts and moving money

## Outcome

Our Business Center can open an account for a customer, find it again when the answer was lost, read what is on
it and move money to it or back. The balance is the one true hard limit TikTok has, and a transfer sent
twice is money twice.

## Read

- autobuild/SPEC.md Q41.908 (transfer), Q41.919; docs/design/part-41.md 4.4 (last paragraph but one) and 4.8 (small steps)
- docs/research/advertising-wire-tiktok.md: the four `manager.*` sections
- docs/research/advertising-managed-accounts.md section 4
- packages/ads-wire-tiktok/src/{bc-accounts,request-id,amount,account-of,names}.ts, src/vendor/words.json, test/support.ts

## TikTok's pages

1739939020318721, 1739939106470913, 1739939095321601, 1883256234796033 (industries), 1792849810925569 (transactions, for the note).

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

- packages/ads-wire-tiktok/src/manager.ts, src/bc-accounts.ts (additions); its lines in src/index.ts, src/notes.ts, src/vendor/words.json,
  test/open.ts; test/manager.test.ts; fixtures in `test/fixtures/manager.<name>/`; the two document sections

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

Our Business Center is `ctx.accountId` and goes out as `bc_id`; `ctx.managerId` is not used.

- **createAccount**: `POST /bc/advertiser/create/`: `advertiser_info` `name` (at most 100, `too_long`), `currency`, `timezone`, `type: 'AUCTION'`;
  `customer_info` with the key from words.json (`companyName`: TikTok's `company`) from `legalName` (at most 255), `industry_id` from `trade`
  (digits only, else `industry_needed`; the old field `industry` never), `registered_area` from `country`
  (France, Brazil, Mexico, China and Hong Kong are `not_supported`: they need documents and fields the contract lacks); a `timeZone` without a Region/City name
  (`Etc/…`) is `not_supported`: TikTok's table has none;
  `qualification_info.promotion_link` from `websiteUrl` (at most 255); `contact_info.number` from `phone` when there is one; `billingId` as
  `payment_info.payment_portfolio_id`, left out when null. No request key exists: the note says that a lost answer is read back with
  `findAccounts`. TikTok refuses `qualification_info` for a Business Center of type `DIRECT`: ours is an agency; the note says so. If the
  answer says that linking the portfolio failed, the account exists: success, and the note tells how it shows.
- **findAccounts**: the list of bc-accounts.ts with `keyword` the marker, filtered again by the exact marker in the name; `marker: null` lists all.
- **readBalance**: the same path with the account id as keyword; the row whose `advertiser_id` is exactly the account; none is `notFound`, two
  pages cannot happen for one id but are an error, not a guess. `balanceMinor` is `account_balance`, the higher of TikTok's readings, so that
  the ceiling counts too much and never too little (Q41.919); the note says which balance fields were left aside and why. **Any** payment
  portfolio makes the balance doubtful, not only a `SHARED` one: the page says the figures are then the portfolio's. A row with a `payment_portfolio_id` that is
  neither null, empty nor 0, or with a `payment_portfolio_type`, is an error of class `billing`, code `shared_portfolio` for `SHARED`, else `payment_portfolio`.
- **moveBalance**: `POST /bc/transfer/`, `transfer_level: 'ADVERTISER'`, `transfer_type` `RECHARGE` above zero and `REFUND` below, `cash_amount` the
  absolute amount, 0 `amount_zero`; `request_id` by `requestId32`. No `amount_info`, `grant_amount` or `payment_portfolio_id`.
  `deltaMinor` that is no whole safe number is `amount_invalid`; `accountId` by `checkId`.
- **What counts as success**: `code` 0, at least one entry in `transaction_infos`, `data.advertiser_id` equal to `input.accountId`, `data.bc_id` equal to
  `ctx.accountId` (both come as numbers: compare as text), and in no `payee_account` or `remitter_account` that is not null an `ADVERTISER` or `BC`
  other than these two. Anything else is `unknown`. 40050 is class `conflict` with outcome `unknown`: the first transfer may have been made (error
  fixture). `effect: 'change'`.
- `WIRE_NOTES['manager.moveBalance']` says word for word: "An answer that is lost is never sent again: read the balance and the transaction
  list first." and that TikTok's protection against repeats lasts 30 minutes and only for approved partners; also the minimum amount
  (`min_transferable_amount`) and that a refund needs hours without spending (research document).
- `WIRE_NOTES['manager.createAccount']` says that TikTok's pages disagree on a new account's spending limit (monthly or none).
- `accountOf` of a transfer is the Business Center, though the body names the customer's account too (Q41.908): test it. Write under `For the chain
  session:` that therefore nothing in the design's transport compares the **credited** account with the tenant; whoever calls must (TADM).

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
nohup setsid bash .tmp/tadt/verify.sh TADTS13 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tadt/verify-TADTS13.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tadt/verify-TADTS13.log
```

Repeat the last line until `VERIFY-END` shows. Only `VERIFY-END exit 0` counts; the report then holds the line
`Verify: exit 0 in <n> s`. The gate reads `.tmp/tadt/verify-TADTS13.json` and refuses a run that started before the last change in
the package: after any later edit there, run it again. A failing test outside this package (autobuild/CHAIN_E.md,
difference 12): run that file alone; when it passes alone, add a row to autobuild/FINDINGS.md (finding id with TADT in it: file, test,
runs, passes alone) and the same to the report, and run the full verify again, alone in the container (nothing else runs beside it), until it
ends with exit 0. Only a test that also fails alone, or the same test red in four full runs, is `STATUS: BLOCKED` with the outputs. Never
raise a limit, skip, loosen or repair another track's test.

## Done when

- the plan's fixture check passes: every operation of this step has build, answer and error fixtures with page and day, a complete `WIRE_NOTES` entry, and is out of `test/open.ts`
- the four manager operations are out of `OPEN`; the conformance test passes for them
- transfers whose answer names another account, another Business Center, or no transaction are `unknown`, 40050 too
- `test/manager.test.ts` has a describe `money moves once and the right way`: both signs, 0, the largest safe amount (refused as `amount_precision`: the JSON number would lose a cent, autobuild/reports/TADTS03.md), a currency without decimals, the same `requestId` twice gives the same body
- `company` stands in no code file; `node tools/checks/no-crm-code.mjs` exits 0
- a test proves that every address field the wire does not send (`street`, `city`, `region`, `postalCode`, `identityId`) is named in the note
- the gate's commands under "Commands" exit 0, the full verify ran to its end, and the report has its `Verify:` line
- the report has `Not confirmed:` and `For the chain session:` ("none" when there is nothing), and `Rule 14:` when something generic was written or taken

## For the reviewer

You did not see the work. Open TikTok's pages yourself and compare every fixture with them, then the code with the fixtures, then the tests with the requirement. For `moveBalance` try: a wrong sign, an amount rounded up, an answer that reads as not applied although money may have moved, another account credited than asked.
If you changed a file, run `pnpm test packages/ads-wire-tiktok` and the three `node tools/verify.mjs --only …` phases until they pass. You do not
run the full `pnpm verify`: this sentence replaces 'keep "pnpm verify" passing' of your prompt (nothing outside this package
imports it, and TADTS15 runs the full verify on the final code).
This review was owed to Fable and runs on Opus: append to autobuild/FABLE_OWED.md the line
`- TADT TADTS13: independent review of moving money: direction and amount, a lost answer never sent again, the right account credited (was fable high, ran on opus high) — commits: <sha of "TADTS13: …">, review commit of TADTS13`
(`git log --format=%h --grep='^TADTS13: ' -1`). This brief allows you that one line there; the gate looks for it.

## Out of scope

- When and how much to move, the transaction list (TADM). Closing an account (absent by Q41.902).
