# TikTok and the money of a managed account: transfers, room, closing, trades

For TADMS07 (`packages/ads-wire-tiktok/src/transactions.ts`) and its fixtures. Requirements: Q41.1212, Q41.1206. It adds to
`docs/research/advertising-wire-tiktok.md` (track TADT, on `origin/claude/final-build-tadt` until TADT reaches `main`): the shared
request and answer form, amounts and rate limits are there, under its head; so are the short entries for these paths under
"Paths this package does not have" and `manager.readBalance`, `manager.moveBalance`. Nothing of that is repeated here.

**How it was read.** The five pages were read on 23 December 2026, without signing in, as the JSON text TikTok's portal loads
(`…/gateway/api/doc/client/node/get/?doc_id=<id>&language=ENGLISH`). All five answered. **Nothing was tried against TikTok.**
"Confirmed: yes" means TikTok's page says so; "Confirmed: no" means it does not, and what stands there is our choice or a reading
of an example. Quoted text is the page's.

**Fixtures.** Ids, names and times are made up in place of the page's placeholders (`{{transaction_id}}`, `LOG_ID`). Every path
starts with `https://business-api.tiktok.com/open_api/v1.3`. A request is written as its parts; on the wire `filtering` and
`fields` in a query are JSON text.

## Transactions

Page: https://business-api.tiktok.com/portal/docs?id=1792849810925569
Page: https://business-api.tiktok.com/portal/docs?id=1739939095321601
Read: 2026-12-23
Confirmed: no (the fields and the list of types: yes; which type is a transfer: the page does not say)

`GET /bc/account/transaction/get/`

### The types

The page's whole text for a type is the sentence quoted; it has no other description. **It says of no type that it is money
moved between a Business Center and an account.** `transfer` is the member of `TransferEntry` (contract section 6, point 14).

| `transaction_type` | The page's sentence | Verdict | `transfer` | Passed on |
| --- | --- | --- | --- | --- |
| `INCREASE_BALANCE` | "Increase of balance." | **transfer** (Q41.1212) | true | yes |
| `DECREASE_BALANCE` | "Decrease of balance." | **transfer** (Q41.1212) | true | yes |
| `ADD_BALANCE` | "Add balance." | **not said** | false | yes |
| `CANCELLATION` | "Cancellation." | **not said** | false | yes |
| `REFUND` | "Refund." | **not said** | false | yes |
| `RETURN_OF_REMAINING_BUDGET` | "Return of remaining budget." | **not said** | false | yes |
| `BILL_PAYMENT` | "Bill payment." | **not a transfer** | false | no, left out by name (the brief of TADMS07; the page does not say whether it moves the balance) |
| `PROMOTION_ISSUED` | "Issued promotion, which indicates the issuance of ad credit." | **not a transfer** | false | yes |
| `PROMOTION_EXPIRED` | "Expired promotion, which indicates the expiration of ad credit." | **not a transfer** | false | yes |
| `CARD_VERIFICATION` | "Card verification." | **not a transfer** | false | yes, unless `amount_type` is `OTHER` |
| `CARD_VERIFICATION_REFUND` | "Card verification refund." | **not a transfer** | false | yes, unless `amount_type` is `OTHER` |
| `ORDER_CREATION_PAYMENT` | "Order creation payment." | **not a transfer** | false | yes |
| `ORDER_EDIT_PAYMENT` | "Order edit payment." | **not a transfer** | false | yes |
| a value not in this list | (none) | **not said** | false | yes |

- The verdict for `INCREASE_BALANCE` and `DECREASE_BALANCE` rests on Q41.1212, which names them, not on a sentence of the page.
  What speaks for it: the page of `/bc/transfer/` says a transfer at account level makes "two transaction records, one at the ad
  account level and one at the Business Center level", both found in this list; the BC example of this list shows a
  `DECREASE_BALANCE` without invoice and tax beside an `ADD_BALANCE` with both; the Payment Portfolio example shows an
  `INCREASE_BALANCE` without invoice. What speaks against it: that `INCREASE_BALANCE` carries tax, and no example shows either
  type at the level of an account.
- **The two mistakes are not alike.** A transfer of ours under another name goes to a person: the strict side. But if TikTok lists
  something else as `DECREASE_BALANCE` (advertising cost, tax), it would count as money that came back and free it to be sent
  again: the danger of contract section 6, point 14. So a real transfer each way, and an account that has spent, are looked at in
  this list before `deposits.on`.
- **`ADD_BALANCE` is not to be taken for a transfer.** The page's account-level example shows it with `invoice_id`,
  `serial_number` and tax, which looks like money bought from TikTok, not money moved from our Business Center. Should TikTok list
  our own transfer under this name, it is not matched and a person looks: the strict side.
- `REFUND` here is not the `transfer_type: REFUND` of `/bc/transfer/` (our request to take money back), and the
  `transaction_type` in the answer of `/bc/transfer/` is another field (`CASH`, `GRANT`, `CREDIT`).
- `transaction_id` is the same id that `transaction_infos` of `/bc/transfer/` answers ("you can map the transactions"). A
  transfer has two ids, one for each side; the account's is the entry whose `payee_account` or `remitter_account` has
  `account_type` `ADVERTISER` (the page's example: a REFUND).
- The older `/advertiser/transaction/get/` (doc 1739939116353538) sorts records into `TRANS_TYPE_TRANSFER`, `…_TAX`, `…_COST`,
  `…_PAYMENT`, but says nothing that maps them to these names. It is not used.

### Sign and tax

Confirmed: yes for the three amounts; no for how the sign is read

- `amount`: "The total amount of the transaction, which includes the subtotal and tax amount" (50 and 5 make 55). `subtotal`: "the
  amount excluding taxes". `tax_amount`: "The amount of tax included". All numbers, in `currency`. So `deltaMinor` is from
  `subtotal` and `outOfCenterMinor` from `amount` (Q41.1212).
- **The numbers carry no sign in the examples**: a `DECREASE_BALANCE` with `amount_type` `NEGATIVE` has `"amount": 280000`. The
  sign is in `amount_type`: `POSITIVE` ("such as a balance addition"), `NEGATIVE` ("such as an order creation payment"), `OTHER`
  ("neither a positive amount nor a negative amount is associated with the transaction, such as a card verification refund").
- Our reading, for both amounts: plus for `POSITIVE`, minus for `NEGATIVE`. A number that comes below 0 under `NEGATIVE` says the
  same thing twice and stays minus; below 0 under `POSITIVE` it contradicts itself.
- `answer_incomplete`, because nothing is guessed: a number below 0 under `POSITIVE`; `INCREASE_BALANCE` with `NEGATIVE`;
  `DECREASE_BALANCE` with `POSITIVE`; a missing or unknown `amount_type`; and `OTHER` on every type but the two of card
  verification, which are left out with it (and `BILL_PAYMENT`, which is always left out). An entry of an unclear or unknown type
  with `OTHER` is so never dropped in silence.
- The page does not say at whose side the sign stands. At level `ADVERTISER` (the default; we send no other) we read it as the
  account's: `POSITIVE` is money into the account.
- An `INCREASE_BALANCE` can carry tax (the portfolio example: `amount` 10.35, `subtotal` 9.41, `tax_amount` 0.94). That this entry
  is a transfer, or that a transfer to an account carries tax, the page does not say.

### Times

Confirmed: no (the two fields: yes; how they join, and the zone of the query: not clearly)

- `create_time`: "The time when the transaction record was generated", `YYYY-MM-DD HH:MM:SS`, without a zone. `timezone`: "The
  time zone where the transaction occurred, in the format of `UTC±HH:MM`". We read `create_time` as local to `timezone`:
  `at` = `create_time` minus the offset, as ISO 8601 in UTC. Either of the two missing or in another form: `answer_incomplete`,
  never UTC by default.
- `filtering.start_time` and `end_time`, both ends included, are in "ad account time zone or Business Center time zone"; which of
  the two, the page does not say. So write both in UTC, one day wider at each end (no zone is further than 14 hours from UTC), and
  keep what falls in `from`–`to` after converting. The request below is for `2026-12-01T00:00:00Z` to `2026-12-22T23:59:59Z`.
- We always send both: without them only 90 days come back. The largest range is 365 days, the two added days included, so
  `from`–`to` is at most 363 days; a longer one is refused by us, and whoever wants it asks in parts. Whether an `end_time` in the
  future is taken, the page does not say.

### Money that comes back by itself (closing, suspension)

Confirmed: no

The page of closing says the balance "will be transferred to the Business Center". **No page read says whether this return appears
in the list, or under which type.** `RETURN_OF_REMAINING_BUDGET` and `REFUND` exist, but neither is tied to a closing or a
suspension. Under one of them, or under an unknown one, it gets `transfer: false` and a person looks. Under `DECREASE_BALANCE` it
is a transfer that no deposit of ours announced, so it becomes an `outside` row. No page read says what happens to the money at a
suspension (closing is refused then, with `SUSPENDED`); `autobuild/SPEC.md` ("The vendors' rules") has that TikTok may keep up to
10 %.

### Request and answers

Sends: `bc_id` (required), `filtering` with `account_ids` (at most 100; we send one), `start_time`, `end_time`; `page`,
`page_size` (1 to 50). Never `transaction_types` or `billing_types`: a filter would hide entries. `page_info`: `page`,
`page_size`, `total_number`, `total_page`.

**An empty list does not always mean that nothing was moved.** `filtering.owner_of_account` has "Default value:
`OWNED_BY_CURRENT_BUSINESS_CENTER`": without it only accounts our Business Center owns are listed. The accounts we make are; for
one that is only shared with us the page names `SHARED_BY_OTHER_BUSINESS_CENTER`, which we do not send.

```json
{
  "method": "GET",
  "path": "/bc/account/transaction/get/",
  "query": {
    "bc_id": "7000000000000000001",
    "filtering": { "account_ids": ["7100000000000000001"], "start_time": "2026-11-30 00:00:00", "end_time": "2026-12-23 23:59:59" },
    "page": 1,
    "page_size": 50
  }
}
```

Answer 1, the page's account-level example (two entries of `ADD_BALANCE`): both `transfer: false`, `deltaMinor` 200000,
`outOfCenterMinor` 221607 (VND has no minor unit), `at` `2026-12-01T14:00:00Z` and `2026-12-02T14:30:00Z`.

```json
{
  "code": 0, "message": "OK", "request_id": "20261223000000000001",
  "data": {
    "transaction_list": [
      { "transaction_id": "9000000000000000001", "subtotal": 200000, "amount_type": "POSITIVE", "billing_type": "CASH",
        "serial_number": "SN0001", "bc_name": "Example BC", "tax_amount": 21607, "amount": 221607,
        "transaction_type": "ADD_BALANCE", "invoice_id": "8000000000000000001", "create_time": "2026-12-01 09:00:00",
        "account_name": "Example account", "bc_id": "7000000000000000001", "timezone": "UTC-05:00", "currency": "VND",
        "account_id": "7100000000000000001" },
      { "transaction_id": "9000000000000000002", "subtotal": 200000, "amount_type": "POSITIVE", "billing_type": "CASH",
        "serial_number": "SN0002", "bc_name": "Example BC", "tax_amount": 21607, "amount": 221607,
        "transaction_type": "ADD_BALANCE", "invoice_id": "8000000000000000002", "create_time": "2026-12-02 09:30:00",
        "account_name": "Example account", "bc_id": "7000000000000000001", "timezone": "UTC-05:00", "currency": "VND",
        "account_id": "7100000000000000001" }
    ],
    "page_info": { "total_page": 1, "page_size": 50, "page": 1, "total_number": 2 }
  }
}
```

Answer 2, built from the page's portfolio example (its amounts and zone; our account id, the portfolio's own fields left out) and
its two balance types: `transfer: true` twice; `deltaMinor` 941 and -500, `outOfCenterMinor` 1035 and -500, `at`
`2026-12-02T22:15:00Z` and `2026-12-03T00:00:00Z`.

```json
{
  "code": 0, "message": "OK", "request_id": "20261223000000000002",
  "data": {
    "transaction_list": [
      { "transaction_id": "9000000000000000003", "account_id": "7100000000000000001", "account_name": "Example account",
        "bc_id": "7000000000000000001", "bc_name": "Example BC", "tax_amount": 0.94, "subtotal": 9.41, "amount": 10.35,
        "amount_type": "POSITIVE", "transaction_type": "INCREASE_BALANCE", "billing_type": "CASH", "currency": "AUD",
        "invoice_id": "", "serial_number": "", "timezone": "UTC+12:00", "create_time": "2026-12-03 10:15:00" },
      { "transaction_id": "9000000000000000004", "account_id": "7100000000000000001", "account_name": "Example account",
        "bc_id": "7000000000000000001", "bc_name": "Example BC", "tax_amount": 0, "subtotal": 5, "amount": 5,
        "amount_type": "NEGATIVE", "transaction_type": "DECREASE_BALANCE", "billing_type": "CASH", "currency": "AUD",
        "invoice_id": "", "serial_number": "", "timezone": "UTC+12:00", "create_time": "2026-12-03 12:00:00" }
    ],
    "page_info": { "total_page": 1, "page_size": 50, "page": 1, "total_number": 2 }
  }
}
```

## Room for a transfer

Page: https://business-api.tiktok.com/portal/docs?id=1739939106470913
Page: https://ads.tiktok.com/resources/help/article/how-to-manually-adjust-the-balance-for-your-ad-accounts
Read: 2026-12-23
Confirmed: no (the fields and how they are asked for: yes; the form of the smallest amount and what `transferable_amount` counts: no)

`GET /advertiser/balance/get/`

- `min_transferable_amount`: "Returned only when `page_size` is set to 1 in the request. Details of the minimal amount that you can
  transfer to the ad account." It is not returned unless asked for in `fields`. Its `cash_amount` is **text**; the page shows no
  value of it. We read a decimal number in text, rounded up to the minor unit. It is `minInMinor`.
- `transferable_amount`: "Amount that you can transfer from the advertiser account […] kept to two decimal places. […] This field
  will only be returned when `total_number` is 1." It "excludes the frozen balance (`frozen_balance`) and the deposit for ad
  delivery". It is `maxBackMinor`, rounded down. It is not a value of `fields`. Missing means null: "the platform does not say".
- **`fields` is sent with all six values.** The page: "If you want to retrieve the additional fields […] together with other
  fields, set `fields` to" the list of all six "and `page_size` to 1". What comes back for a shorter list it does not say. With
  `min_transferable_amount` alone `transferable_amount` might be missing, and null makes the balance alone the limit (TADMS18b),
  which is more than TikTok gives back.
- `filtering.keyword` searches "ad account name or ad account ID". So a row counts only when `total_number` is 1 and its
  `advertiser_id` is the account asked for; else both are null.
- With a Payment Portfolio the balances, `transferable_amount` among them, are the portfolio's. A row with any
  `payment_portfolio_id`: `maxBackMinor` null (our choice; TADT's `manager.readBalance` has the warning).
- The help article (last updated June 2025): "You can transfer funds once the ad account has not accrued ad spend within a three
  hour timeframe. You cannot transfer an ad credit from the ad account once you transfer it in. Your available balance available
  for transfer does not include taxes and frozen cash."
- The page also has `max_transferable_amount.cash_amount` ("maximum cash amount that you can transfer from the ad account to the
  Business Center"), with its voucher part apart. Q41.1212 takes `transferable_amount`, and this document keeps to it.

```json
{
  "method": "GET",
  "path": "/advertiser/balance/get/",
  "query": {
    "bc_id": "7000000000000000001",
    "filtering": { "keyword": "7100000000000000001" },
    "fields": [
      "budget_remaining", "budget_frequency_restriction", "budget_amount_restriction", "min_transferable_amount",
      "max_transferable_amount", "balance_info"
    ],
    "page": 1,
    "page_size": 1
  }
}
```

Answer 1: the row of the page's example, cut to the fields that matter here, with `total_number` 1 and the two fields of the
table, which the example lacks; the other additional fields are not read and are left out. `minInMinor` 1000, `maxBackMinor` 2550.

```json
{
  "code": 0, "message": "OK", "request_id": "20261223000000000003",
  "data": {
    "page_info": { "page": 1, "page_size": 1, "total_number": 1, "total_page": 1 },
    "advertiser_account_list": [
      { "advertiser_id": "7100000000000000001", "advertiser_name": "Example account", "advertiser_type": "AUCTION",
        "currency": "USD", "timezone": "Etc/GMT-12", "account_balance": 30, "valid_account_balance": 30, "frozen_balance": 0,
        "tax": 0, "cash_balance": 30, "grant_balance": 0, "budget_mode": "UNLIMITED", "budget": 0, "budget_cost": 0,
        "transferable_amount": 25.5, "min_transferable_amount": { "cash_amount": "10.00" } }
    ]
  }
}
```

Answer 2: the account is not found. Both null.

```json
{
  "code": 0, "message": "OK", "request_id": "20261223000000000004",
  "data": { "page_info": { "page": 1, "page_size": 1, "total_number": 0, "total_page": 0 }, "advertiser_account_list": [] }
}
```

## Closing

Page: https://business-api.tiktok.com/portal/docs?id=1752349244331009
Read: 2026-12-23
Confirmed: yes (the request, the fields and the conditions; the page shows no example of an answer)

`POST /bc/advertiser/disable/`

- Sends `bc_id` and `advertiser_ids`, "Max size =1".
- It is final: "once disabled, the ad account will be closed and you cannot restore the account". An Admin of the Business Center
  only; the account is owned by it, "is not disabled or suspended", has no ads delivered within 3 days, no unpaid bills, no
  unfinished transfers and, with automatic payment, no unbilled cost.
- "the balance of the ad account will be transferred to the Business Center that the ad account belongs to". How and when this is
  listed: see "Money that comes back by itself".
- Answers `disabled_advertiser_ids` (text) and `failed_infos`, a map from the id to its reasons: `DELIVERING`, `UNPAID_BILL`,
  `SUSPENDED`, `UNFINISHED_TRANSFER`, `AUTOPAY_UNBILLED`. A refusal stands there while `code` is 0. We read success only when the
  account's id is in `disabled_advertiser_ids` and not in `failed_infos`; a refusal when it is only in `failed_infos`, also with a
  reason that is not in this list; `answer_incomplete` when it is in both or in neither, because closing is final.

```json
{
  "method": "POST",
  "path": "/bc/advertiser/disable/",
  "body": { "bc_id": "7000000000000000001", "advertiser_ids": ["7100000000000000001"] }
}
```

Answers, built from the page's table of fields. Closed:

```json
{
  "code": 0, "message": "OK", "request_id": "20261223000000000005",
  "data": { "disabled_advertiser_ids": ["7100000000000000001"], "failed_infos": {} }
}
```

Refused, with `code` 0:

```json
{
  "code": 0, "message": "OK", "request_id": "20261223000000000006",
  "data": { "disabled_advertiser_ids": [], "failed_infos": { "7100000000000000001": ["DELIVERING", "UNFINISHED_TRANSFER"] } }
}
```

## Trades

Page: https://business-api.tiktok.com/portal/docs?id=1883256234796033
Read: 2026-12-23
Confirmed: yes

`GET /bc/industry/get/`

- Sends `lang`, "Default value: `zh`": `lang=en` must be sent. No Business Center, no account, no pages.
- Answers `industries[]`: `industry_id` (text), `industry_name`, `parent_industry_id` (text, null without a parent),
  `is_selectable`: an id can be used for a new account "if `is_selectable` of the industry is `true`". Only those rows are passed
  on, so the `parentId` of a row may name a row that is not in the list.

```json
{ "method": "GET", "path": "/bc/industry/get/", "query": { "lang": "en" } }
```

The page's example, cut to two rows of each kind: two trades come out (`1022101418`, `1022101919`).

```json
{
  "code": 0, "message": "OK", "request_id": "20261223000000000007",
  "data": {
    "industries": [
      { "industry_id": "1002", "industry_name": "Apparel and accessories", "is_selectable": false, "parent_industry_id": null },
      { "industry_id": "1008", "industry_name": "Apps and software", "is_selectable": false, "parent_industry_id": null },
      { "industry_id": "1022101418", "industry_name": "Truth or dare", "is_selectable": true, "parent_industry_id": "10221014" },
      { "industry_id": "1022101919", "industry_name": "Turn-based strategy", "is_selectable": true, "parent_industry_id": "10221019" }
    ]
  }
}
```

## Not confirmed

To settle with a live account or by asking TikTok. Each gets `confirmed: false` in `WIRE_NOTES`.

- That `INCREASE_BALANCE` and `DECREASE_BALANCE` are what a transfer between the Business Center and an account is listed as, and
  that no other type is; above all that `DECREASE_BALANCE` never stands for cost or tax.
- Under which type money comes back at a closing or a suspension, and whether it is listed at all.
- That amounts never carry a sign of their own, and that the sign of `amount_type` is the account's side at level `ADVERTISER`.
- Whether the account's balance rises by `subtotal` when a transfer carries tax.
- That `create_time` is local to `timezone`; which zone `start_time` and `end_time` are read in.
- Which of these types move an account's balance (only a bill, and card verification with `OTHER`, are left out).
- Whether an `end_time` in the future is taken.
- The form of `min_transferable_amount.cash_amount`; whether `transferable_amount` counts vouchers.
- The form of the answer of closing (no example), and whether `failed_infos` is absent or empty on success.
