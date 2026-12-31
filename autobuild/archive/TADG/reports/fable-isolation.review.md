## Review: `packages/ads-wire-google`, isolation between advertising accounts and credentials in requests

**Verdict.** I found no way to make a request that `accountOf` reports as account A touch or read account B, and no credential that reaches an error, a message or a cursor. Six findings remain: one medium (availability and false isolation alarms, no account crossed) and five low (second-net gaps). I judged from the code and real runs before reading any report. The repository is unchanged (`git status` clean).

Scratch scripts are in `/tmp/claude-0/s/192635253462/scratchpad/fable-a/` (`t2.mts` to `t10.mts`, run with the repository's `tsx`). `pnpm test` on `account-of.test.ts` and `attacks.test.ts` passed, 106 tests.

### Findings, most serious first

**1. Medium. A visitor's click id makes the transport refuse the whole `sendResults` request as "another account".**
- **Where:** `src/results.ts:90-99` (`clickIdOf`), sent at `:163`.
- **Input (ran):** one result with `clickIds.gclid = "customers/7/x"`. The wire builds it and `accountOf` says A. The transport's own look (`transport/accounts.ts:361`, `readWhole`) reads account `7`, so `checkAccount` answers `other_account`: nothing is sent and the wrong-account staff alarm is raised.
- **Second input (ran):** `gclid = "{{secret:oauthAccessToken}}"`. The transport's `checkRequest` throws `a placeholder in the body` (`transport/request.ts:160`).
- **Why it matters:** the click id comes from the address a visitor opened, so someone with no account can hold back a batch of up to 450 results and raise isolation alarms at will. The gate does not fill placeholders in a body, so no token leaks.
- **Smallest repair:** in `clickIdOf`, skip an id that is not in Google's alphabet (for example `/^[A-Za-z0-9_.~%=+-]+$/`), as `isPersonal` already skips. The next id or the hashes then count, or the result gets `no_match_key`.
- **Test:** results with those two ids beside a good one. The body holds neither text, the bad result gets its own refusal, the good one is sent, and `checkRequest` and `checkAccount` of the transport pass.

**2. Low. Reads take rows whose resource names say another account.**
- **Where:** `src/objects/rows.ts:122, 144, 179, 216`; `src/figures.ts:155-181`; `src/leads.ts:58`; `src/conversions.ts:36`; `src/accounts.ts:53`. Only `campaignBudget`, a lead's `asset`, `adGroup`, `adGroupAd`, a `billingSetup` and `customer.id` are held against the account (`read.ts:90`).
- **Input (ran, on the package's own fixtures):** every `customers/1234567890` in an answer replaced by `customers/7777777777`, plain ids unchanged. Read as success with the identical value:

  | Operation | Still success |
  | --- | --- |
  | `readFigures` | 8 of 13 (ad group, ad, keyword levels; campaign without budget) |
  | `listObjects` | 5 of 18 |
  | `getObject` | 4 of 10 |
  | `findByMarker` | 2 of 8 |
  | `listLeadForms` | 2 of 2 |
  | `listConversions` | 1 of 1 |
  | `manager.findAccounts` | 4 of 4 |
  | `readAccountBudget` | 1 of 11 |
  | `readSearchTerms` | 0 of 2 |
  | `listLeads` | 0 of 6 |

- `getAccount` holds through `customer.id`. All changes hold (`madeIn`, `failureIn`, exact name in `change.ts`).
- **Why it matters:** the address pins the account, so this only bites if an answer is mixed up upstream; the spending figures are the least protected.
- **Smallest repair:** one helper in `read.ts` that every search read calls. Each `resourceName` directly inside each object of a row must be `customers/<account>` or start with `customers/<account>/`. Names that do not start with `customers/` pass. `listAccounts` uses the account of its turn.
- **Test:** widen `attack: a row that names a budget, a form or an ad of another account` to every `resourceName` of every answer fixture of every read, each expecting `unknown`.

**3. Low. The wire's "reads like an account" is narrower than the transport's, and placeholder text is not refused.**
- **Where:** `src/create/criteria.ts:86-91` (`isKeyword`) with `src/ids.ts:151-156` (`accountNamed`), against `transport/accounts.ts:361` (`/^\s*customers\/[\d%]/i`).
- **Input (ran):** keywords `"customers/5 stars"`, `"customers/24h support"`, `"customers/7:x"`, `" customers/5x"`. `accountNamed` gives null, the keyword is sent, `accountOf` says A, and the transport answers `other_account` for the whole list, with an alarm. Q41.617 wants only that text kept back with `keyword_not_valid`. The same holds for negative keywords of `createCampaign`.
- **Input (ran):** `{{secret:` in a keyword, headline, campaign name or `findTargets` query builds a request, and the transport throws.
- `WIRE_NOTES` already says that a whole text like `customers/5/…` stops a request, so that part is known.
- **Smallest repair:** make `accountNamed` match at least the transport's form (`customers/` then a digit or `%`, whatever follows). Add one shared check of sent texts that also refuses `{{secret:`.
- **Test:** each of the texts above as one keyword among good ones gets `keyword_not_valid`, the others are sent, and the transport's `checkRequest` and `checkAccount` pass.

**4. Low, conditional. `findAccounts` takes a marker anywhere in a name, in the one list that spans all tenants.**
- **Where:** `src/manager.ts:55` (`LIKE '%[marker]%'`) and `:61` (`name.includes`).
- **Input (ran):** `createAccount` builds `descriptiveName: "Evil [vvvvvvvvvvvv] Ltd [xxxxxxxxxxxx]"`, because `checkNamed` only asks for the end. `findAccounts({ marker: 'vvvvvvvvvvvv' })` then returns that account.
- **Why it matters:** the caller adopts accounts from this list, and the name holds text the tenant wrote. It is exploitable only if one tenant can know or predict another's account marker; the code that makes markers is not built yet, so I could not check that.
- **Smallest repair:** keep only names that end with ` [<marker>]`, which is what `createAccount` writes. Optionally `checkNamed` refuses a second `[<12 marker characters>]` in a name.
- **Test:** the name above is not returned for `vvvvvvvvvvvv` and is returned for `xxxxxxxxxxxx`.

**5. Low. The lead form's key is cut from an error only when Google repeats it exactly.**
- **Where:** `src/leads.ts:105-118` (`withoutKey`).
- **Input (ran):** key `K3y/"with\quotes<&>é`, status 400. Exact and JSON-quoted echoes are clean. The key comes through in `message` and `field` when echoed URL-encoded, in upper case, cut to its first 8 characters, HTML-escaped, or in another Unicode form.
- **Why it matters:** whether Google ever writes it that way is not known. The existing test only tries exact echoes.
- **Smallest repair:** for a refused `createLeadForm` with `notify`, give Google's class, code and field path but a fixed message, and drop a `field` that is not a path of names.
- **Test:** the five echo forms above in `message`, `status`, `fieldViolations` and `fieldPathElements` at 400, 403 and 500; no 6-character piece of the key in the answer.

**6. Low. `accountOf` is not the whole check by itself.**
- **Where:** `src/account-of.ts:80-105`.
- **Input (ran):** all of these report A:
  - header `login-customer-id: B` or `linked-customer-id: B` (no header is read, though the frozen contract says "URL, headers and body");
  - a nested `{"x":{"customerId":"B"}}` (only the top level is looked at);
  - a text `customers/B:x`;
  - a Data Manager `loginAccount` of B.
- The wire builds none of these, and the transport catches each (`accounts.ts` `MEMBERS`, `HEADERS`; `reach.ts`). The TADGS15b review left the header point knowingly.
- **Smallest repair:** `accountOf` throws for a header other than the three `request.ts` writes, and for `customerId` or `customer_id` at any depth.
- **Test:** the four requests above throw.

### What held
- **Addresses, bodies and login header:** 3,912 hostile values at every text place of 33 operations gave either a `TypeError`, a throw of `accountOf`, or account A; B never reached an address, a login header or a resource name.
- **`accountOf` on hand-made requests:** 21 address spellings; duplicate, re-escaped and reordered JSON members; BOM; names in other scripts, with hyphens, invisible characters and `%2F`; all Data Manager variants. It is null only for the `GET` of the account list.
- **Queries:** quotes, backslashes, brackets and control characters in `findTargets`; markers, days, time zones, and ids of the context.
- **Cursors:** forged, re-encoded and cross-list cursors. A forged `listAccounts` cursor does choose address and login, but the tenant's door and the manager's door refuse it; only discovery, with the tenant's own sign-in, sends it.
- **Answers to changes:** another account in a result is `unknown` everywhere.
- **Secrets:** token shapes in every error text; no query selects the form's secret; the notification's key and `form_id` with doubled members.

My system prompt names me as Claude Fable 5.2 (`claude-fable-5-2`); I have no other way to verify it.