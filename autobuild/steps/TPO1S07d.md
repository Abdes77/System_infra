# TPO1S07d · What a request is, and whose account it names

## Outcome

Everything the door of TPO1S07 has to know of a network and of a request is there, pure and tested: the table of the networks, the request built from a closed list of operations, our own reading of the
account a request names, its class of price, and when an answer means a dead sign-in. The one real wire there is, Google's (`@erp/posts-wire-google`, track TPO12), is entered and passes. Nothing is sent yet.

## Read

- autobuild/SPEC.md Q58.106; docs/design/part-58.md 3.1, 7.2, section 9 cases 1, 3
- packages/posts/src/wire.ts (the contract; it differs from design 7.2 and is the truth), packages/posts/src/index.ts, rules.ts (`price`), rules/x.json
- docs/research/posts-sign-in.md: "Dead sign-in, lost page, missing right", "Listing", "For the wires"
- packages/posts-wire-google/src/{index,errors,account-of,accounts,request}.ts; docs/ARCHITECTURE.md, "Posts on channels: the wire for Google Business Profile", from "Whose place" on
- packages/server/src/connectors/send/{request,page,page-tokens}.ts (`addressParts`, `queryMembers`, `memberName`; the codes of `pageToken`); packages/server/src/advertising/transport/accounts.ts, `checkAccount` (advertising's own second look: the form)

## Owns

- packages/server/src/posts/{requests,accounts,answers,wires,seams}.ts, packages/server/src/posts/channels/networks.ts; packages/server/test/posts/{requests,accounts,answers}.test.ts; in the scan of TPO1S01 (packages/server/test/connectors/send/importers.test.ts) a row for each of `posts/{requests,accounts,answers}.ts` in its table of who may take which part (TPO1S01b): `request.ts` and `page-tokens.ts` only
- packages/server/package.json, pnpm-lock.yaml and .dependency-cruiser.cjs: **`@erp/server` may import neither `@erp/posts` nor `@erp/posts-wire-google` today**. Two dependencies, two lines (`T('posts')`, `T('posts-wire-google')`), and two rules: only
  `packages/server/src/posts/fake/**` and tests may import `@erp/posts/stand-in`, and only `packages/server/src/posts/wires.ts` and tests a package `posts-wire-*` (DECISIONS line)

## Do not change

- packages/posts/**, packages/posts-wire-google/** (what Google's addresses, answers and codes are stands there and in docs/research/posting-google.md, and is not written a second time), connectors/send/** (a gap there: report it and take the smallest change; `moved-golden.json` stays as it is). No database, no gate, no token in this step.

## What to build

**networks.ts**: per network its connectors (`meta_social`, and `meta_ads` for reuse, for Facebook and Instagram; `linkedin_social`; **`google_social`** for Google Business; none yet for TikTok, X,
YouTube), its vendor key, its feature, `needs`, and its hosts, read by one function `hostsOf(network)`: a closed table, to which only the fake of TPO1S07c can add; Google Business has the three API hosts of TPO1S05.
**`needs` exists for Meta's two connectors only** (`{ must, wanted }`, the one list; TPO1S06 and TPO1S08b ask Meta against it): `must` holds the permissions of design 3.1, `wanted` holds `business_management`: it belongs into the
configuration, but Meta's pages say once "required" and once "may be required", so its absence refuses nothing. For every other network `needs` is null and `granted` is not asked: the scopes asked for are what was given. State: `ready`; `not_configured` (the connector has no client); `not_built` (no connector, or **no wire yet**: Facebook, Instagram and LinkedIn until TPO10 and TPO11). Google Business has connector and wire: `ready` once its client is there. A network of the seam below is `ready`. The vendor keys are words of this table: it imports nothing of connectors/send (the scan counts a type too); `transport.ts` hands them to the sender, which refuses an unknown one. The other files take the pure parts by themselves (`request.ts`, `page-tokens.ts`), never `index.ts`, which brings the gate along. **wires.ts**: `wireOf(network)`, with one entry, `google` of `@erp/posts-wire-google`; TPO10 and TPO11 add theirs.
**A network's name is never a connector's key.** `google_business` is the network, its feature and its vendor key; its connector is `google_social`. A connector `google_business` is track TADQ's and belongs to advertising: it reads a profile, and no post may leave with it. So the connector of a network comes from this table alone, and the network of a connection from its connector through this table, never by comparing the two words.
Whether a connector is **a posting one** is one function here: its definition names the feature `posts.core`. So a `meta_ads` that posting reuses is none, nor is TADQ's. TPO1S08b, TPO1S09d and TPO1S13 ask it.
Real vendors' tables only: `google_business` has a closed list of query names, `pageSize`, `pageToken`, `readMask`, and `updateMask` with `PATCH` only: what its wire writes. Google also reads system parameters there.

**requests.ts: the server builds the request, nobody hands one in.** `Ask` is a closed union, one member for each operation of `PostWire`, with that operation's arguments and nothing else: `accounts` (`page`); `granted` (no argument, as in the contract); `facts`; `prepare`, `publish`, `look` (`plan`, `done`,
`step` or `key`); `edit`, `remove` (`externalId`, `text`); `comments` (its own operations; `fields.read` takes the account as its third argument); `figures` (`ids`). `requestOf(wire, account, ask)` calls the wire's function of that name. So the operation is never a caller's word beside a request that does something else. **An operation the wire does not have is `not_offered`**, never a throw and never `wrong_account`: `granted`, `facts`, `edit`, `remove`, `figures`, `comments` and its parts are optional in the contract.
**A wire that throws while it builds** has sent nothing and accused nobody: `not_buildable`, with neither its words nor the alarm. Google's does so for an offer that is over, a post of another place, a second picture; `publish` can where `prepare` did not, since `now` moved on. **A customer may write `{{secret:` into a post.** Google's wire hands the text on, and the sender refuses such a body (`checkRequest`): rightly, but it would look like an attack. So a body that holds it is `bad_text`, without the alarm, when a text of the `Ask` holds it too, else it is refused like any other fault.
The wire can still be wrong, so the answer is checked:
- A **reading** operation (`accounts`, `granted`, `facts`, `look`, reading comments, `figures`) takes `GET` only; a network whose page wants another method gets a row in a closed table, by path (empty now). `prepare` may read or send, or answer null: ready to publish.
- At **every** vendor a query member that names a credential or a method is refused: `access_token`, `oauth_token`, `oauth2_access_token`, `key`, `method`, `$httpMethod`, `x-http-method-override`, read with `memberName` (today only Meta's `access_token` is refused, and Google's rule holds for the vendor `google` alone).
- **The class of price**: `read` for the reading ones; for `publish` `postWithLink`, and the lower `post` only when it is **certain** that no link goes out: `plan.link` is null and `text` and `title` hold no point or colon between two signs that are not white space (also the wide forms `．`, `。`, `：`). `acme.com` without
  `https://` becomes a link too; "3.5" pays the higher price, which is the safe side (`addressesIn` of `@erp/posts` is not exported). Every other operation has no class: with a price it is `cost_unknown`.

**accounts.ts: our own look at whose account a request names**, one reader per network, which does **not** use the wire. The wire's `accountOf` must say the row's `external_id`, sign for sign, **and** our reader must agree. It answers the accounts named, `object`, or `unknown`:
- Meta: the first number of the path after the version, up to `_`, and every member `page_id`, `from`, `target_id` and `ids` of query and body (form or JSON), read with `memberName`, each value up to `_`; a `batch` is refused. LinkedIn: every whole value `urn:li:organization:<n>` in path, query and JSON body, percent-decoded, in a list too; the text of the post itself (`commentary`) is not searched. Google: `accounts/<a>/locations/<l>`, both halves the row's; `facts` alone names `locations/<l>` without an account. **The wire of Google compares no account** (its `accountOf` answers the place alone, TPO12), so a wrong `accounts/<a>` beside the right place is found here or nowhere. The pretended networks:
  `?account=`, by a reader that the seam or the fake of TPO1S07c hands in. TikTok, X, YouTube: `unknown` until their track writes theirs.
- **Every account named must be the row's** `external_id`, or its `parent_external_id` where the network's row in the table allows it (Instagram's Page; Google's account). One other among them: refused.
- `object`: the address names a post, a comment or a draft and no account. A closed table says for which operations of which network that may be (never `publish` of a new post); then the wire's `account` member must be the row's, and at Meta the request goes with the token of the row's own Page.
- **`unknown`, a reader that throws, or two words that differ: refused.** `accountOf` gets a copy of the request; null, `undefined`, an empty text or a throw is refused too.
- **`accounts` and `granted` are for the sign-in and name no account** (the contract of `accountOf` in wire.ts): there `accountOf` must answer null, anything else is refused, and our reader is not asked; Google's list of places names a parent that is no channel. They are held by `GET`, the hosts and the refused query names
  instead. A request with `uploadOf` is the only other one without an account (TPO1S07b).
- For Google this step does what TPO10 and TPO11 do for theirs: read the rule again against the wire's own requests, and fill its rows of the two tables. `Plan changes needed:` names the two.

**answers.ts.** **What is a dead sign-in is decided here, not by the wire alone** (one function, `deadSignIn`): the class `sign_in` of a wire goes on only when the answer itself says so.
- Meta: a code of a dead token (102, 190, 459, 483), **read with its subcode, never 190 alone**: 190 with 492 ("no appropriate role on the Page"; `page.ts` does not export its number, so it stands here again) becomes `refused`, `account_missing`: it concerns this
  channel only. 190 with 2069032 (a Page's token is wanted; read by TPO10) is our mistake: `refused`, `wrong_token`. A 401 whose JSON body has no `error.code` counts as dead; the pretended networks answer so (`{ "refused": "signed_out" }`). Codes 10 and 200 to 299 (a right is missing) and the throttling codes are never `sign_in`.
- **A body that is no JSON says nothing**, at every network: with 401, 404 or 429 too the answer is `unclear` (a proxy on the way can write such a page), and a wire that says otherwise is not believed. TPO9's wires read it so.
- LinkedIn and Google: status 401 only. 403, 426 (old version header), 429 (also Google's quota of 0) and 500 are never `sign_in`, at no network. A `sign_in` that this function denies and does not name above is `unclear`.
- **The answer to a request that carried no token is never `sign_in`**, at no network, whatever the wire or the status says (an upload to an address that has run out answers 401): a 401 there is `refused`, `address_gone`, a code of our table, **by its status alone**, also when its body cannot be read and the wire says `unclear`. The function is told whether the token went along.
- **Reading a Page's token is judged by the same rules**, by a pure function `pageRefusal(status, code, subcode)` that TPO1S07 hangs into `sendAsPage` as `pageRefused` (TPO1S01b) (whose own `no_account` stands for no role, no right and every other code): a dead token, or 401 without a code, is `sign_in`; 190 with 492, or status 200 without the field, is `refused`,
  `account_missing`; the codes 10 and 200 to 299 are `refused`, `permission_missing`, which turns nothing; anything else is null and turns nothing. It gets no body, so here alone a 401 that is no JSON counts as dead too, as `page.ts` has it (DECISIONS line).
Write these rules and those of "For the wires" of the research page as the comment of `wires.ts`: Google's is read against it now (a difference: report it, the stricter side holds), those of TPO10 and TPO11 later. `Plan changes needed:` names the two: `facts` for **every** network that lists accounts. And TPO6: `fields.write` replaces the whole list at the network, so it writes the fields it read together with its own, and nothing after `unclear`.
An error code of a wire counts only when it fits `^[a-z][a-z0-9_]{0,39}$` and stands in our table, else `unclear`, which is `lost`: a wire that hands on a piece of an answer could hand on a token. The table holds the codes of the pretended networks and of Google's wire too, written out; a test reads them from packages/posts/src/stand-in/refusals.ts and `CODES` of packages/posts-wire-google/src/errors.ts (no entry of either package exports them) and finds each.

**Seams for tests**, `posts/seams.ts`: only X has a price and X has no connector yet, so without them nothing can test a price. `setPostNetworkForTests(network, { connector, wire, hosts, price, vendor, accountsIn } | null)`: `vendor` is a key that has a rate, such as `meta` (the purposes of 5804 are `x` and `pictures`, and
`takeSlot` throws for the key `x` until TPO15 gives it a rate); `accountsIn` is the reader of its addresses. It has two members more from the start, which nothing reads in this step: `upload`, the row of its upload place (TPO1S07e), and `form`, whether a form in parts may go to it (TPO1S07b). And `postSeams`, a list of replaceable points by name with `setPostSeamsForTests(partial | null)`; TPO1S07, S08, S09 and S11 add theirs. Both setters throw unless `APP_ENV` is `test`, as `setEgressForTests` does.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole took 111 minutes here with two test workers (6,673 s), and a background command lasts 120 at most, so **expect it to be cut off once**; that is no failure.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S07d >> .tmp/verify-TPO1S07d.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S07d.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes: `timeout 590 sh -c 'while pgrep -f "[t]po1-verify.mjs TPO1S07d" >/dev/null; do sleep 10; done'; tail -3 .tmp/verify-TPO1S07d.log`.
  **Only a run that was cut off goes on** (time limit, restart, signal): nothing runs any more and the log does not end with an `exit` line, or ends with `exit 143`. Start the same command again: it goes on with the missing parts, and repeats nothing that is green. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S07d.md`, alone on its line.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S07d: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. The review of TPO1S07 reads this step again. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. Write a wire whose `accountOf` lies, one that answers a sending request to a reading question, and one that hides an account in a member nobody reads. Is there an address of a real network where our reader finds the row's account although another one is acted on?
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes about 111 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S07d.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S07d.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- per network (Meta, LinkedIn, Google, pretended) a wire with a **lying** `accountOf` that answers the row's id: another account in the address, in the body (at Meta each of the four members), in both, percent-encoded, in a list, as the parent; only `account` set while the address names another: refused each time; an honest one passes
- **the real `google`**, through `requestOf`: both levels of `accounts`, `facts`, `publish` of each topic, `look` by id and by list, `edit`, `remove` pass; the same with another `accounts/<a>` in the address, with another place, or with `updateMask` at a `GET`: refused; its `prepare`: ready; a post of another place, an offer that is over: `not_buildable`; `{{secret:oauthAccessToken}}` in the text: `bad_text`; in a body whose `Ask` lacks it: refused as a fault
- `accountOf` throws, answers nothing, or changes its request; TikTok, X and YouTube without a reader: refused; an object's address with `publish`: refused
- `accounts` (also Google's `accounts/<a>/locations`) and `granted` pass; one whose `accountOf` names an account, that is no `GET`, or that has a refused query name is refused
- each optional operation on a wire without it, a part of `comments` too: `not_offered`; `granted` calls the wire without an argument; a network without a wire is `not_built`, one of the seam `ready`; `look`, `facts` and `figures` of a wire that answers its `publish` request: refused; an operation outside the list: `TypeError`
- each credential and method name in the query, plain, in capitals, percent-encoded, with `[0]`, at Meta, LinkedIn and Google: refused; at Google any name outside its list
- `acme.com`, `ACME.COM/x`, `www.acme.com`, `acme。com`, a link in the title, a `link`: `postWithLink`; "Open today": `post`
- a wire that calls everything `sign_in`: Meta 190/492 is `account_missing`, 190/2069032 `wrong_token`, 190/463 and 190 without a subcode `sign_in`; Meta 10, 200, 4 and 80001, LinkedIn 403, 426, 429, 500, Google 403 and 429 are not `sign_in`; 401 with JSON is, 401, 404 and 429 with an HTML page or an empty body are `unclear`, and 401 without a token is `address_gone` at every network, whatever its body; `pageRefusal` for the same Meta codes, for 401 without a code, status 200 without the field, and code 100 (null)
- the seams throw outside `APP_ENV=test`; an import of `@erp/posts/stand-in` outside its places fails the check; over the whole table: each connector named is registered under that key, none is called like a network, and the posting ones are `meta_social`, `linkedin_social`, `google_social`

## Out of scope

- Sending, features, switch, status (TPO1S07); the pretended networks (TPO1S07c); the wires of Meta and LinkedIn (TPO10, TPO11).
