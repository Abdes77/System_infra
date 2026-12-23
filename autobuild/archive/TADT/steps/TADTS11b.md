# TADTS11b · The lead notification and its signature

## Outcome

The server can check that a lead notification really comes from TikTok and learn which leads to fetch. The
address is open to anybody, so a wrong "true" lets strangers put leads into a customer's CRM.

## Read

- autobuild/SPEC.md, in Q41.917, `leadHook.read` and `leadHook.verify`; `WireLeadHook` in packages/ads-wire-tiktok/src/wire.ts
- docs/research/advertising-wire-tiktok.md: `leadHook`
- packages/ads-wire-tiktok/src/{answer,not-built}.ts, src/index.ts, test/support.ts, test/conformance.test.ts

## TikTok's pages

1806817494948930 (leads: "Validate payloads"), 1810521739537409 (section "Subscribe to leads", with a sample body), 1759978341579777 (the other signature, for
events of TikTok accounts), 1739092028876801 (subscribing).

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

- packages/ads-wire-tiktok/src/lead-hook.ts; its lines in src/index.ts, src/notes.ts, test/open.ts; test/lead-hook.test.ts,
  test/lead-hook.node.test.ts; fixtures in `test/fixtures/leadHook/`; the two document sections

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

- **verify(headers, body, secret)**: header **`x-open-signature`**, 64 lower-case hexadecimal characters: HMAC-SHA256 (`@noble/hashes/hmac.js`, `sha2.js`) over the
  **raw** body bytes and nothing else, key the app secret as UTF-8; compared in constant time over the full length (no early return on the first
  difference; say in a comment what is constant). False, never a throw, for: no such header, an empty secret, any other form of the value
  (upper case, a prefix, spaces, two values).
- **TikTok's two pages disagree** (this corrects Q41.917). Doc 1806817494948930, which is about leads, names `X-Open-Signature` over the payload. Doc 1759978341579777
  describes `Tiktok-Signature: t=<seconds>,s=<hex>` over `<t>.<body>`, but its example is an event of a TikTok account. Only the leads page is followed: a
  request with only `tiktok-signature` is false, however right that signature is. If this is the wrong one, notifications are refused and nothing false gets in.
- The leads page signs an "escaped unicode version of the payload" (`\u00e4` for ä). Whether the body arrives escaped is not said: use the raw bytes, never rewrite
  them; a body that arrives unescaped is then refused. The signature has no time in it, so only dropping known lead ids stops a replay: the note says
  that TADI does it.
- **read(body)**: `object` 1 and `entry` a list, else null. Per entry with an `advertiser_id`: `routeKind: 'account'`, `routeId` that id,
  `leadIds: [id]`; without one but with a `page_id`: `routeKind: 'form'`. `0` and empty are "without" (the sample has `library_id: 0`).
  Entries with `lead_source: 'DIRECT_MESSAGE'` are left out (out of scope), so the list may be empty. An entry that names neither
  account nor form, or has no id, makes the whole answer null, so that the caller can log it. Entries of one route may be joined;
  order kept, no id lost. Ids are numbers larger than JavaScript's safe ones on the page: they come out digit for digit.
- The body also holds the lead's answers (`changes`): `read` returns none of them and no text of them leaves the function.
- **Fixtures** for `leadHook` have the form that test/support.ts already knows (its first comment); that file and the conformance test are frozen.
- `WIRE_NOTES.leadHook` is `confirmed: false`: it names both pages and both headers, says which one is read and why, and that polling (`listLeads`) brings every lead
  if the reading is wrong; a TADT-5 line (a test lead, doc 1739047132614722, settles it).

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
nohup setsid bash .tmp/tadt/verify.sh TADTS11b > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tadt/verify-TADTS11b.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tadt/verify-TADTS11b.log
```

Repeat the last line until `VERIFY-END` shows. Only `VERIFY-END exit 0` counts; the report then holds the line
`Verify: exit 0 in <n> s`. The gate reads `.tmp/tadt/verify-TADTS11b.json` and refuses a run that started before the last change in
the package: after any later edit there, run it again. A failing test outside this package (autobuild/CHAIN_E.md,
difference 12): run that file alone; when it passes alone, add a row to autobuild/FINDINGS.md (finding id with TADT in it: file, test,
runs, passes alone) and the same to the report, and run the full verify again, alone in the container (nothing else runs beside it), until it
ends with exit 0. Only a test that also fails alone, or the same test red in four full runs, is `STATUS: BLOCKED` with the outputs. Never
raise a limit, skip, loosen or repair another track's test.

## Done when

- the plan's fixture check passes: every operation of this step has build, answer and error fixtures with page and day, a complete `WIRE_NOTES` entry, and is out of `test/open.ts`
- `verify` agrees with `node:crypto` over 200 made-up bodies, bytes that are not UTF-8 included (node test)
- at least fifteen refused headers, each false, a true `tiktok-signature` alone among them; a signature over the re-serialised body (other spaces) is false
- ids of 19 digits given as numbers and as text come out alike; the sample body of the page is read
- the gate's commands under "Commands" exit 0, the full verify ran to its end, and the report has its `Verify:` line
- the report has `Not confirmed:` and `For the chain session:` ("none" when there is nothing), and `Rule 14:` when something generic was written or taken

## For the reviewer

You did not see the work. Open TikTok's pages yourself and compare every fixture with them, then the code with the fixtures, then the tests with the requirement. Try to get `true` without the secret, and a throw or a slow answer from any header or body up to 1 MB.
If you changed a file, run `pnpm test packages/ads-wire-tiktok` and the three `node tools/verify.mjs --only …` phases until they pass. You do not
run the full `pnpm verify`: this sentence replaces 'keep "pnpm verify" passing' of your prompt (nothing outside this package
imports it, and TADTS15 runs the full verify on the final code).
This review was owed to Fable and runs on Opus: append to autobuild/FABLE_OWED.md the line
`- TADT TADTS11b: independent review of the signature check of TikTok's lead notification (the only thing between an open address and the CRM) (was fable high, ran on opus high) — commits: <sha of "TADTS11b: …">, review commit of TADTS11b`
(`git log --format=%h --grep='^TADTS11b: ' -1`). This brief allows you that one line there; the gate looks for it.

## Out of scope

- The open route, its limits, dropping repeats (TADI). Subscribing (absent by Q41.902).
