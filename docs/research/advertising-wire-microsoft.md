# Microsoft Advertising: the wire, page by page

What a request to Microsoft Advertising's REST interface, version 13, must look like and what the
answer holds. Track TADB (part 41) builds `packages/ads-wire-microsoft` from this file. Written in
step TADBS01a; step TADBS01b added the operations that report, create, change, set places and send results.

How to read it:

- Everything comes from Microsoft's documentation, view `bingads-13`. Nothing was tried against
  Microsoft: no account, no token, no call.
- `Confirmed: yes`: the page says it. `Confirmed: no, …`: the named part is missing on the page, two
  pages disagree, or it is our reading. Those shapes need the live check.
- "Our reading" marks a conclusion of ours. The rest is what the page says, in our words.
- **`msads 13.0.31`** is Microsoft's own Python client for this interface (MIT, read as text on 2026-12-22 from the package on PyPI, never run). Files are named from the root of the package; `openapi_client/` is generated from
  Microsoft's description of the REST interface. It proves names and shapes: what the client sends, and what form of an answer it can read. It does not prove how the server behaves, so nothing about behaviour rests on it. No code was copied.
- All example values are invented. In an example the first JSON object is the request's body, the second the answer's.
- Where this file and `autobuild/SPEC.md` disagree, see "Corrections to the spec". The contract
  (`autobuild/specs/part-41/wire.ts.txt`) stands above both.
- A page is `https://learn.microsoft.com/en-us/advertising/<path>?view=bingads-13`. Most pages show
  SOAP and REST; only the REST half counts. The word "SOAP header" in a REST half means the HTTP
  header of the same name.

## Common

### Hosts and versions

Pages: `guides/migrate-to-rest`, and the "Request Url" of each operation. Read 2026-12-22.

| Service | Host and base path |
| --- | --- |
| Campaign Management | `https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/` |
| Reporting | `https://reporting.api.bingads.microsoft.com/Reporting/v13/` |
| Customer Management | `https://clientcenter.api.bingads.microsoft.com/CustomerManagement/v13/` |
| Customer Billing | `https://clientcenter.api.bingads.microsoft.com/CustomerBilling/v13/` |

- SOAP ends on 31 January 2027. No page names an end for version 13 of REST.
- The page `guides/web-service-addresses` lists SOAP addresses only. Do not use it.
- Reading is `POST …/Query…` or `POST …/Search`. Adding is `POST`, changing is `PUT`, removing is
  `DELETE` with a JSON body, all on the bare collection.

### Headers

Pages: "Request Header Elements" of each operation. Read 2026-12-22.

| Header | Value | Campaign Management | Customer Management, Customer Billing |
| --- | --- | --- | --- |
| `Authorization` | `Bearer ` and the access token | required | required |
| `DeveloperToken` | our developer token | required | required |
| `CustomerId` | the manager account (customer) the user works from | required "for most operations" | not listed |
| `CustomerAccountId` | the advertising account | required "for most operations"; equal to `AccountId` in the body where both are there | not listed |
| `Content-Type` | `application/json` | our reading: no page names it, all bodies are JSON | the same |

- The answer header `TrackingId` names the call for Microsoft's support. A fault has it in its body
  too. One sample (`guides/php-sdk-migration-soap-to-rest`) reads `X-Request-Id`; no reference page
  mentions that header.
- `CustomerId` is the customer the user operates from, not always the owner of the account
  (`guides/account-hierarchy-permissions`). The advertiser-account page names `ParentCustomerId` as
  the value for it, which is what `ctx.managerId` holds.
- `msads 13.0.31` sends the same names (`bingads/service_client.py`), `CustomerId` and `CustomerAccountId` to all services alike; the pages of Customer Management list neither, so the wire leaves them out there.
- **`Api-Revision`** (a date) exists too: `campaign-management-service/api-versioning` says that fields added since August 2026 come back only when the request names a revision of that day or later. The client sends `2026-11-09`
  (`bingads/manifest.py`). None of those fields is one we read, so the wire does not send the header.

### Values in JSON

Pages: the JSON templates of all operations read here. Read 2026-12-22.

| Kind | In the templates | So the wire |
| --- | --- | --- |
| Ids and every other `long` (`RadiusCriterion.Radius` too) | a quoted string, `"LongValueHere"`; text in `msads` as well | sends text; accepts text, and a whole number only up to `Number.MAX_SAFE_INTEGER`: a larger one has already lost digits in `JSON.parse` and would name another object |
| `int`, `double`, `decimal` | a bare number | sends a number; accepts a number |
| `boolean` | quoted, like every other value (`"ValueHere"`) | sends `true` or `false`; accepts these and the texts, any case. The page does not say which form comes back; the models of `msads 13.0.31` take only real JSON booleans |
| Enumeration with one value | a string with the exact name | the same |
| Enumeration with several values ("flags") | one string | joins with a comma **and a space**, see below |
| Lists | a plain JSON list | the same; no wrapper object as in SOAP |
| Kinds of an object (`Ad`, `BiddingScheme`, `Setting`, `Criterion`, faults) | a member `Type` with the kind's name | sends `Type`; tells kinds apart by it |
| No value | an absent member or `null` | treats both the same, except for `PartialErrors` after a change: see "Open: answer of a change" |

- **Several values in one enumeration field.** The operation pages show one string and give only the
  SOAP rule (values separated by a space). `guides/php-sdk-migration-soap-to-rest`, "Flag Enums",
  says that REST separates them with a comma, and names campaign types and criterion types among
  the fields it holds for. `msads 13.0.31` settles the rest: it writes every such field, `ReturnAdditionalFields` included, as one string joined with `, ` (comma and space), and takes the spaces away when reading
  (`openapi_client/models/campaign/campaign_additional_field.py`, `campaign_type.py`; `models/customer/account_additional_field.py`). The wire sends the same form.
- `AdTypes` is no such field: it is a real JSON list.
- **Dates.** A day of an ad group is the object `{"Day": 31, "Month": 1, "Year": 2027}`, three whole
  numbers, no zone. A `dateTime` is ISO text (XML Schema `dateTime`); the pages say UTC for the time
  stamps of accounts, users and insertion orders. Read no `dateTime` as a day of the account.
- **Money** is a decimal number in the currency's main unit: `12.5` is 12 dollars and 50 cents.
- **Partial updates.** Campaign Management leaves alone what an update does not send (extensions of
  ads are the exception: what is missing there is deleted; and `Campaign.IsPolitical` falls back to `false`). Customer Management writes the whole
  object: what is missing is emptied. (`guides/services-protocol`)

### Limits on calls

Page: `guides/services-protocol`. Read 2026-12-22.

- Campaign Management counts calls per user and per customer in a sliding window of 60 seconds. The
  number is not published. Too many: code 117, wait 60 seconds.
- Reporting limits the reports that run at the same time. Too many: code 207, wait until earlier ones
  are done. The page gives no time; 60 seconds is our choice.
- `msads 13.0.31` names no header with a waiting time and declares no answer with status 429.

### Fault and partial error

A **fault** refuses the whole request. Four kinds, each with its own page and JSON template
(`campaign-management-service/apifaultdetail`, `/adapifaultdetail`, `/editorialapifaultdetail`,
`customer-management-service/apifault`, `/adapifaultdetail`; read 2026-12-22):

| `Type` | Service | Lists it holds |
| --- | --- | --- |
| `AdApiFaultDetail` | all | `Errors` |
| `ApiFaultDetail` | Campaign Management, Reporting | `BatchErrors`, `OperationErrors` |
| `EditorialApiFaultDetail` | Campaign Management | `BatchErrors`, `EditorialErrors`, `OperationErrors` |
| `ApiFault` | Customer Management, Customer Billing | `OperationErrors` |

Every fault also has `TrackingId`. `msads 13.0.31` knows six more kinds, on no page we read (`openapi_client/models/campaign/application_fault.py`, `models/customer/application_fault.py`):

| `Type` | Service | What it holds |
| --- | --- | --- |
| `AdCenterAuthenticationFault` | Campaign Management | no list: `ErrorCode` (`NoCredential`, `InvalidCustomerId`, `InvalidSecurityTicket`), `ErrorMessage` |
| `AdCenterAuthorizationFault` | Campaign Management | no list, no code: `ErrorMessage` |
| `AdCenterFault`, `AdCenterSystemFault`, `AdCenterInternalErrorFault` | Campaign Management | the same |
| `ApiBatchFault` | Customer Management, Customer Billing | `BatchErrors`, `OperationErrors` |

Without a list the `Type` decides (our reading of the names): authentication `auth`, authorization `permission`, the other three `transient`. `code` is `ErrorCode`, else the `Type`; `message` is `ErrorMessage`. `MTServerName`, `FaultingLayer` and `ErrorSourceSystem` are not read.

The entries:

| List | Members |
| --- | --- |
| `Errors` | `Code` (int), `ErrorCode` (text), `Message`, `Detail` (**without** s) |
| `OperationErrors` | `Code`, `ErrorCode`, `Message`, `Details`. **Customer Management and Customer Billing have no `ErrorCode`** |
| `BatchErrors`, `PartialErrors` | `Index` (int, from 0), `Code`, `ErrorCode`, `Message`, `Details`, `FieldPath`, `Type`, `ForwardCompatibilityMap`; with `Type` `EditorialError` also `DisapprovedText`, `Location`, `PublisherCountry`, `ReasonCode` (int), `Appealable` |
| `EditorialErrors` | `DisapprovedText`, `Location`, `PublisherCountry`, `ReasonCode`, `Appealable` |

- `FieldPath` is filled only for the web address fields of campaigns, ad groups, ads and keywords and
  for two kinds of extension; its form may change. For an editorial error `Location` names the
  part of the ad. So `field` is `FieldPath`, else `Location`, else null.
- `DisapprovedText` is the refused text; for a text that is too long it is the number of characters
  over the limit.
- `ReasonCode` is explained in `guides/editorial-failure-reason-codes` (over 300 rows).

A **partial error** is one refused item. The answer then holds the normal result with `null` at the
refused place, and a list `PartialErrors`. Read by `Index`, never by the place in the list: most pages
say that the list holds only the errors, but `campaigns/QueryByIds` says it runs in step with the
request, with `null` for each item that went well. So `null` entries must be skipped.

Some operations return `NestedPartialErrors`: entries of `BatchErrorCollection`, which have the
members of a batch error and a list `BatchErrors` of their own.

```json
{"TrackingId": "00000000-0000-4000-8000-000000000001", "Type": "AdApiFaultDetail",
 "Errors": [{"Code": 117, "ErrorCode": "CallRateExceeded", "Message": "Too many calls.", "Detail": null}]}
```

```json
{"TrackingId": "00000000-0000-4000-8000-000000000002", "Type": "ApiFault",
 "OperationErrors": [{"Code": 1001, "Details": null, "Message": "Not authorized."}]}
```

## Operations

### listAccounts

Page: https://learn.microsoft.com/en-us/advertising/customer-management-service/getuser?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/customer-management-service/searchaccounts?view=bingads-13
Read: 2026-12-22
Confirmed: yes
Request: POST https://clientcenter.api.bingads.microsoft.com/CustomerManagement/v13/User/Query
Request: POST https://clientcenter.api.bingads.microsoft.com/CustomerManagement/v13/Accounts/Search

First request (`User/Query`), sent when `cursor` is null:

- Sent: `UserId` (id text). Null or left out: the user of the access token. Send `{"UserId": null}`.
- Read: `User.Id` (id text). Also there: `User.UserName`, `User.ContactInfo.Email` and more personal
  data, which we do not read; `CustomerRoles[]` with `CustomerId`, `RoleId` (int: 16 campaign manager, 33 aggregator,
  41 super admin, 100 viewer, 203 standard), `AccountIds`, `LinkedAccountIds`,
  `CustomerLinkPermission`. A viewer (100) cannot change anything.

Second request (`Accounts/Search`):

| Sent | Type | Value |
| --- | --- | --- |
| `Predicates` | list, **exactly one** entry (two only with `AccountLifeCycleStatus`) | `{"Field": "UserId", "Operator": "Equals", "Value": "<user id>"}` |
| `PageInfo.Index` | int, from 0 | the page |
| `PageInfo.Size` | int, at most 1,000; left out it is 0 | 100 |
| `Ordering` | list, optional, only the first entry counts | `[{"Field": "Id", "Order": "Ascending"}]`, so that pages do not shift. Fields: `Id`, `Name`, `Number` |
| `ReturnAdditionalFields` | optional; `AccountMode`, `CouponClaimInfo`, `ParentCustomerNumber`, `TaxCertificate` | `AccountMode` is worth asking for, see below |

Fields and operators of `Predicates` for accounts: `AccountId` (`Equals`, `In`), `AccountLifeCycleStatus`
(`Equals`), `AccountName` (`Contains`, `Equals`), `AccountNumber` (`Contains`, `Equals`, `In`), `CustomerId`
(`Equals`), `UserId` (`Equals`). `Value` is text of **at least 4 characters**.

Read: `Accounts[]`, each an `AdvertiserAccount`:

| Field | Type | Use |
| --- | --- | --- |
| `Id` | id text | `accountId` |
| `ParentCustomerId` | id text | `managerId`: the customer that owns the account |
| `Name` | text, 3 to 100 | `name` |
| `CurrencyCode` | ISO 4217 | `currency` |
| `TimeZone` | a name of "Time zones" below | `timeZone`. The page calls it the preference shown in Microsoft's own screens; campaigns carry their own zone |
| `AccountLifeCycleStatus` | `Active`, `Draft`, `Inactive`, `Pause`, `Pending`, `Suspended` | `usable` only for `Active` |
| `PauseReason` | number: 1 the user, 2 Microsoft's billing, 4 both | `payable` false for 2 and 4 |
| `AccountFinancialStatus` | `ClearFinancialStatus`, `CreditWarning`, `Hold`, `PendingCreditCheck`, `Proposed`, `SoldToOnly`, `TaxOnHold`, `UserHold`, `WriteOff` | `payable`, below |
| `AccountMode` | `Expert`, `Smart`, `UnifiedSmart`, perhaps others; only when asked for | Most operations work only for `Expert` |

- `payable`: `Hold` (past due, or the card was declined three times) and `WriteOff` false;
  `ClearFinancialStatus` true, unless `PauseReason` is 2 or 4; everything else null. `Proposed` means
  that campaigns can be added but no ad is shown: null, not true.
- `PaymentMethodType` is always null in an answer; `PaymentMethodId` is no proof that somebody can pay.
- There is no total number of rows. A page with as many rows as `Size` may be followed by another;
  a shorter one is the last.
- No spending cap of an account is in the answer: `cap` is null.
- Codes: the pages name none. The error page has 3030 (wrong operator), 3079 (no predicate), 3080 (no
  or wrong page info; its text wants an index above 0, the paging page starts at 0) and 1001 (no right).
- A new account can be missing for up to five minutes (said for `GetAccountsInfo`,
  `customer-management-service/getaccountsinfo`; not said for this search).

```json
{"UserId": null}
{"User": {"Id": "9000000901"}, "CustomerRoles": [{"CustomerId": "9000000201", "RoleId": 41, "AccountIds": null, "LinkedAccountIds": null}]}
```

```json
{"Predicates": [{"Field": "UserId", "Operator": "Equals", "Value": "9000000901"}],
 "Ordering": [{"Field": "Id", "Order": "Ascending"}], "PageInfo": {"Index": 0, "Size": 100}}
{"Accounts": [{"Id": "9000000101", "ParentCustomerId": "9000000201", "Name": "Example Plumbing",
  "Number": "X000EXAM", "CurrencyCode": "USD", "TimeZone": "EasternTimeUSCanada",
  "AccountLifeCycleStatus": "Active", "AccountFinancialStatus": "ClearFinancialStatus", "PauseReason": null}]}
```

### getAccount

Page: https://learn.microsoft.com/en-us/advertising/customer-management-service/getaccount?view=bingads-13
Read: 2026-12-22
Confirmed: yes
Request: POST https://clientcenter.api.bingads.microsoft.com/CustomerManagement/v13/Account/Query

- Sent: `AccountId` (id text, required); `ReturnAdditionalFields` (optional, the list of
  `listAccounts`).
- Read: `Account`, one `AdvertiserAccount` with the fields and rules of `listAccounts`.
- The page names no limit and no code. It does not say what an unknown id answers; the error page
  offers 106 and 1001 (no right) and 210 (does not exist).

```json
{"AccountId": "9000000101"}
{"Account": {"Id": "9000000101", "ParentCustomerId": "9000000201", "Name": "Example Plumbing", "CurrencyCode": "USD",
  "TimeZone": "EasternTimeUSCanada", "AccountLifeCycleStatus": "Pause", "PauseReason": 2, "AccountFinancialStatus": "Hold"}}
```

### listObjects

Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/getcampaignsbyaccountid?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/getadgroupsbycampaignid?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/getadsbyadgroupid?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/getkeywordsbyadgroupid?view=bingads-13
Read: 2026-12-22
Confirmed: yes, the separator of ReturnAdditionalFields by msads 13.0.31 (openapi_client/models/campaign/campaign_additional_field.py); all else is on the pages
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/Campaigns/QueryByAccountId
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/AdGroups/QueryByCampaignId
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/Ads/QueryByAdGroupId
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/Keywords/QueryByAdGroupId

| Kind | Sent | Read |
| --- | --- | --- |
| campaign | `AccountId` (id), `CampaignType` (values, optional), `ReturnAdditionalFields` (values, optional) | `Campaigns[]` |
| ad group | `CampaignId` (id), `ReturnAdditionalFields` (optional, not needed) | `AdGroups[]` |
| ad | `AdGroupId` (id), `AdTypes` (**list, required**), `ReturnAdditionalFields` (optional, not needed) | `Ads[]` |
| keyword | `AdGroupId` (id), `ReturnAdditionalFields` (optional, not needed) | `Keywords[]` |

There is no paging and no limit named; no object: an empty list. Deleted objects are never returned.

**Every campaign type.** `CampaignType` left out means `Search` only. The values
(`campaign-management-service/campaigntype`): `App`, `Audience`, `DynamicSearchAds`, `Hotel`,
`ObjectiveBased`, `PerformanceMax`, `Search`, `Shopping`. Ask for all eight. `DynamicSearchAds` is no longer in use (those campaigns
became `Search`), but the page of this very operation still names it as an example, and a refused request
is seen while a hidden campaign is not.

**Additional fields.** Two of them decide whether a campaign is returned **at all**
(`campaign-management-service/campaignadditionalfield`):

- `LifetimeBudgetFields`: without it, campaigns with a lifetime budget are left out of the answer.
- `CpvCpmBiddingScheme`: without it, campaigns that pay per view or per thousand views are left out.

For the others the page only says that a field is added, not that a campaign is missing without
it. Ask for all that concern bid strategies and newer kinds of campaign, since nothing speaks against it:
`BidStrategyId`, `CostPerSaleBiddingScheme`, `CrossAccountBidStrategyFields`, `ManualCpc`, `ManualCpi`,
`MaxConversionValueBiddingScheme`, `MaxConversionValueWithMaxCpc`, `TargetCpaInMaxConversion`, `TargetImpressionShareBiddingScheme`,
`PmaxAppCampaign`, `PmaxXboxCampaign`, `UnifiedCampaignFields`. All fourteen are sent as one string, and all fourteen stand in `msads 13.0.31`, which knows 40.
Not asked for, but needed by the live check: `ResponsiveSearchAdsSetting`. **Only with it does the answer hold the setting that switches Microsoft's own texts off.**

**An empty list or none.** The page says nothing about `null` in place of the list. `msads 13.0.31` allows `null` for every list and for each entry of it. Our reading: only `[]` means "none". A list that is `null` or missing, or an entry that is
`null`, makes the whole answer unreadable, because something may be hidden behind it that spends.

**Every ad type** (`campaign-management-service/adtype`): `AppInstall`, `DynamicSearch`, `ExpandedText`,
`Hotel`, `Product`, `ResponsiveAd`, `ResponsiveSearch`, `Text`. The ninth value, `Image`, is reserved for
the future: do not send it. The answer's `Ads[].Type` holds the same names.

Read on a **campaign** (`campaign-management-service/campaign`):

| Field | Type | Meaning |
| --- | --- | --- |
| `Id`, `Name` | id; text, at most 128, unique in the account whatever the case | |
| `CampaignType`, `SubType` | text | |
| `Status` | `Active`, `BudgetAndManualPaused`, `BudgetPaused`, `Deleted`, `Paused`, `Suspended` | `BudgetPaused`: Microsoft paused it because the budget is used up, and starts it again by itself |
| `BudgetType` | `DailyBudgetAccelerated`, `DailyBudgetStandard`, `LifetimeBudgetStandard` | the last and the first exist only for `Audience` campaigns with their own budget |
| `DailyBudget` | number | the amount per day; **with `LifetimeBudgetStandard` it holds the amount for the whole life** |
| `BudgetId` | id, null or `0` | above 0: a shared budget. `DailyBudget` and `BudgetType` are then those of the shared budget |
| `BiddingScheme.Type` | text | missing for some strategies unless asked for |
| `TimeZone` | a name of "Time zones" | marked deprecated; the days of the ad groups are in it |
| `UseCampaignLevelDates`, `StartDate`, `EndDate` | boolean, dateTime, dateTime | the campaign's own dates count only for `Audience` campaigns; `EndDate` 2050 or later comes back as null |
| `ExperimentId` | id | set on a test copy; its budget and status are those of the base campaign |

Read on an **ad group** (`/adgroup`): `Id`, `Name` (at most 256), `Status` (`Active`, `Deleted`, `Expired`,
`Paused`), `StartDate` and `EndDate` (`Day`, `Month`, `Year`; the end day is included; null without an end, and null too when
the campaign keeps the dates), `Network`, `Language`. An ad group has **no budget**. `CampaignId` is not in the answer:
`parentId` is the one asked for.

Read on an **ad** (`/ad`, `/responsivesearchad`): `Id`, `Type`, `Status` (`Active`, `Deleted`, `Inactive`, `Paused`),
`EditorialStatus` (`Active`, `ActiveLimited`, `Disapproved`, `Inactive`), `FinalUrls[]` (only the first is used for
delivery; missing on product and dynamic ads). An ad has no name. `Status` `Inactive` means under review or refused:
`EditorialStatus` tells which.

- `reviewReasons`: the answer gives no reason in words. On a responsive search ad each entry of `Headlines[]` and
  `Descriptions[]` has its own `EditorialStatus` (also `Unknown`) and the text in `Asset.Text`, so it shows **which**
  text was refused. The reason itself needs another operation, `POST …/EditorialReasons/QueryByIds`,
  which the contract does not have.

Read on a **keyword** (`/keyword`): `Id`, `Text`, `MatchType`, `Status` (`Active`, `Deleted`, `Inactive`, `Paused`),
`EditorialStatus` (the values of an ad), `FinalUrls[]`, `Bid.Amount`. `Text` is the name.

- `ActiveLimited` means: accepted in at least one country and still in review in another.
- How far a day may pass the budget: the campaign page says usually less than 100 % over it; the page
  `/budgetlimittype` says up to 20 %. `guides/budget-bid-strategies` caps the month at the daily
  budget times the days of the month; after a change of the budget at what was spent plus the new budget times the days that are left. Count a
  day with the double.
- Codes: these pages name none; 1100, 1102, 1201 and 106 fit.

```json
{"AccountId": "9000000101",
 "CampaignType": "App, Audience, DynamicSearchAds, Hotel, ObjectiveBased, PerformanceMax, Search, Shopping",
 "ReturnAdditionalFields": "LifetimeBudgetFields, CpvCpmBiddingScheme, BidStrategyId, CostPerSaleBiddingScheme, CrossAccountBidStrategyFields, ManualCpc, ManualCpi, MaxConversionValueBiddingScheme, MaxConversionValueWithMaxCpc, TargetCpaInMaxConversion, TargetImpressionShareBiddingScheme, PmaxAppCampaign, PmaxXboxCampaign, UnifiedCampaignFields"}
{"Campaigns": [
  {"Id": "9000000301", "Name": "Spring [AB12CD34EF56]", "CampaignType": "Search", "Status": "Paused",
   "BudgetType": "DailyBudgetStandard", "DailyBudget": 12.5, "BudgetId": null, "TimeZone": "EasternTimeUSCanada"},
  {"Id": "9000000302", "Name": "Pictures", "CampaignType": "Audience", "Status": "Active",
   "BudgetType": "LifetimeBudgetStandard", "DailyBudget": 300, "BudgetId": null, "TimeZone": "EasternTimeUSCanada"}]}
```

```json
{"CampaignId": "9000000301"}
{"AdGroups": [{"Id": "9000000401", "Name": "Repairs [AB12CD34EF56]", "Status": "Active", "Network": "OwnedAndOperatedOnly",
  "StartDate": {"Day": 4, "Month": 1, "Year": 2027}, "EndDate": {"Day": 31, "Month": 1, "Year": 2027}}]}
```

```json
{"AdGroupId": "9000000401",
 "AdTypes": ["AppInstall", "DynamicSearch", "ExpandedText", "Hotel", "Product", "ResponsiveAd", "ResponsiveSearch", "Text"]}
{"Ads": [{"Id": "9000000501", "Type": "ResponsiveSearch", "Status": "Active", "EditorialStatus": "ActiveLimited",
  "FinalUrls": ["https://www.example.com/repairs?m=AB12CD34EF56"],
  "Headlines": [{"Asset": {"Type": "TextAsset", "Id": "9000000601", "Text": "Repairs today"}, "EditorialStatus": "Active"}]}]}
```

```json
{"AdGroupId": "9000000401"}
{"Keywords": [{"Id": "9000000701", "Text": "pipe repair", "MatchType": "Phrase", "Status": "Active", "EditorialStatus": "Active"}]}
```

### getObject

Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/getcampaignsbyids?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/getadgroupsbyids?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/getadsbyids?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/getkeywordsbyids?view=bingads-13
Read: 2026-12-22
Confirmed: no, the code that comes with an unknown id
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/Campaigns/QueryByIds
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/AdGroups/QueryByIds
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/Ads/QueryByIds
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/Keywords/QueryByIds

| Kind | Sent | Most ids | Read |
| --- | --- | --- | --- |
| campaign | `AccountId`, `CampaignIds` (list), `CampaignType`, `ReturnAdditionalFields` | 100 | `Campaigns[]`, `PartialErrors[]` |
| ad group | `CampaignId`, `AdGroupIds` (list), `ReturnAdditionalFields` | 1,000 | `AdGroups[]`, `PartialErrors[]` |
| ad | `AdGroupId`, `AdIds` (list), `AdTypes` (list, required), `ReturnAdditionalFields` | 20 | `Ads[]`, `PartialErrors[]` |
| keyword | `AdGroupId`, `KeywordIds` (list), `ReturnAdditionalFields`; `AssetGroupId` is not for us | 1,000 | `Keywords[]`, `PartialErrors[]` |

- The result list runs in step with the ids asked for; an object that was not found is `null` there, and
  `PartialErrors` says why. The object has the fields of `listObjects`.
- Send the types and additional fields of `listObjects`. An id of a type that was not asked for is
  refused with code 516, so with all types asked for it is a sign of a new type, never "not found".
- Null only when the entry is `null` or missing **and** there is no partial error, or its class is
  `notFound` (1100, 1201, 1308, 1501, 1044, 210). Any other partial error is that error. Our reading.

```json
{"AccountId": "9000000101", "CampaignIds": ["9000000399"], "CampaignType": "App, Audience, DynamicSearchAds, Hotel, ObjectiveBased, PerformanceMax, Search, Shopping",
 "ReturnAdditionalFields": "LifetimeBudgetFields, CpvCpmBiddingScheme, BidStrategyId, CostPerSaleBiddingScheme, CrossAccountBidStrategyFields, ManualCpc, ManualCpi, MaxConversionValueBiddingScheme, MaxConversionValueWithMaxCpc, TargetCpaInMaxConversion, TargetImpressionShareBiddingScheme, PmaxAppCampaign, PmaxXboxCampaign, UnifiedCampaignFields"}
{"Campaigns": [null], "PartialErrors": [{"Index": 0, "Code": 1100, "ErrorCode": "CampaignServiceInvalidCampaignId",
  "Message": "The campaign identifier is not valid.", "Details": null, "FieldPath": null, "Type": "BatchError"}]}
```

### findByMarker

Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/getcampaignsbyaccountid?view=bingads-13
Read: 2026-12-22
Confirmed: yes, the separator of ReturnAdditionalFields by msads 13.0.31, as in listObjects
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/Campaigns/QueryByAccountId
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/AdGroups/QueryByCampaignId
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/Ads/QueryByAdGroupId

Campaign Management has no search by name in these operations: `build` is that of `listObjects`, and `parse` keeps
what holds the marker.

- Campaigns and ad groups: the marker in `Name`. Ads: in the first of `FinalUrls`.
- Names are unique in the account (campaigns, active or paused) and in the campaign (ad groups, active), compared without regard to
  case. A repeated create is therefore refused as a duplicate (1115, 1129, 1214), which is a second
  sign that our object is there. Equal responsive search ads are **allowed** in one ad group: a repeated `createAd` makes a
  second ad.
- A campaign that `listObjects` cannot see is not found here either.

```json
{"CampaignId": "9000000301"}
{"AdGroups": [{"Id": "9000000401", "Name": "Repairs [AB12CD34EF56]", "Status": "Active"}, {"Id": "9000000402", "Name": "Other", "Status": "Paused"}]}
```

### findTargets

Page: https://learn.microsoft.com/en-us/advertising/customer-management-service/getuser?view=bingads-13
Read: 2026-12-22
Confirmed: yes
Request: POST https://clientcenter.api.bingads.microsoft.com/CustomerManagement/v13/User/Query

No operation searches places by text: Microsoft hands out a file with all of them
(`guides/geographical-location-codes`; the side operations `placesFileUrl` and `placesFile`). So the
request is the smallest harmless read, `{"UserId": null}`, and `parse` answers class `invalid`, code
`not_supported`, outcome `not_applied`, whatever came back. The answer of `User/Query` holds personal data of our own
user: it is not read and not put into the error.

```json
{"UserId": null}
{"User": {"Id": "9000000901"}, "CustomerRoles": []}
```

### submitReport

Page: https://learn.microsoft.com/en-us/advertising/reporting-service/submitgeneratereport?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/reporting-service/reportrequest?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/reporting-service/reporttime?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/guides/reports?view=bingads-13
Read: 2026-12-22
Confirmed: yes
Request: POST https://reporting.api.bingads.microsoft.com/Reporting/v13/GenerateReport/Submit

Sent: `ReportRequest`, one object. Its kind and its columns by level (pages `reporting-service/<level>performancereportrequest` and `…column`):

| Level | `Type` | Column of the id | `Scope` |
| --- | --- | --- | --- |
| account | `AccountPerformanceReportRequest` | `AccountId` | `AccountIds`, required |
| campaign | `CampaignPerformanceReportRequest` | `CampaignId` | `AccountIds` or `Campaigns` |
| ad_group | `AdGroupPerformanceReportRequest` | `AdGroupId` | `AccountIds`, `Campaigns` or `AdGroups` |
| ad | `AdPerformanceReportRequest` | `AdId` | the same |
| keyword | `KeywordPerformanceReportRequest` | `KeywordId` | the same |

| Field | Type | What the wire sends |
| --- | --- | --- |
| `Format` | `Csv`, `Tsv`, `Xml`; `Csv` by default | `Csv` |
| `FormatVersion` | text; left out it is 1.0 | `"2.0"`, as text |
| `ExcludeReportHeader`, `ExcludeReportFooter` | boolean, `false` by default | `true` |
| `ExcludeColumnHeaders` | boolean, `false` by default | `false`: the first line holds the column names, spelled as asked for |
| `ReturnOnlyCompleteData` | boolean, `false` by default | `false`: `true` is refused for today and gives 2004 while a day is not finished |
| `ReportName` | text, at most 200; optional | left out |
| `Aggregation` | `Daily` and others; `Summary` by default | `Daily` |
| `Columns` | list of names | `TimePeriod`, `AccountId`, the id of the level, `Spend`, `Impressions`, `Clicks`, `ConversionsQualified`, `Revenue` |
| `Scope.AccountIds` | list of ids, at most 1,000 | one, `ctx.accountId` |
| `Time.CustomDateRangeStart`, `Time.CustomDateRangeEnd` | `{Day, Month, Year}` | `from`, `to` |
| `Time.ReportTimeZone` | a name of the third list in "Time zones"; left out it is `PacificTimeUSCanadaTijuana` | the account's zone |

- **Without the column `TimePeriod` the aggregation is ignored** and one sum comes back. It is the only column the pages require; each report also needs one more attribute and one figure (2015, 2017).
- All eight columns exist at all five levels. `Conversions` is not asked for: see "Open: leads column".
- **Whose days**: see "Open: report time zone". `ReportTimeZone` only settles what "today" is.
- The end may not be later than today, the start not later than the end (2011, 2041). Daily figures are kept for 36 months at most (`guides/report-data-retention-time-periods`).
- The scopes add up: `AccountIds` with `Campaigns` beside it is still the whole account.
- A figure can still change: a click takes up to 2 hours, a conversion 3, corrections of invalid clicks a week and more.
- Read: `ReportRequestId`, text of at most 40 characters that may hold **any** character. It is valid for one day at most, and only for the same user.
- Codes: 207 `ConcurrentRequestOverLimit`, 2003 (no right to the account), 2001 to 2061 (the request is wrong).

```json
{"ReportRequest": {"Type": "CampaignPerformanceReportRequest", "Format": "Csv", "FormatVersion": "2.0", "ExcludeColumnHeaders": false,
  "ExcludeReportHeader": true, "ExcludeReportFooter": true, "ReturnOnlyCompleteData": false, "Aggregation": "Daily",
  "Columns": ["TimePeriod", "AccountId", "CampaignId", "Spend", "Impressions", "Clicks", "ConversionsQualified", "Revenue"],
  "Scope": {"AccountIds": ["9000000101"]},
  "Time": {"CustomDateRangeStart": {"Day": 4, "Month": 1, "Year": 2027}, "CustomDateRangeEnd": {"Day": 6, "Month": 1, "Year": 2027},
   "ReportTimeZone": "EasternTimeUSCanada"}}}
{"ReportRequestId": "30000000000000901"}
```

### pollReport

Page: https://learn.microsoft.com/en-us/advertising/reporting-service/pollgeneratereport?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/reporting-service/reportrequeststatus?view=bingads-13
Read: 2026-12-22
Confirmed: yes
Request: POST https://reporting.api.bingads.microsoft.com/Reporting/v13/GenerateReport/Poll

- Sent: `ReportRequestId` (text). The page asks for the same sign-in as at the submission.
- Read: `ReportRequestStatus.Status` (`Pending`, `Success`, `Error`) and `ReportRequestStatus.ReportDownloadUrl` (text or null).
- **`Success` without an address means that there is no data** for what was asked: no rows, not a fault.
- The address works for **five minutes**. Later, poll again: a new one comes. After a day the report is gone (2101; 2100 for an id that is not valid).
- `msads 13.0.31` treats an empty text as address like `null` (`bingads/v13/reporting/reporting_operation.py`); so does the wire.
- `Error`: submit again. The guide advises to ask every 2 to 15 minutes and to give up after 60.

```json
{"ReportRequestId": "30000000000000901"}
{"ReportRequestStatus": {"Status": "Success", "ReportDownloadUrl": "https://example0001.blob.core.windows.net/reports/901.zip?sig=example"}}
```

### downloadReport

Page: https://learn.microsoft.com/en-us/advertising/reporting-service/reportrequeststatus?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/guides/reports?view=bingads-13
Read: 2026-12-22
Confirmed: no, the host of the address: no page names one, and the page warns that it may change
Request: GET <the address of ReportDownloadUrl, unchanged>

- No header with a secret or an id. The address itself is the key: it does not go into an error or a log.
- The file is always a **zip**, with one report in it. The first line holds the column names, the values stand in quotes, a comma divides them.
- Read by column name:

| Column | Form | Becomes |
| --- | --- | --- |
| `TimePeriod` | `yyyy-mm-dd` for `Daily` | `day` |
| `AccountId` | digits | checked against `ctx.accountId` |
| the id of the level | digits | `id` |
| `Spend` | decimal number, main unit of the account's currency | `spendMinor` |
| `Impressions`, `Clicks` | whole number | the same |
| `ConversionsQualified` | decimal number ("double"), fractions are possible | `leads` |
| `Revenue` | decimal number | `valueMinor` |

- **Commas between thousands**: version 2.0 of the format takes them away for `Revenue`, `AllRevenue`, `Assists` and `ExtendedCost` only. So `Spend`, `Clicks`, `Impressions` and `ConversionsQualified` may have them ("1,234.50"): read all numbers with and without.
- **A figure without a value.** The page does not say what stands there. `msads 13.0.31` reads `--` as 0 (`bingads/v13/internal/reporting/row_report_iterator.py`); no page shows `--`. The client also takes every number it cannot read, "1,234" among them, for 0: do not
  follow it there. Our reading: `--` and an empty text are 0 for `Impressions`, `Clicks`, `ConversionsQualified` and `Revenue`. In `Spend` they make the whole file unreadable, because a sum of money that was not read must not look like no spending. Anything
  else that is no number makes the file unreadable in every column.
- The file can begin with a byte order mark; the client removes it (`bingads/v13/internal/reporting/csv_reader.py`).
- A row can have clicks without impressions (seen on one day, clicked on the next). An object without any movement has no row.
- `Revenue` is in the currency of the goal or of the result, which for us is the account's.
- The pages name no size and no largest number of rows. With an expired address the store answers with a status of 400 and above and a body of its own (our reading).

```json
{}
{"file in the zip": "\"TimePeriod\",\"AccountId\",\"CampaignId\",\"Spend\",\"Impressions\",\"Clicks\",\"ConversionsQualified\",\"Revenue\"\n\"2027-01-04\",\"9000000101\",\"9000000301\",\"1,012.50\",\"12,400\",\"310\",\"4.50\",\"900.00\"\n"}
```

### createCampaign

Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/addcampaigns?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/campaign?view=bingads-13
Read: 2026-12-22
Confirmed: yes, the two spellings of `Type` on the pages are settled by msads 13.0.31 (openapi_client/models/campaign/bidding_scheme.py and setting.py); all else is on the pages
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/Campaigns

Sent: `AccountId` (id, equal to the header `CustomerAccountId`) and `Campaigns`, a list of at most 100; we send one. Its fields:

| Field | Type | Need when adding | What the wire sends |
| --- | --- | --- | --- |
| `Name` | text, at most 128 characters | required; unique among the active and paused campaigns of the account, whatever the case | `name` |
| `Status` | `Active`, `Paused` | optional, `Paused` by default | `Paused`, always written out |
| `CampaignType` | see `listObjects` | optional, `Search` by default; cannot be changed | `Search` |
| `BudgetType` | `DailyBudgetStandard`, `DailyBudgetAccelerated`, `LifetimeBudgetStandard` | required without a shared budget; the last two only for `Audience` | `DailyBudgetStandard` |
| `DailyBudget` | number, main unit | required without a shared budget | `dailyMinor` |
| `TimeZone` | a name of "Time zones", campaign spelling | **required**, though marked deprecated; see "Open: campaign time zone" | `ctx.timeZone` |
| `Languages` | list of text | optional for search, but then each ad group needs a language | the names of "Languages", or `["All"]` |
| `BiddingScheme` | object, below | optional; **left out, a search campaign gets `EnhancedCpc`** | always sent |
| `AudienceAdsBidAdjustment` | whole number, -100 to 900 | optional; left out it is 0 today: ads outside the search pages are on | -100, which switches them off |
| `UseCampaignLevelDates` | boolean | optional, no default given | `false`: the ad groups keep the dates |
| `IsPolitical` | boolean | optional, `false` by default; `true` is always refused (`PoliticalCampaignsAreNotSupported`) | `true` only for the category `political` |
| `Settings` | list, at most one object per kind | optional | one `ResponsiveSearchAdsSetting`, below |

**Bids** (`/biddingscheme`, `/maxclicksbiddingscheme`, `/maxconversionsbiddingscheme`):

| `bid.strategy` | `Type`, by the JSON tab of the object's own page | `Type`, by the text of the same page | Fields |
| --- | --- | --- | --- |
| `max_clicks` | `MaxClicks` | `MaxClicksBiddingScheme` | none |
| `max_conversions` | `MaxConversions` | `MaxConversionsBiddingScheme` | none |
| `target_cost` | `MaxConversions` | `MaxConversionsBiddingScheme` | `TargetCpa`: number, main unit, above 0 |

- **Which spelling.** The JSON tabs differ from object to object: `EnhancedCpc`, `ManualCpc`, `ManualCpm`, `TargetCpa` and `InheritFromParent` are short, `CommissionBiddingScheme`,
  `TargetRoasBiddingScheme` and `MaxConversionValueBiddingScheme` are long. The tab of a derived object is the only place that shows its JSON, and for the one long name that the template of the
  whole request uses (`CommissionBiddingScheme`) it agrees with that template. **Settled by `msads 13.0.31`** (`openapi_client/models/campaign/bidding_scheme.py`): it sends exactly the names of the tabs, `MaxClicks` and `MaxConversions`, and reads those and the
  long ones. The wire does the same. What Microsoft does with a wrong name is unknown (the default strategy could be taken in silence), so the live check still reads the campaign back.
- `MaxCpc` is never sent: a campaign without a portfolio strategy refuses it with 611274.
- `TargetCpa` has codes of its own: 4702 (missing), 4709 (zero or less), 4710 (over the monthly budget), 4714 and 4715 (below or above the platform's limits).
- Both strategies on conversions need a conversion goal (4733) and enough results (4716, 4717). Not every country offers them (4722, 4723, 4726, 4727).
- `TargetCpaBiddingScheme` is out of use since 4 August 2025: Microsoft turns it into `MaxConversions` with `TargetCpa` without a word. A strategy on an ad group or a keyword is ignored without an error.

**Microsoft's own texts** (`/responsivesearchadssetting`, `/aisearchsetting`, `guides/ai-max`): `{"Type": "ResponsiveSearchAdsSetting", "AutoGeneratedAssetsEnabled": false}`. Left out, it is `true`. This is the opposite of
`AISearchSetting.AutoGeneratedTextOptOut`, and when both are sent and disagree, the latter wins. "AI Max" (`AISearchSetting`: own search terms, own landing pages, own images) has every part switched off unless it is asked for; the page names
no default for its main switch `AISearchEnabled`. Do not send that setting: an account without the feature answers 6901. The page says that not everyone has `AutoGeneratedAssetsEnabled` yet, but not what such an account answers.

- **Its `Type` has two spellings too**: the JSON tab of the page gives `ResponsiveSearchAdsSetting`, the text "when you retrieve" `ResponsiveSearchAds`. **Settled by `msads 13.0.31`** (`openapi_client/models/campaign/setting.py`): it sends and reads `ResponsiveSearchAdsSetting` and does not know
  the other. If an account does not have the feature and the setting is passed over, Microsoft's own texts are **on** and no error says so. So the live check reads `Settings` back, with `ResponsiveSearchAdsSetting` added to `ReturnAdditionalFields`, together with the bid strategy.

- **Smallest budget** (`guides/currencies`, column "Minimum Daily Budget", may change): 0.05 for USD, CAD and AUD, 5.10 for CLP. Below it 4912, above the limit 4911, missing 4910. A smallest budget says nothing about sense.
- Without places the new campaign is shown in the whole world: see `setTargets`.
- Read: `CampaignIds` (list of ids in the order of the request, `null` for a refused one) and `PartialErrors`. Done only with an id at place 0.
- The page names no code. That fit: 1101 (name), 1115 and 1129 (name exists), 1014 and 1109 (time zone), 1117 (too many campaigns), 1121 (budget type), 3412 and 5354 (language).
- Fields we do not send: `BudgetId` (shared budget), `BidStrategyId`, `FinalUrlSuffix`, `TrackingUrlTemplate`, `UrlCustomParameters`, `StartDate` and `EndDate` (honoured only for `Audience` campaigns), `AdScheduleUseSearcherTimeZone` and the brand fields.

```json
{"AccountId": "9000000101", "Campaigns": [{"Name": "Spring [AB12CD34EF56]", "Status": "Paused", "CampaignType": "Search",
  "BudgetType": "DailyBudgetStandard", "DailyBudget": 12.5, "TimeZone": "EasternTimeUSCanada", "Languages": ["English"],
  "BiddingScheme": {"Type": "MaxConversions", "TargetCpa": 30}, "AudienceAdsBidAdjustment": -100, "UseCampaignLevelDates": false,
  "IsPolitical": false, "Settings": [{"Type": "ResponsiveSearchAdsSetting", "AutoGeneratedAssetsEnabled": false}]}]}
{"CampaignIds": ["9000000301"], "PartialErrors": []}
```

### createAdGroup

Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/addadgroups?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/adgroup?view=bingads-13
Read: 2026-12-22
Confirmed: yes
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/AdGroups

Sent: `CampaignId` (id) and `AdGroups`, at most 1,000 in a call; we send one. A campaign holds at most 20,000. The request names no account: it stands only in the header.

| Field | Type | Need when adding | What the wire sends |
| --- | --- | --- | --- |
| `Name` | text, at most 256 | required; unique among the active ad groups of the campaign | `name` |
| `Status` | `Active`, `Paused` | optional, `Paused` by default | `Active` or `Paused`, always |
| `StartDate` | `{Day, Month, Year}`, whole numbers | optional; left out it is today. From 0:00 of that day | `startDay` |
| `EndDate` | the same | optional; **left out, the ad group never ends**. The day itself is included, until 23:59 | `endDay`, always |
| `Network` | `OwnedAndOperatedOnly`, `OwnedAndOperatedAndSyndicatedSearch` | optional; **left out it is the second, with partner sites** | `OwnedAndOperatedOnly` |

- Days are in the zone given at the campaign; see "Open: campaign time zone". A start before today: 1212 (or 1232). An end before the start: 1204, whose text asks for an end
  "later than" the start: whether a campaign of one single day (start and end equal) is taken is not said. An end that is not valid: 1233.
- `CpcBid` is left out: Microsoft then sets the smallest bid of the currency, and both kinds of strategy we use set the bids themselves.
- `Language` is not sent: the campaign's list holds. `AdGroupType` is not sent: `SearchStandard` is the default. `AudienceAdsBidAdjustment` is deprecated here and inherits from the campaign.
  `BiddingScheme` is ignored without an error. `SyndicatedSearchOnly` is refused since July 2024 (`CampaignServiceInvalidNetwork`, 1275).
- An ad group has no budget. Its places come from the campaign as long as it has none of its own; ours never has.
- Read: `AdGroupIds` (list in the order of the request, `null` for a refused one), `PartialErrors`; `InheritedBidStrategyTypes` is for the future. Done only with an id at place 0.
- Codes that fit: 1100, 1202 (name), 1213 (too many), 1214 (name exists), 1275.

```json
{"CampaignId": "9000000301", "AdGroups": [{"Name": "Repairs [AB12CD34EF56]", "Status": "Active", "Network": "OwnedAndOperatedOnly",
  "StartDate": {"Day": 4, "Month": 1, "Year": 2027}, "EndDate": {"Day": 31, "Month": 1, "Year": 2027}}]}
{"AdGroupIds": ["9000000401"], "PartialErrors": []}
```

### createAd

Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/addads?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/responsivesearchad?view=bingads-13
Read: 2026-12-22
Confirmed: yes
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/Ads

Sent: `AdGroupId` (id) and `Ads`, at most 50 in a call; we send one:

| Field | Type | Need and limit |
| --- | --- | --- |
| `Type` | text | `ResponsiveSearch` |
| `Status` | `Active`, `Paused` | optional; **the page names no default**: always send it |
| `FinalUrls` | list of text | required; at most 10, only the first is used: send one. Each at most 2,048 characters, begins with `http://` or `https://`; `{` and `}` only for Microsoft's own tags |
| `Headlines` | list of 3 to 15 asset links | each text at most 30 characters, at least one word, no line break, all different |
| `Descriptions` | list of 2 to 4 asset links | each text at most 90 characters, the same rules |
| `Path1`, `Path2` | text | optional, at most 15 characters each, no `/`, no line break; `Path2` only with `Path1` |

- An asset link is `{"Asset": {"Type": "TextAsset", "Text": "…"}}` (`/assetlink`, `/textasset`). `PinnedField` is not sent. The same text in two ads becomes the same asset; an id that is sent is ignored.
- **Wide characters** (Chinese, Japanese, Korean, emoji) count double: 15 characters for a headline, 45 for a description, 7 for a path.
- The domain of the address and both paths together: at most 67 characters, or the ad is not shown (33 with wide characters).
- `{` in a text is a placeholder of Microsoft (`{keyword}`); a text may be 1,000 characters long with them. The wire knows no placeholders: a text with `{` or `}` would change what is shown.
- Expanded text ads can no longer be added or changed (`CampaignServiceAdTypeInvalid`), only paused, switched on and removed.
- An ad has no name, no telephone number and, for search, no picture. `name`, `businessName`, `phone`, `callToAction` and media have no field here.
- Equal responsive search ads are allowed: a repeated request makes a second ad.
- Read: `AdIds` (in the order of the request, `null` for a refused one), `PartialErrors`, here often with `Type` `EditorialError`. Done only with an id at place 0.

```json
{"AdGroupId": "9000000401", "Ads": [{"Type": "ResponsiveSearch", "Status": "Active",
  "FinalUrls": ["https://www.example.com/repairs?m=AB12CD34EF56"],
  "Headlines": [{"Asset": {"Type": "TextAsset", "Text": "Repairs today"}}, {"Asset": {"Type": "TextAsset", "Text": "Fair prices"}},
   {"Asset": {"Type": "TextAsset", "Text": "Call an expert"}}],
  "Descriptions": [{"Asset": {"Type": "TextAsset", "Text": "We come the same day."}}, {"Asset": {"Type": "TextAsset", "Text": "Ask for a free offer."}}],
  "Path1": "repairs"}]}
{"AdIds": [null], "PartialErrors": [{"Index": 0, "Code": 1042, "ErrorCode": "CampaignServiceEditorialValidationError",
  "Type": "EditorialError", "Message": "Editorial validation failed.", "Details": null, "FieldPath": null, "DisapprovedText": "Call an expert",
  "Location": "AdTitle", "PublisherCountry": "US", "ReasonCode": 17, "Appealable": true}]}
```

### createKeywords

Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/addkeywords?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/keyword?view=bingads-13
Read: 2026-12-22
Confirmed: yes
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/Keywords

Sent: `AdGroupId` (id), `Keywords` (at most 1,000 in a call; the contract stops at 100). `AssetGroupId` is for another kind of campaign: left out.

| Field | Type | Need |
| --- | --- | --- |
| `Text` | text, at most 100 characters | required, cannot be changed later |
| `MatchType` | `Exact`, `Phrase`, `Broad` (`/matchtype`) | required |
| `Status` | `Active`, `Paused` | optional, `Active` by default; send `Active` |

- `Bid` is not sent: the ad group's bid holds, and our strategies set it. `BiddingScheme` is ignored. `AIOptimized` is no value for a request.
- Read: `KeywordIds` (in the order of the request, `null` for a refused one) and `PartialErrors`, matched by `Index`. An entry without an id and without an error is an error of class `unknown`.
- Codes that fit: 1503 and 1520 (text), 1517 and 1542 (exists already), 1518 and 1519 (too many), 1551 (refused because another item was), 1201.

```json
{"AdGroupId": "9000000401", "Keywords": [{"Text": "pipe repair", "MatchType": "Phrase", "Status": "Active"}, {"Text": "pipe repair", "MatchType": "Phrase", "Status": "Active"}]}
{"KeywordIds": ["9000000701", null], "PartialErrors": [{"Index": 1, "Code": 1517, "ErrorCode": "CampaignServiceDuplicateKeyword",
  "Message": "The keyword is a duplicate.", "Details": null, "FieldPath": null, "Type": "BatchError"}]}
```

### addNegativeKeywords

Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/addnegativekeywordstoentities?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/entitynegativekeyword?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/negativekeyword?view=bingads-13
Read: 2026-12-22
Confirmed: yes
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/EntityNegativeKeywords

Sent: `EntityNegativeKeywords`, **exactly one** entry, with `EntityId` (the campaign's id), `EntityType` (`Campaign`; the other value is `AdGroup`) and `NegativeKeywords`: `Text` (at most
100 characters), `MatchType` (`Exact` or `Phrase`; `Broad` is not allowed) and `Type` `NegativeKeyword` (the JSON tab of `/negativekeyword` has it and `msads 13.0.31` always sends it, `openapi_client/models/campaign/shared_list_item.py`; the template
of the operation leaves it out). They are added to those that are there; at most 20,000 for a campaign.

- Read: `NegativeKeywordIds[0].Ids[]`, in the order of the request, `null` for a refused one; and `NestedPartialErrors[]`. An entry there stands for the campaign (`Index` 0); its own `Code` and `ErrorCode` tell when the
  campaign itself was refused, and its list `BatchErrors[]` holds the refused words, by their `Index`.
- A campaign-level code is the error of every word that has none of its own. The page does not say what the outer `Code` is when only words were refused (`null` or 0): both mean "no error here".
- Codes that fit: 4335 (exists already), 4338 and 4345 (twice), 4340 (match), 1005, 1032, 1006, 4351 (limits), 1100.
- 4335 may be read as done by the caller: the word is excluded. The wire reports it as `conflict`.

```json
{"EntityNegativeKeywords": [{"EntityId": "9000000301", "EntityType": "Campaign",
  "NegativeKeywords": [{"Type": "NegativeKeyword", "Text": "free", "MatchType": "Phrase"}, {"Type": "NegativeKeyword", "Text": "jobs", "MatchType": "Phrase"}]}]}
{"NegativeKeywordIds": [{"Ids": ["9000000801", null]}], "NestedPartialErrors": [{"Index": 0, "Code": null, "ErrorCode": null, "Message": null, "Type": "BatchErrorCollection",
  "BatchErrors": [{"Index": 1, "Code": 4335, "ErrorCode": "CampaignServiceNegativeKeywordAlreadyExists", "Message": "It exists already.", "Type": "BatchError"}]}]}
```

### setStatus

Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/updatecampaigns?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/updateadgroups?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/updateads?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/updatekeywords?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/deletecampaigns?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/deleteadgroups?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/deleteads?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/deletekeywords?view=bingads-13
Read: 2026-12-22
Confirmed: no, the form of the answer when all went well (see "Open: answer of a change")
Request: PUT https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/Campaigns
Request: PUT https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/AdGroups
Request: PUT https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/Ads
Request: PUT https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/Keywords
Request: DELETE https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/Campaigns
Request: DELETE https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/AdGroups
Request: DELETE https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/Ads
Request: DELETE https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/Keywords

`active` and `paused` are the `PUT`, `removed` the `DELETE`, which has a JSON body:

| Kind | `PUT` sends | `DELETE` sends | Most in a call |
| --- | --- | --- | --- |
| campaign | `AccountId`, `Campaigns: [{Id, Status}]` | `AccountId`, `CampaignIds` | 100 |
| ad group | `CampaignId`, `AdGroups: [{Id, Status}]` | `CampaignId`, `AdGroupIds` | 1,000 |
| ad | `AdGroupId`, `Ads: [{Type, Id, Status}]` | `AdGroupId`, `AdIds` | 50 |
| keyword | `AdGroupId`, `Keywords: [{Id, Status}]` | `AdGroupId`, `KeywordIds` | 1,000 |

- `Status` takes `Active` and `Paused`; all other values are Microsoft's own. A campaign that Microsoft paused for its budget (`BudgetPaused`) becomes `BudgetAndManualPaused` when we pause it, so it does not start again by itself.
- **What is left out stays as it is**, for every field we use on campaigns, ad groups and keywords; for ads the general rule of `guides/services-protocol` says so. **One exception**: `Campaign.IsPolitical` goes back to `false` when it is
  left out. That does no harm: `true` is refused anyway.
- **`Type` of an ad**: the pages show no JSON for a change of the status alone. The object is one of several kinds and the kind is told by `Type`, so we send it (the template of `/updateads` has it, though `/responsivesearchad` calls it read-only; `msads 13.0.31` always sends it, `openapi_client/models/campaign/ad.py`). The contract does not say which kind the ad is; ours are always `ResponsiveSearch`. For an
  ad of another kind this request may be refused.
- `/updateads` says that a call fails when a read-only field "such as `Id`" has a value, one sentence after it requires the `Id`. The `Id` must be sent; `EditorialStatus` and the like must not.
- Read: only `PartialErrors` (ad groups and keywords also `InheritedBidStrategyTypes`, not for us). **No id comes back**: the id of the answer is the one from the input. When it counts as done: "Open: answer of a change".
- A removed object never comes back in a read. Removing it again probably gives a "not found" code (our reading; no page says it).
- Codes that fit: 1120 (campaign status), 1231 (the ad group has expired), 1531 (keyword status), 1100, 1201, 1308, 1501.

```json
{"AccountId": "9000000101", "Campaigns": [{"Id": "9000000301", "Status": "Paused"}]}
{"PartialErrors": []}
```

```json
{"AdGroupId": "9000000401", "KeywordIds": ["9000000799"]}
{"PartialErrors": [{"Index": 0, "Code": 1501, "ErrorCode": "CampaignServiceInvalidKeywordId", "Message": "The keyword identifier is not valid.",
  "Details": null, "FieldPath": null, "Type": "BatchError"}]}
```

### setBudget

Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/updatecampaigns?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/campaign?view=bingads-13
Read: 2026-12-22
Confirmed: no, the form of the answer when all went well (see "Open: answer of a change")
Request: PUT https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/Campaigns

- Sent: `AccountId`, `Campaigns: [{Id, BudgetType, DailyBudget}]`. `DailyBudget` is a number in the main unit, `BudgetType` `DailyBudgetStandard`.
- **What is left out stays as it is.** So `BudgetType` must go with the amount: a campaign with `LifetimeBudgetStandard` would otherwise read the new amount as the money for its whole life. Whether Microsoft lets a campaign change
  from a lifetime to a daily budget is not said; ours never have one.
- A campaign with a **shared budget** refuses both fields with 1159 (`CampaignServiceCannotUpdateSharedBudget`). `BudgetId: "0"` would take it out of the shared budget: we do not send that.
- An ad group has no budget.
- Limits: 4911 above, 4912 below, 4910 missing; the smallest amounts stand at `createCampaign`. 1123 says that the new budget is less than what this month has cost already.
- **What a change costs** (`guides/budget-bid-strategies`): the budget of the month becomes what was spent plus the new daily budget times the days that are left, today included. A cut therefore does not take back what was spent.
- Read: `PartialErrors` only.

```json
{"AccountId": "9000000101", "Campaigns": [{"Id": "9000000301", "BudgetType": "DailyBudgetStandard", "DailyBudget": 8}]}
{"PartialErrors": [{"Index": 0, "Code": 1159, "ErrorCode": "CampaignServiceCannotUpdateSharedBudget",
  "Message": "Shared budget.", "Details": null, "FieldPath": null, "Type": "BatchError"}]}
```

### setEndDay

Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/updateadgroups?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/adgroup?view=bingads-13
Read: 2026-12-22
Confirmed: no, the form of the answer when all went well (see "Open: answer of a change")
Request: PUT https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/AdGroups

- Sent: `CampaignId`, `AdGroups: [{Id, EndDate: {Day, Month, Year}}]`, at most 1,000. The end day is included.
- **What is left out stays as it is.** So `EndDate: null` does not remove an end; only 2 January 2050 or later does. The wire refuses such a day (`TypeError`): an end is always set.
- A later end wakes up an ad group that has expired. An ad group that has not started may not end before it starts (1204). 1233: not a valid end; 1231: not possible for an expired ad group.
- **An ad group that was made after the list was read is missed.** The caller lists the ad groups right before.
- When the campaign keeps the dates itself (`UseCampaignLevelDates`), the ad group's `EndDate` reads as null. Ours is `false`.
- Read: `PartialErrors` by `Index`. Some ad groups can be changed while others are refused; the contract then wants one error with outcome `unknown`.

```json
{"CampaignId": "9000000301", "AdGroups": [{"Id": "9000000401", "EndDate": {"Day": 28, "Month": 2, "Year": 2027}},
  {"Id": "9000000402", "EndDate": {"Day": 28, "Month": 2, "Year": 2027}}]}
{"PartialErrors": [{"Index": 1, "Code": 1204, "ErrorCode": "CampaignServiceAdGroupEndDateShouldBeAfterStartDate",
  "Message": "The end must be after the start.", "Details": null, "FieldPath": null, "Type": "BatchError"}]}
```

### setBid

Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/updatecampaigns?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/maxconversionsbiddingscheme?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/maxclicksbiddingscheme?view=bingads-13
Read: 2026-12-22
Confirmed: no, what happens to a `TargetCpa` that is left out, and the form of the answer when all went well
Request: PUT https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/Campaigns

- Sent: `AccountId`, `Campaigns: [{Id, BiddingScheme}]` with the bidding objects of `createCampaign`. A bid strategy exists only on the campaign: on an ad group it is ignored without an error.
- **What is left out of the campaign stays as it is.** Inside the bidding object the pages do not say it: `TargetCpa` is "optional" and no more; `guides/services-protocol` says of all optional elements that they "may be left empty and their existing settings are unchanged". So `max_conversions` after `target_cost` probably keeps the old target, and an explicit `null` would not
  take it away either. That is the careful side: a target holds the bids down. The caller must
  read the campaign back; `WireObject` has no field for it, so the live check of TADB2 settles it.
- A campaign with a portfolio strategy (`BidStrategyId` above 0) keeps it; `"0"` would take it out. We do not send that.
- `maxClickMinor` cannot be sent (611274). The wire says so in `WIRE_NOTES`.
- Read: `PartialErrors` only. Codes: those of bids at `createCampaign`; 4724 and 4725 (not together with a shared budget).

```json
{"AccountId": "9000000101", "Campaigns": [{"Id": "9000000301", "BiddingScheme": {"Type": "MaxClicks"}}]}
{"PartialErrors": []}
```

### uploadImage

Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/addmedia?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/image?view=bingads-13
Read: 2026-12-22
Confirmed: no, the largest size: two pages disagree (see "Open: image size")
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/Media

| Sent | Type | Value |
| --- | --- | --- |
| `AccountId` | id | `ctx.accountId` |
| `Media` | list, at most 10; we send one | |
| `Media[].Type` | text | `Image` |
| `Media[].MediaType` | `GenericImage` (recommended), `Image16x9`, `Image15x10`, `Image4x3`, `Image1x1`, `Image191x100`, `Image4x1` | `GenericImage` |
| `Media[].Data` | text, base64 | the bytes |
| `Media[].Text` | text, optional | `name` |

- JPEG, PNG or GIF, not animated. A PNG is turned into a JPEG. `GenericImage`: at least 40 by 20 pixels; 703 by 368 and more is advised. At most 2,592 wide and 2,048 high.
- `AdvertiserAILabel` (`AIContent`, `AIWithVisibleWatermark`, `NoAIContent`) says whether AI made the picture; optional, not yet open to all, and it can never be taken back. The contract has no input for it: not sent.
- Read: `MediaIds` (list of ids). **There is no `PartialErrors` in this answer**: a refusal is a fault.
- Codes: 4001 and 4014 (data missing or no base64), 4003 and 4022 (format), 4004 (too many pixels), 4005 (too many bytes), 4006 (animated), 4019 to 4021 (width, height, ratio), 4025.
- A search ad has no picture: nothing in this package uses the id.

```json
{"AccountId": "9000000101", "Media": [{"Type": "Image", "MediaType": "GenericImage", "Text": "van", "Data": "/9j/4AAQSkZJRg=="}]}
{"MediaIds": ["9000000602"]}
```

### listConversions

Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/getconversiongoalsbyids?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/conversiongoal?view=bingads-13
Read: 2026-12-22
Confirmed: yes
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/ConversionGoals/QueryByIds

- Sent: `ConversionGoalIds: null` (null or empty: all goals of the account; at most 100 ids otherwise) and `ConversionGoalTypes: "OfflineConversion"`. Without the types it is refused (5329). `ReturnAdditionalFields` is not needed.
- The request names no account: it stands only in the header. There is no paging.
- Read: `ConversionGoals[]` (an entry can be `null`) with `Id`, `Name`, `Type` (`OfflineConversion`), `Status` (`Active`, `Paused`), `Scope` (`Account`, `Customer`), `IsEnhancedConversionsEnabled`; `PartialErrors`.
- **`id` is `Name`**, because results name their goal by it. A paused goal counts nothing: only `Active` ones are listed (our reading of what the contract is for).

```json
{"ConversionGoalIds": null, "ConversionGoalTypes": "OfflineConversion"}
{"ConversionGoals": [{"Id": "9000000901", "Name": "Won deals", "Type": "OfflineConversion", "Status": "Active", "Scope": "Account",
  "IsEnhancedConversionsEnabled": true}], "PartialErrors": []}
```

### createConversion

Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/addconversiongoals?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/offlineconversiongoal?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/conversiongoalrevenue?view=bingads-13
Read: 2026-12-22
Confirmed: yes
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/ConversionGoals

Sent: `ConversionGoals`, at most 100; we send one:

| Field | Type | Need | Value |
| --- | --- | --- | --- |
| `Type` | text | the kind | `OfflineConversion` |
| `Name` | text, at most 100 | required; **unique in the whole customer**, not only in the account | `name` |
| `GoalCategory` | text | required for this kind | `Purchase` for `won`, `SubmitLeadForm` for `qualified`; both are allowed here |
| `CountType` | `All`, `Unique` | optional, `All` by default | `All` |
| `ConversionWindowInMinutes` | whole number, 1 to 129,600 | optional, 43,200 (30 days) by default | 129,600 (90 days) |
| `Revenue` | `Type` (`NoValue`, `FixedValue`, `VariableValue`), `CurrencyCode`, `Value` | optional; `NoValue` by default, and then a `Value` is refused | `VariableValue` with `ctx.currency`, no `Value` (counts as 0) |
| `Scope` | `Account`, `Customer` | optional, `Account` by default, fixed afterwards | `Account` |
| `IsEnhancedConversionsEnabled` | boolean | the page gives no default | `true`: needed for results with a hash |
| `Status` | `Active`, `Paused` | optional | `Active` |

- Not sent: `TagId`, `AttributionModelType`, `ViewThroughConversionWindowInMinutes` (not for this kind), `IsExternallyAttributed`, `ExcludeFromBidding` (`false` by default: the goal counts for the bids and in the figures).
- **Making or changing the goal switches `MSCLKIDAutoTaggingEnabled` on** for the account. See "Open: click id tagging".
- Results are taken only **two hours** after the goal was made (5615).
- Read: `ConversionGoalIds` (in the order of the request, `null` for a refused one), `PartialErrors`. Done only with an id at place 0; the answer of the wire is the `Name` that was sent.
- Codes: 5316, 5317 (name exists), 5319, 5320 (name), 5326, 5327 (too many), 5332, 5333 (revenue), 5337 (window), 5351, 5352 (currency).

```json
{"ConversionGoals": [{"Type": "OfflineConversion", "Name": "Won deals", "GoalCategory": "Purchase", "CountType": "All", "ConversionWindowInMinutes": 129600,
  "Revenue": {"Type": "VariableValue", "CurrencyCode": "USD"}, "Scope": "Account", "IsEnhancedConversionsEnabled": true, "Status": "Active"}]}
{"ConversionGoalIds": ["9000000901"], "PartialErrors": []}
```

### sendResults

Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/applyofflineconversions?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/offlineconversion?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/guides/uet-conversion-api-integration?view=bingads-13 (hashing only; it describes another interface)
Read: 2026-12-22
Confirmed: no, how an e-mail address is prepared for this operation, what happens to repeats without a click id, and the form of the answer when all went well (the three open points)
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/OfflineConversions/Apply

Sent: `OfflineConversions`, at most 1,000 (the size of the gate's body allows fewer):

| Field | Type | Need | From |
| --- | --- | --- | --- |
| `ConversionName` | text | required; must be the name of an existing offline goal (5605, 5606) | `conversionId` |
| `ConversionTime` | dateTime in **UTC**, ISO text with `Z` | required; at most 90 days ago, not in the future (5614). For a time that is too old 5609 fits; its text speaks only of "the conversion window" | `at`, unchanged |
| `MicrosoftClickId` | text, the `msclkid` of the landing address (32 characters) | optional when a hash is there, else required (5603, 5604) | `clickIds.msclkid` |
| `HashedEmailAddress` | text, SHA-256, 64 lower-case hex characters | optional | `email`, see "Open: e-mail normalisation" |
| `HashedPhoneNumber` | text, SHA-256 of the number in E.164 | optional | `phone` |
| `ConversionValue` | number, main unit | optional; left out, the goal's own value counts | `valueMinor` in the digits of its currency |
| `ConversionCurrencyCode` | ISO 4217 | optional; left out, the goal's | `currency`, always together with the value (5626) |

- **The telephone number is hashed with its plus sign**: the example hash of the guide is that of `+14255551234`, not that of the digits alone (computed here).
- `ExternalAttributionCredit` and `ExternalAttributionModel` are only for goals with a model of their own: not sent.
- **No field for consent** and none for a key against repeats. (The other interface, for website events, has both: `adStorageConsent` and `eventId`. It takes a missing consent as granted.)
- To be counted, the result must also lie after the click (5616) and within the goal's 90 days after it (5617).
- A wrong result can be corrected or taken back with another operation (`/applyofflineconversionadjustments`), which the contract does not have.
- The request names no account: only the header does. Results show in the figures after up to 6 hours.
- Read: `PartialErrors` only, by `Index` in the list **that was sent**. A repeat that is ignored gives no error. An empty list is refused with 5600.
- The pages say "will fail" for a time over 90 days ago without saying whether the one entry or the whole request fails. The wire sends none.

```json
{"OfflineConversions": [{"ConversionName": "Won deals", "ConversionTime": "2027-01-04T15:00:00Z", "MicrosoftClickId": "00000000000000000000000000000a01",
  "HashedEmailAddress": "34676050e9f7df74df4a12b307961e78fcf21437b6609c7df12d277491807eea",
  "HashedPhoneNumber": "409483139e442a5779f262ef73d3872fde883e902c78497cd9eb874cd308651b", "ConversionValue": 900, "ConversionCurrencyCode": "USD"},
  {"ConversionName": "Won deals", "ConversionTime": "2027-01-04T15:05:00Z", "MicrosoftClickId": "not-a-click-id"}]}
{"PartialErrors": [{"Index": 1, "Code": 5604, "ErrorCode": "OfflineConversionMicrosoftClickIdInvalid", "Message": "The click id is not valid.",
  "Details": null, "FieldPath": null, "Type": "BatchError"}]}
```

The hashes are those of `joexample@example.com`, made from `Jo.Example+news@Example.com`, and of `+12025550142`.

### createAccount

Page: https://learn.microsoft.com/en-us/advertising/customer-management-service/signupcustomer?view=bingads-13
Read: 2026-12-22
Confirmed: no, whether the Aggregator role is needed (two pages disagree); the fields are on the pages
Request: POST https://clientcenter.api.bingads.microsoft.com/CustomerManagement/v13/Customer/Signup

It creates a new customer and its first account under ours. Sent, with what the pages
`/customer`, `/advertiseraccount` and `/address` say:

| Field | Need | Limit and value | From |
| --- | --- | --- | --- |
| `ParentCustomerId` | required for us (the page: required for aggregators) | id text | `ctx.accountId` |
| `Customer.Name` | required | **at most 90 characters**; need not be unique | `name` |
| `Customer.Industry` | required | one of the list below | `advertiser.trade`, unchanged |
| `Customer.MarketCountry` | required, fixed afterwards | two-letter country code | `country` |
| `Customer.MarketLanguage` | required, fixed afterwards | a `LanguageType` name that goes with the country; for `US` only `English` | see below |
| `Customer.CustomerAddress` | optional | Microsoft does not use it and says to fill the account's address instead: **leave it out** | |
| `Customer.ServiceLevel` | must be missing | with it the request is refused | |
| `Account.Name` | required | 3 to 100 characters, unique in the customer | `name` |
| `Account.CurrencyCode` | required, fixed afterwards | ISO 4217 | `currency` |
| `Account.TimeZone` | optional; left out: `PacificTimeUSCanadaTijuana` | a name of "Time zones", **account spelling** | `timeZone` |
| `Account.ParentCustomerId` | the account page: required when no invitation is sent; the sign-up page asks for it only at the top | id text | send it in both places |
| `Account.BusinessAddress` | required | this is the address that decides the tax, below | `advertiser` |
| `Account.PaymentMethodId` | must be null or missing | Microsoft takes the invoice of the aggregator | never sent |
| `Account.Language` | optional here | language of the billing papers | not sent |
| `Account.AutoTagType` | optional, `Inactive` by default | adds campaign words to landing addresses; not the click id | not sent |
| `User`, `UserId`, `UserInvitation` | other routes (pilots, invitations) | | not sent |

`Account.BusinessAddress`:

| Field | Need | Limit | From |
| --- | --- | --- | --- |
| `BusinessName` | required | at most 100; **the legal name goes here and nowhere else** | `advertiser.legalName` |
| `Line1` | required | at most **35** | `street` |
| `Line2` to `Line4` | optional | at most 35 each | the rest of a longer `street`, split at a space |
| `City` | required | at most 35 | `city` |
| `StateOrProvince` | required where the country has states | the code without the country: `WA`, not `US-WA`; null for a country without states | `region` |
| `PostalCode` | the address page: required; the account page: only for Brazil and India | at most 10 | `postalCode` |
| `CountryCode` | required | two letters | `country` |

- **Whose address.** An aggregator gives the registered address of its **own** company, an agency that of the client.
  TADM decides which one it passes in.
- **Phone and website have no field**, neither in the customer nor in the account nor in the address. A phone exists only
  in `User.ContactInfo`, which belongs to another route.
- **Industry**: `AgencySalesHouse`, `Automotive`, `ConsumerPackagedGoods`, `Education`, `Entertainment`,
  `FinancialServices`, `FoodServices`, `Gaming`, `GovernmentNonprofitPolitical`, `Healthcare`, `NA`, `Other`,
  `Pharmaceuticals`, `PublishingAndWebMedia`, `RealEstate`, `Retail`, `Services`, `Technology`,
  `Telecommunications`, `TravelHospitality`. (`Internal` is Microsoft's own.)
- **Market language.** `CreateAccountInput` has no language, and the field is required. The table "Product
  Language" of `guides/ad-languages` pairs languages with countries; the wire takes the language from the country. Each country stands there
  once, except `CA` (English, French), `ID` (English, Indonesian), `IN` (English, Hindi) and `PH` (English, Filipino): take English. A country that is not there is a `TypeError`.
- **Is the role needed?** The operation's page: "typically" the caller is an aggregator, and the operation is "now
  generally available". The guide `guides/account-hierarchy-permissions` says in a warning that the Aggregator role is
  **required** and that not even a super admin of the aggregator can call it. So: expect a refusal (106 or 1001,
  class `permission`) without the role. Only with the role is the account put on our monthly invoice.
- An account made this way can be deleted but never unlinked from us (`customer-management-service/customerrole`).
- Tax: `Account.TaxInformation` is optional for the US. Some countries require it (Australia, Brazil, Chile, India).
- Read: `AccountId` (id text), our answer. Also `CustomerId` (id text, the new account's future `managerId`),
  `AccountNumber`, `CustomerNumber`, `CreateTime`. The contract has room for the account id only.
- A new account is `Draft` until the payment is checked; no second account can be added to the customer meanwhile.
- Codes (all but 106 come without a symbolic name): 200, 205, 207, 209 (city, line 1, line 3, postal code), 1139 and
  1140 (address missing, not valid), 1141 (currency does not fit the country), 1142 (currency not accepted there),
  1143 (no way to pay), 1144 and 1145 (tax data), 1001 and 106 (no right).

```json
{"ParentCustomerId": "9000000201",
 "Customer": {"Name": "Example Plumbing [AB12CD34EF56]", "Industry": "Services", "MarketCountry": "US", "MarketLanguage": "English"},
 "Account": {"Name": "Example Plumbing [AB12CD34EF56]", "ParentCustomerId": "9000000201", "CurrencyCode": "USD",
  "TimeZone": "EasternTimeUSCanada",
  "BusinessAddress": {"BusinessName": "Example Plumbing LLC", "Line1": "100 Example Street", "City": "Springfield",
   "StateOrProvince": "MA", "PostalCode": "01101", "CountryCode": "US"}}}
{"CustomerId": "9000000202", "CustomerNumber": "C000000000", "AccountId": "9000000102", "AccountNumber": "X000EXAN",
 "CreateTime": "2027-01-04T15:00:00Z"}
```

### findAccounts

Page: https://learn.microsoft.com/en-us/advertising/customer-management-service/searchaccounts?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/customer-management-service/predicate?view=bingads-13
Read: 2026-12-22
Confirmed: no, whether a search by our CustomerId also returns the accounts of the customers under us
Request: POST https://clientcenter.api.bingads.microsoft.com/CustomerManagement/v13/Accounts/Search

The request, paging and fields are those of the second request of `listAccounts`. The one predicate is:

- with a marker: `{"Field": "AccountName", "Operator": "Contains", "Value": "<marker>"}`. The page does not say how far it looks; our reading: over all accounts our user can reach. The marker has 12
  characters, over the least of 4. Nor does it say whether `Contains` looks at the case, so `parse` keeps only names that hold the marker exactly.
- without: `{"Field": "CustomerId", "Operator": "Equals", "Value": "<our customer id>"}`. The page says only that it searches the
  customer's id. `createAccount` puts each account into a **new** customer, so the accounts we made may be missing from
  this list. A sister operation (`GetAccountsInfo`) returns linked accounts too unless told otherwise,
  which speaks for them being there. If the live check shows they are missing, the predicate `UserId` finds every account our
  user can reach, but needs the user's id first, as in `listAccounts`. The answer of `User/Query` helps too: `CustomerRoles[].LinkedAccountIds`
  holds the ids of the accounts an aggregator made with `Customer/Signup` (`customer-management-service/customerrole` says so in words).

`ParentCustomerId` of the result is the new customer, the `managerId` for all later calls. A new account can be missing for up to five minutes: no result right after a
create proves nothing.

```json
{"Predicates": [{"Field": "AccountName", "Operator": "Contains", "Value": "AB12CD34EF56"}],
 "Ordering": [{"Field": "Id", "Order": "Ascending"}], "PageInfo": {"Index": 0, "Size": 100}}
{"Accounts": [{"Id": "9000000102", "ParentCustomerId": "9000000202", "Name": "Example Plumbing [AB12CD34EF56]", "CurrencyCode": "USD",
  "TimeZone": "EasternTimeUSCanada", "AccountLifeCycleStatus": "Draft", "AccountFinancialStatus": "ClearFinancialStatus", "PauseReason": null}]}
```

### setTargets

Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/addcampaigncriterions?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/locationcriterion?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/radiuscriterion?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/biddablecampaigncriterion?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/negativecampaigncriterion?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/campaigncriteriontype?view=bingads-13
Read: 2026-12-22
Confirmed: no, which code says that the same place is there already; the fields are on the pages
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/CampaignCriterions

Sent: `CriterionType: "Targets"` (one value; places, radii and the intent go together under it) and `CampaignCriterions`, at most 100 rows:

| Row | `Type` | `Criterion` | `CriterionBid` |
| --- | --- | --- | --- |
| place | `BiddableCampaignCriterion` | `Type` `LocationCriterion`, `LocationId` (id) | `{"Type": "BidMultiplier", "Multiplier": 0}` |
| radius | `BiddableCampaignCriterion` | `Type` `RadiusCriterion`, `LatitudeDegrees` (-85 to 85), `LongitudeDegrees` (-180 to 180), `Radius` (a whole number **sent as text**, `"2"`; 1 to 800 with `Kilometers`, 1 to 500 with `Miles`), `RadiusUnit` | the same |
| excluded place | `NegativeCampaignCriterion` | `Type` `LocationCriterion`, `LocationId` | none |

- Every row also has `CampaignId`. `Id` and `Status` must be missing (4505). The request names no account.
- `CriterionBid`: one page calls it optional (0 when missing), another says it must be a `BidMultiplier`. Sending 0 satisfies both.
- **A radius cannot be excluded.** `RadiusCriterion.Radius` is `long`: only whole numbers, and in JSON a quoted text, as the tab of `/radiuscriterion` and `msads 13.0.31` (`openapi_client/models/campaign/radius_criterion.py`) show; the latitude and longitude are bare numbers. `Name` (50 characters) is optional and not sent.
- **Without any row the campaign is shown in the whole world**, and to people of every age and at every hour. All rows of place, excluded place and radius count as one set. When an ad group has one row of its own, none of the campaign's hold for it; we make none there.
- The first row brings a row of intent with it, the wide one: see "Open: location intent" and `setIntent`.
- **Rows of excluded places alone do not limit the campaign** (our reading: the pages say only that an excluded place gets no ads): it is shown in the rest of the world. So before a campaign is switched on, `readTargets` must show at least one
  **wanted** place or radius; an excluded one is no proof.
- Status of a place in the file: `Deprecated` can be neither added nor changed. For `Pending Deprecation` the pages disagree: the page of the file says that it still works for up to 30 days, `/locationcriterion` that it is
  no longer used. Send only `Active` ones. A row that was added earlier can lose its effect in this way while `readTargets` still returns it.
- Limits: 100 rows in a call; for a campaign 10,000 places with the excluded ones, 2,000 radii.
- Read: `CampaignCriterionIds` (in the order of the request, `null` for a refused row) and `NestedPartialErrors`: here the **outer** entry is the row (`Index`, `Code`), and its `BatchErrors` are about parts of it. Some rows can be
  added while others are refused. Done only when every row has an id.
- An age range or a gender in a search campaign only changes the bid; it shuts nobody out by itself.
- Codes that fit: 1464 (place unknown), 1458, 1459, 2943 (radius), 2822 (a place and its exclusion contradict each other), 4141, 4142 (kind), 4502 (too many rows). For a row that exists already the page names none; 4517, 4521, 1043 and 807 are all possible, all `conflict`.

```json
{"CriterionType": "Targets", "CampaignCriterions": [
  {"Type": "BiddableCampaignCriterion", "CampaignId": "9000000301", "Criterion": {"Type": "LocationCriterion", "LocationId": "190"},
   "CriterionBid": {"Type": "BidMultiplier", "Multiplier": 0}},
  {"Type": "NegativeCampaignCriterion", "CampaignId": "9000000301", "Criterion": {"Type": "LocationCriterion", "LocationId": "90000099"}}]}
{"CampaignCriterionIds": ["9000001001", null], "NestedPartialErrors": [{"Index": 1, "Code": 1464, "ErrorCode": "CampaignServiceInvalidLocationId",
  "Message": "The location identifier is not valid.", "Details": null, "FieldPath": null, "Type": "BatchErrorCollection", "BatchErrors": []}]}
```

### readTargets

Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/getcampaigncriterionsbyids?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/campaigncriteriontype?view=bingads-13
Read: 2026-12-22
Confirmed: no, what the answer holds for a campaign without a row of that type
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/CampaignCriterions/QueryByIds

- Sent: `CampaignId`, `CampaignCriterionIds: null` (all rows of the campaign; or at most 100 ids) and `CriterionType`, **exactly one** of `Location`, `Radius`, `LocationIntent`. `Targets` is not allowed here. `ReturnAdditionalFields` is not needed.
- Read: `CampaignCriterions[]` (an entry can be `null`) and `PartialErrors`:

| Field | Type | Meaning |
| --- | --- | --- |
| `Id` | id | the id of the row |
| `Type` | `BiddableCampaignCriterion`, `NegativeCampaignCriterion` | the second: excluded |
| `Status` | `Active` (the only one in use), `Paused`, `Deleted` | anything but `Active` counts as absent for a wanted place |
| `Criterion.LocationId`, `.DisplayName`, `.LocationType` | id, text, text | the place |
| `Criterion.LatitudeDegrees`, `.LongitudeDegrees`, `.Radius`, `.RadiusUnit` | numbers, text | the radius; `Miles` must be turned into kilometres (1.609344) |
| `Criterion.IntentOption` | `PeopleIn`, `PeopleInOrSearchingForOrViewingPages` | the intent; any other word is not `PeopleIn` |

- `Criterion.Type`: the JSON shows `LocationCriterion`, `RadiusCriterion`, `LocationIntentCriterion`; the text of the same pages says `Location`, `Radius`, `LocationIntent` "when you retrieve". `msads 13.0.31` sends and reads only the first three (`openapi_client/models/campaign/criterion.py`). Accept both.
- `Location` returns the wanted and the excluded places together (our reading: the kind is told by `Type`, and `campaigncriteriontype` counts both under this value).
- There is no paging, and a campaign can have 10,000 places: ask the gate for a larger answer. A partial error in this answer means that the list is not complete.
- The answer for no rows is probably an empty list; 4526 (`notFound`) is possible. Either means: the campaign is open to the whole world.

```json
{"CampaignId": "9000000301", "CampaignCriterionIds": null, "CriterionType": "LocationIntent"}
{"CampaignCriterions": [{"Id": "9000000301", "CampaignId": "9000000301", "Type": "BiddableCampaignCriterion", "Status": "Active",
  "Criterion": {"Type": "LocationIntentCriterion", "IntentOption": "PeopleInOrSearchingForOrViewingPages"}}], "PartialErrors": []}
```

### setIntent

Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/updatecampaigncriterions?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/locationintentcriterion?view=bingads-13
Read: 2026-12-22
Confirmed: no, the form of the answer when all went well (see "Open: answer of a change")
Request: PUT https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/CampaignCriterions

- Sent: `CriterionType: "Targets"` and `CampaignCriterions` with one row: `Type` `BiddableCampaignCriterion`, `CampaignId`, `Id` (from `readTargets`; both ids are required), `Criterion` with `Type` `LocationIntentCriterion` and `IntentOption` `PeopleIn`.
- **`CriterionBid` must be missing** for the intent; for places and radii it is required in a `PUT`, so this operation is not for them.
- **What is left out stays as it is** (`IntentOption` too: an empty one changes nothing).
- The row can never be deleted (2965). The third value, `PeopleSearchingForOrViewingPages`, is out of use: Microsoft turns it into the wide one without an error.
- Read: `NestedPartialErrors` only. No id comes back. 2966: the option is not valid; 2955, 4507, 4526: the id; 2956 and 5105: another row has this id.
- **Read back afterwards.** Only `readTargets` proves the intent.

```json
{"CriterionType": "Targets", "CampaignCriterions": [{"Type": "BiddableCampaignCriterion", "CampaignId": "9000000301", "Id": "9000000301",
  "Criterion": {"Type": "LocationIntentCriterion", "IntentOption": "PeopleIn"}}]}
{"NestedPartialErrors": []}
```

### placesFileUrl

Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/getgeolocationsfileurl?view=bingads-13
Read: 2026-12-22
Confirmed: yes
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/GeoLocationsFileUrl/Query

- Sent: `Version: "2.0"` (the only one; 2958), `LanguageLocale` (`en`, `es`, `fr`, `de`, `it`, `pt-BR`, `ja-JP`, `zh-Hant`; 2959), `CompressionType: "GZip"` (optional; left out the file is **not** compressed).
- Read: `FileUrl` (text), `FileUrlExpiryTimeUtc`, `LastModifiedTimeUtc` (dateTime, UTC). The address works for about 15 minutes; do not count on it. Download only when `LastModifiedTimeUtc` is later than last time; the guide advises to look once or twice a month.
- The request names no account: only the header does.

```json
{"Version": "2.0", "LanguageLocale": "en", "CompressionType": "GZip"}
{"FileUrl": "https://example0001.blob.core.windows.net/geo/en.csv.gz?sig=example", "FileUrlExpiryTimeUtc": "2027-01-04T15:15:00Z", "LastModifiedTimeUtc": "2026-12-01T00:00:00Z"}
```

### placesFile

Page: https://learn.microsoft.com/en-us/advertising/guides/geographical-location-codes?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/getgeolocationsfileurl?view=bingads-13
Read: 2026-12-22
Confirmed: no, the size of the file and its host; and it has no column for the country
Request: GET <the address of FileUrl, unchanged>

- No header with a secret or an id. The file is CSV in UTF-8, packed with GZip when that was asked for. The first two bytes tell (`1f 8b`): read a file that is not packed too.
- Columns, by name; new ones may be added, unknown ones are ignored, the order of the rows means nothing:

| Column | Meaning |
| --- | --- |
| `Location Id` | `id`, the value of `LocationCriterion.LocationId` |
| `Bing Display Name` | `label`: the parts from small to large with a bar between them, `Springfield\|Massachusetts\|United States`; in the language asked for |
| `Location Type` | `kind`: `City`, `County`, `Country`, `MetroArea`, `PostalCode`, `State`, later `Neighborhood` and others: pass on unknown words |
| `Replaces` | not used |
| `Status` | `Active`, `Pending Deprecation`, `Deprecated`. Only `Active` rows are given out |
| `AdWords Location Id` | an estimate of Google's id, may be empty; not used |

- **There is no country column.** The page forbids to read a hierarchy out of the display name. Yet nothing else tells the country, so the wire takes the last part of the English name and looks it up in the table "Country Codes" of the
  same page (227 names); a row whose country is not found gets an empty `country` and is never dropped in silence. This is our reading: it serves the search box only. What is sent to Microsoft is always the id.
- Several ids can have the same name.
- The page names no code: a wrong or expired address is answered by the store, not by Microsoft Advertising.

```json
{}
{"file in the GZip": "Location Id,Bing Display Name,Location Type,Replaces,Status,AdWords Location Id\n190,United States,Country,,Active,2840\n90000001,Springfield|Massachusetts|United States,City,,Active,\n"}
```

### createPhone

Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/addadextensions?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/calladextension?view=bingads-13
Read: 2026-12-22
Confirmed: no, the form in which the number is wanted
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/AdExtensions

- Sent: `AccountId` and `AdExtensions`, at most 100; we send one:

| Field | Type | Need |
| --- | --- | --- |
| `Type` | text | `CallAdExtension` |
| `CountryCode` | two letters | required; one of AR, AT, AU, BR, CA, CH, CL, CO, DE, DK, ES, FI, FR, GB, HK, ID, IE, IN, IT, MX, MY, NL, NZ, NO, PE, PH, SE, SG, TH, TW, US, VE, VN |
| `PhoneNumber` | text, at most 35 characters | required; must be valid in that country. Microsoft may change how it is written |
| `IsCallOnly` | boolean | optional; `false`: number and landing page |
| `IsCallTrackingEnabled` | boolean | optional; `false`: our own number, no number of Microsoft's |

- **Form of the number.** The page's text shows ten digits, and `guides/code-example-ad-extensions` sends a US number as ten digits. No page shows `+` with a country code. Our reading: send the digits of the national way of writing, without spaces, made from the E.164 number (`2025550142`; for London `02079460018`, with its leading 0).
- `RequireTollFreeTrackingNumber` must be missing when tracking is off (3875). `Scheduling` is not sent: the number shows at all hours.
- An extension has no name. A repeated request makes a second one; nothing marks it as ours.
- Read: `AdExtensionIdentities[]` (`Id`, `Version`), in the order of the request, and `NestedPartialErrors` with the row as the outer entry. A refused item is `null` there: `msads 13.0.31` has such entries in the list (`openapi_client/models/campaign/add_ad_extensions_response.py`). Done only with an `Id` at place 0.
- Codes: 3842 to 3844 (country), 3850, 3851, 3861 (number), 1381 (editorial), 3857 (`permission` by its name).
- **What a later `PUT` of an extension leaves out is deleted**, unlike everywhere else. This package has no such operation.

```json
{"AccountId": "9000000101", "AdExtensions": [{"Type": "CallAdExtension", "CountryCode": "US", "PhoneNumber": "2025550142", "IsCallOnly": false, "IsCallTrackingEnabled": false}]}
{"AdExtensionIdentities": [{"Id": "9000001101", "Version": 1}], "NestedPartialErrors": []}
```

### attachPhone

Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/setadextensionsassociations?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/calladextension?view=bingads-13
Read: 2026-12-22
Confirmed: no, what happens when the campaign has a number already, and the form of the answer when all went well
Request: POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/AdExtensionsAssociations/Set

- Sent: `AccountId`, `AdExtensionIdToEntityIdAssociations: [{AdExtensionId, EntityId}]` (at most 100) and `AssociationType: "Campaign"`. `EntityId` is the campaign's id.
- A call extension goes on **campaigns only**, not on an ad group and not on the account. A campaign has at most one. Whether a second one replaces the first or is refused is not said.
- Read: `PartialErrors` only. No id comes back; the rule of "Open: answer of a change" holds.
- Codes: 3812 (extension unknown), 3813, 3825, 3883 (association), 1100.

```json
{"AccountId": "9000000101", "AssociationType": "Campaign", "AdExtensionIdToEntityIdAssociations": [{"AdExtensionId": "9000001101", "EntityId": "9000000301"}]}
{"PartialErrors": []}
```

## Open points

### Open: fault body

Answer: the bare object with `Type`, `TrackingId` and its lists, as the page of each fault object shows it. `msads 13.0.31` reads the whole body as that object and tells the kind by its own `Type` (`openapi_client/models/campaign/application_fault.py`; `bingads/util.py` looks for `Errors` and `OperationErrors` at the top): there `ApplicationFault` is the name of the common base, not a member. Only the example in `guides/php-sdk-migration-soap-to-rest`, "Error Response Structure", shows the same object inside a member `ApplicationFault`. The reader accepts both: it takes `ApplicationFault` when that is an object, else the body itself, and then collects `Errors`, `OperationErrors`, `BatchErrors` and `EditorialErrors`, whatever `Type` says.
Confirmed: yes, the bare object by the object pages and msads 13.0.31; the wrapper of the one guide is read too

- Several errors: the first with a known code decides, in the order `Errors`, `OperationErrors`, `BatchErrors`.
- `EditorialErrors` entries have a `ReasonCode` but no `Code` in the template of the fault: class `policy`, code 1042. The page of the entry itself
  (`campaign-management-service/editorialerror`) lists an inherited `Code`: when one is there, it is the `code`; the class stays `policy`.
- No page shows the body of an answer that never reached the service (a 401 or 503 of a front server). It may be empty
  or HTML: then the HTTP status alone decides.

### Open: partial errors

Answer: a partial error comes inside a successful answer, not as a fault. The guides say the operation succeeds for the other items; the sample in `guides/php-sdk-migration-soap-to-rest` reads the partial errors from the answer of a call that did not fail. No page prints the number, but `msads 13.0.31` does: for every operation it declares one successful status, `200`, and the object of that status is the one that has `PartialErrors` (`openapi_client/api/campaign_management_service_api.py`, for example `update_campaigns`). The reader takes every 2xx as success and always looks into `PartialErrors` and `NestedPartialErrors`.
Confirmed: yes, 200 by msads 13.0.31

- When all items are refused, the pages still describe `null` entries with partial errors, not a fault. Our operations send
  one item, so this is the usual form of a refusal: a 2xx never proves that a change was made. Only an id in the answer does.

### Open: status of refusals

Answer: the page does not say. `guides/handle-service-errors-exceptions` says that errors come with HTTP 500, and gives the SOAP standard as the reason. The guides for the REST packages show handling of 400, 401, 403, 429 and 5xx (one also 404, 409 and 422), but as general handling, without saying which code comes with which status. The reader therefore lets 401, 403 and 429 decide by themselves (the contract's order: status first) and reads the body for every other status of 400 and above: there a known code decides, with 400 and with 500 alike. `msads 13.0.31` declares a fault body for exactly four statuses, 400, 401, 403 and 500, the same for all operations (`openapi_client/api/*_service_api.py`); it does not say which code comes with which.
Confirmed: no, neither a page nor msads 13.0.31 ties a code to a status in REST

- 401 is `auth`, 403 `permission`, 429 `rate`; `code` and `message` still come from the body when it can be read. 408 and 5xx without a known code: `transient`.
- A refusal can come with 500: Microsoft's own client expects a fault body there. So a 500 is not `transient` before its body was read.
- 401 and 403 can have a fault body too. It gives `code` and `message`, never another class.

### Open: payment codes

Answer: 1143 (the payment option should be set for this account) and 2204 (billing the open balance failed; only when an account is closed) are the only codes about money that is missing. Both come from Customer Management, without a symbolic name. No code says that an advertiser's card was declined or that an account is held for payment. That is seen in `getAccount`: `AccountFinancialStatus` `Hold` or `WriteOff`, or `PauseReason` 2 or 4.
Confirmed: yes

- Searched on 2026-12-22 in all 1,621 entries of `guides/operation-error-codes` for payment, billing, credit, invoice, finance,
  insertion, prepaid, balance, past due, settle and fund. Near misses, and not `billing`: 1137 and 1138 (invoice accounts may not
  change tax id or address: `invalid`), 1471 (a prepaid account cannot be linked by an agency: `invalid`), 2203 (no right to change
  the payment: `permission`), 475 to 480 (insertion orders, below).
- What Campaign Management answers for a held account is not said. 1008 (account status not valid for the operation) fits best.

### Open: answer of a change

Answer: `{"PartialErrors": []}`, an empty list. The pages of all operations say that the list "can be empty if there were no errors", and `guides/handle-service-errors-exceptions` that it holds only what failed. The one real JSON answer of Campaign Management on Microsoft's pages (`guides/uet-conversion-api-integration`, reading the key of a website tag) shows `"PartialErrors": []`. For the `PUT` and `DELETE` of campaigns, ad groups, ads and keywords no page shows an answer without errors, nor says that `null` or a missing member cannot come. `msads 13.0.31` does not settle it: in its models `PartialErrors` and `NestedPartialErrors` may be a list, `null` or missing, and each entry may be `null` (`openapi_client/models/campaign/update_campaigns_response.py` and the others alike), and the client treats all of them the same.
Confirmed: no, the empty list is shown for a read only, never for a change; msads 13.0.31 allows an empty list, null and no member

- **Rule for the wire** (setStatus, setBudget, setEndDay, setBid, attachPhone; with `NestedPartialErrors` for setIntent). Done: a 2xx whose body is a JSON object that **has** the member, and it is `[]`, `null`, or a list of nothing but `null`. An entry in the list: that error. Everything else is class
  `unknown`, outcome `unknown`: an empty body, `{}` without the member, HTML, a list with an entry that cannot be read. This is stricter than "No value" under "Values in JSON", on purpose: a pause that is wrongly believed costs money, a pause that is wrongly
  doubted costs one more read. When the live check shows that the member is left out, only this one function changes.
- The read after the change remains the proof. No answer of a change holds the new state.
- For creates the id decides, not the empty list.

### Open: location intent

Answer: yes, one other statement stands against it. The guide says twice that the wide row (`PeopleInOrSearchingForOrViewingPages`) is added with the first criterion, even when another was asked for in the same call. The pages `/locationcriterion`, `/radiuscriterion`, `/locationintentcriterion` and `bulk-service/campaign-location-intent-criterion` say that the wide row is added by itself, but also that the intent can be added or updated "whether or not" the campaign has other criteria; the last one shows a file that adds `PeopleIn` to a campaign. `/locationintentcriterion` allows `IntentOption` when adding, with the wide one as the default only when it is left out. None of them says what an explicit intent in the first call becomes. The id of the row: it is given by `readTargets` with `LocationIntent`. In Bulk it equals the id of the campaign today, and the page asks not to rely on that.
Confirmed: no, the pages do not settle whether an explicit intent in the first call is kept

- So the order of Q41.814 stands, because it is right in both cases: places first, read the intent's id, `PUT` `PeopleIn`, read back. The wire never makes the id up from the campaign's.
- Ad groups: when they have no place of their own, the campaign's places **and** the campaign's intent hold.

### Open: campaign time zone

Answer: in the campaign's. `/adgroup` says for `StartDate` and `EndDate` that the time follows the zone given at the campaign, and `/campaign` that `TimeZone` is used for reporting and for the start and end of an ad group. The end day runs until 23:59 there. "Deprecated" is not explained anywhere, not in the release notes either, and no replacement is named; adding still requires the field. `customer-management-service/advertiseraccount` says that the account's zone is **not** a default for campaigns made through this interface.
Confirmed: yes

- The wire sends the account's zone, so campaign and account agree and it does not matter which of them Microsoft will use one day.
- The zone of a campaign cannot be changed once it has or had an active or paused ad group (1131). A foreign campaign can have another zone than its account: its end day then ends at another hour. `WireObject` cannot say so.

### Open: report time zone

Answer: the pages contradict each other. `guides/reports`, "Time Zones in Reporting": the data of a report is always relative to UTC, and `ReportTimeZone` only settles which day is "today" for periods such as `Yesterday`. By that a row of a daily report is a **UTC day**. But `/campaign` says that the campaign's zone is used for reporting; the same guide calls data complete only when the day has ended "in all of the campaign time zones"; `guides/report-attributes-performance-statistics` puts the `Date` of the budget report into the campaign's zone; the text of code 2004 speaks of the day "in the respective time zone of one or more campaigns"; and the request pages say that the zone "helps you accurately scope data".
Confirmed: no, the pages disagree on whether a daily row is a day in UTC or in the campaign's zone

- The wire passes the day on as it stands in the file and shifts nothing: a daily sum cannot be moved to another day.
- For whoever uses the figures: until the live check, a row may be off by the account's distance to UTC (New York: the row of 4 January would run from 3 January 19:00 to 4 January 19:00). A daily limit must not be judged by one row alone near midnight: look at two days together. A sum over many days is hardly touched.
- Live check: an hourly report beside a daily one, for a day with known clicks.

### Open: leads column

Answer: `ConversionsQualified` exists at all five levels (account, campaign, ad group, ad, keyword), with the same words: a decimal number, without the goals that are kept out of the bids. `Conversions` exists at all five as well but is out of use since 2022: at the levels account, ad group, ad and keyword it returns **0**, at the campaign level an "integrated value" (probably: a whole number) that may be inaccurate. The page of `ConversionsQualified` also says that not everyone has this column yet, but not what such an account gets.
Confirmed: no, what an account without the column gets (a refusal, an empty value or 0); the column stands at all five levels in msads 13.0.31 too

- Ask for `ConversionsQualified` at every level. **Never fall back to `Conversions`**: its 0 would look like "no leads". When the column is missing in the file, the report is unreadable, not empty.
- `Revenue` is not out of use and leaves out the same goals. `AllConversionsQualified` and `AllRevenue` count every goal.

### Open: e-mail normalisation

Answer: `/offlineconversion` says only "hashed with SHA-256". The rules stand on the page of another interface, `guides/uet-conversion-api-integration` (website events), for the same purpose, enhanced conversions: (1) trim both ends; (2) remove all dots before the `@`; (3) remove an alias (`+` and what follows, before the `@`); (4) lower case; (5) SHA-256, lower-case hex. For **every** domain, not only for one mail service. Telephone: E.164 with `+` and country code, then the same hash.
Confirmed: no, the rules are written for another interface than this operation

- Checked here: the example hashes on that page are the SHA-256 of `john@contoso.com` and of `+14255551234`.
- Dots after the `@` stay. When nothing is left before the `@`, or there is no `@`, the value is left out.
- A wrong normalisation does no harm but a missed match: no error comes back. So the live check cannot see it either; it shows only in the number of matches.

### Open: duplicate results

Answer: the page does not say it for entries with only a hash. Named are only the click id and the time: the same `MicrosoftClickId` with the same `ConversionTime` counts once, the first one, and the others are ignored without an error. `/applyofflineconversions` also says, without naming a key, that the same conversion cannot be applied twice and that the first is used. There is no field for a key of our own.
Confirmed: no, nothing is said about a repeat that has only hashes

- Whoever sends must not repeat an entry with only hashes after an outcome `unknown`, unless he accepts that it may count twice. `at` is always sent unchanged, to the same digit, so that a repeat with a click id is recognised.
- With `CountType` `Unique` a second result of the same click would not count; with our `All` it does when the time differs.

### Open: click id tagging

Answer: on. `/accountproperty` says that `MSCLKIDAutoTaggingEnabled` is set to `true` for a new account and can be switched off by hand; and that it goes to `true` by itself each time an offline goal (or most other goals) is added or changed, by hand or through this interface.
Confirmed: yes

- So `createConversion` switches it on for the account. An account that was here before and has it off gets no `msclkid` until then. TADB2 reads and sets it:
  `POST https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/AccountProperties/Query` with `{"AccountPropertyNames": ["MSCLKIDAutoTaggingEnabled"]}` gives `AccountProperties: [{Name, Value}]`, `Value` as the **text** `"true"` or `"false"`;
  `POST …/AccountProperties/Set` with `{"AccountProperties": [{"Name": "MSCLKIDAutoTaggingEnabled", "Value": "true"}]}` answers `{}`, all or nothing (pages `/getaccountproperties`, `/setaccountproperties`).
- The id is appended to the landing address as `msclkid`. Our landing pages must keep it.

### Open: image size

Answer: two limits. `/image`, the page of the field itself: the base64 text has at most 102,400 characters, which are 76,800 bytes of picture. `/responsivead`, about the same pictures from the same library: a file has at most 5 MB. The error page speaks of "megabytes" (4005) without a number.
Confirmed: no, the pages disagree (76,800 bytes against 5 MB)

- Our reading for `IMAGE_LIMITS`: 76,800 bytes (102,400 characters), 40 by 20 to 2,592 by 2,048 pixels, JPEG or PNG. The smaller limit is right under both pages, and search ads carry no picture, so nothing is lost. The live check may raise it.
- 5 MB would not fit anyway: as base64 it is about 7 million characters, more than the 6,291,456 bytes the contract allows for this request.

### Open: places file

Answer: size: the page does not say; no page gives a number of bytes or rows. Host: no page names one; the page only says that the address is temporary. GZip: yes, with `CompressionType: "GZip"`, the only packing the page supports (`msads 13.0.31` also has the word `Zip`; the wire does not use it); without it the file comes unpacked. Columns: `Location Id`, `Bing Display Name`, `Location Type`, `Replaces`, `Status`, `AdWords Location Id`; new ones may come. The word for a row in use is `Active`; the others are `Pending Deprecation` and `Deprecated`.
Confirmed: no, neither the size nor the host is on a page

- Whether the packed file fits into 8,388,608 bytes is open, so `placesFile` needs its own clear error for a file that is cut off or too large. Always ask for GZip.
- `*.blob.core.windows.net` is on **no** page we read, neither for this file nor for reports. The list of hosts stays closed; another host must show as `unexpected_host`.
- `/locationcriterion` writes the second word as `PendingDeprecation`. It makes no difference: only `Active` passes.

## Sensitive categories

Page: https://learn.microsoft.com/en-us/advertising/guides/show-ads-target-audience?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/agecriterion?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/gendercriterion?view=bingads-13
Read: 2026-12-22

- **The rule** (the same note on all three pages): whoever advertises financial, insurance, education, career and employment, or housing services **may not use demographic traits of persons, such as age, gender or location, to personalise advertising or to
  segment or profile customers**. Place is named among the traits. Credit is not named by itself; it falls under "financial". Insurance and education are named, although our contract has no category for them.
- The page gives no exception and no smallest size for a place, unlike other platforms. The same guide advises every advertiser to set at least the country as a place. Our reading: a whole country is in order, because it is where the offer holds and says nothing about a
  person; a postal code, a district or a radius is not. A state or a city lies between, and the page does not settle it.
- **Microsoft has no field in which a campaign declares such a category**, and no error code of the error page speaks of it. So nothing stops a wrong campaign when it is made; a refusal or a closed account comes later.
- `IsPolitical` is the only declaration there is, and political campaigns are refused.
- For the wire: `createCampaign` cannot send `categories` and says so in `WIRE_NOTES`. `setTargets` does not see the category. TADK and TADA decide which places are allowed for `housing`, `employment` and `credit`, and should treat insurance and education alike.
- Microsoft's general policy pages (about.ads.microsoft.com) lie outside the documentation this step may read. They were not read.

## Error codes

Page: `guides/operation-error-codes` (1,621 entries, last changed 2026-10-29). Read 2026-12-22.

**A number alone is not enough.** The page warns that some numbers are used twice, by different services. Ten are:
205, 207, 209, 1133, 1134, 1135, 1137, 1147, 1410 and 5051. For us it matters most that **207 is "too many reports" in
Reporting and "address line 3 is not valid" in Customer Management**, where `createAccount` can meet it. The operation errors and batch errors
of Customer Management and Customer Billing have no symbolic name. Their `AdApiFaultDetail` does have one (`ErrorCode` in `Errors`): sign-in, rights and call rate (105, 106, 109, 117) can
arrive that way. So read `ErrorCode` for every service, and expect it to be missing. This gives:

- 207 is `rate` only when `ErrorCode` is `ConcurrentRequestOverLimit`; without a name it is `invalid`.
- 205, 207 and 209 without a name are parts of the address: `invalid`.
- The rule for names (`…NotEnabledForCustomer`) cannot work for an operation error of Customer Management or Customer Billing.

The codes of Q41.805, all found on the page with the meaning the spec gives them, except where the note says otherwise:

| Class | Code | Symbolic name | Note |
| --- | --- | --- | --- |
| `auth` | 105 | `InvalidCredentials` | Wrong or inactive access token, wrong developer token, or an inactive account |
| `auth` | 109 | `AuthenticationTokenExpired` |  |
| `auth` | 120 | `UserLoginAccessDenied` |  |
| `auth` | 122 | `PersonalIdentityNotAvailable` | The person must sign in with a work account |
| `permission` | 106 | `UserIsNotAuthorized` | The user lacks one object named in the request |
| `rate` | 117 | `CallRateExceeded` |  |
| `rate` | 207 | `ConcurrentRequestOverLimit` | Two meanings. `rate` only with this name; see below |
| `policy` | 1042 | `CampaignServiceEditorialValidationError` |  |
| `notFound` | 1044 | `CampaignServiceEntityDoesNotExist` |  |
| `notFound` | 1100 | `CampaignServiceInvalidCampaignId` |  |
| `notFound` | 1201 | `CampaignServiceInvalidAdGroupId` |  |
| `notFound` | 1308 | `CampaignServiceInvalidAdId` |  |
| `notFound` | 1501 | `CampaignServiceInvalidKeywordId` |  |
| `notFound` | 2101 | `ReportingServiceReportNotFound` |  |
| `notFound` | 5314 | `InvalidConversionGoalId` |  |
| `conflict` | 807 | `DuplicateCriterion` |  |
| `conflict` | 1043 | `CampaignServiceEntityAlreadyExists` |  |
| `conflict` | 1115 | `CampaignServiceCannotCreateDuplicateCampaign` |  |
| `conflict` | 1129 | `CampaignServiceCampaignAlreadyExists` |  |
| `conflict` | 1214 | `CampaignServiceCannotCreateDuplicateAdGroup` |  |
| `conflict` | 1313 | `CampaignServiceDuplicateAd` |  |
| `conflict` | 1517 | `CampaignServiceDuplicateKeyword` |  |
| `conflict` | 1542 | `CampaignServiceKeywordAndMatchTypeCombinationAlreadyExists` |  |
| `conflict` | 5316 | `DuplicateConversionGoalName` |  |
| `conflict` | 5317 | `ConversionGoalNameAlreadyExists` |  |
| `invalid` | 1008 | `CampaignServiceInvalidAccountStatus` | Also what a closed or held account may answer; `getAccount` tells why |
| `invalid` | 1102 | `CampaignServiceInvalidAccountId` |  |
| `invalid` | 1159 | `CampaignServiceCannotUpdateSharedBudget` | The budget is shared |
| `invalid` | 4912 | `CampaignServiceBudgetAmountIsBelowLimit` |  |
| `invalid` | 5600 | `OfflineConversionsNullOrEmpty` | So a results request with an empty list is refused |
| `invalid` | 5601 | `OfflineConversionsLimitExceeded` |  |
| `invalid` | 5602 | `OfflineConversionIsNull` |  |
| `invalid` | 5603 | `OfflineConversionMicrosoftClickIdNullOrEmpty` |  |
| `invalid` | 5604 | `OfflineConversionMicrosoftClickIdInvalid` |  |
| `invalid` | 5605 | `OfflineConversionNameNullOrEmpty` |  |
| `invalid` | 5606 | `OfflineConversionNameInvalid` |  |
| `invalid` | 5607 | `OfflineConversionTimeInvalid` |  |
| `invalid` | 5608 | `OfflineConversionTimeNullOrEmpty` |  |
| `invalid` | 5609 | `OfflineConversionTimeOutOfWindow` |  |
| `invalid` | 5610 | `OfflineConversionValueInvalid` |  |
| `invalid` | 5611 | `OfflineConversionCurrencyCodeInvalid` |  |
| `transient` | 5612 | `OfflineConversionsApplyFailed` | `transient`, not `invalid` (the spec lists it apart too) |
| `permission` | 5613 | `OfflineConversionPilotNotEnabledForCustomer` | `permission` by its name, although it lies in 5600 to 5627 |
| `invalid` | 5614 | `FutureConversionTimeCannotBeSet` |  |
| `invalid` | 5615 | `OfflineConversionNotAcceptedForGoal` | The goal is younger than 2 hours: it works later |
| `invalid` | 5616 | `ConversionTimeEarlierThanClickTime` |  |
| `invalid` | 5617 | `ClickIdDateTimeOutsideGoalConversionWindow` |  |
| `invalid` | 5618 | `OfflineConversionInvalidAdjustmentType` |  |
| `invalid` | 5619 | `OfflineConversionAdjustmentTimeNullOrEmpty` |  |
| `invalid` | 5620 | `OfflineConversionAdjustmentTimeEarlierThanConversionTime` |  |
| `invalid` | 5621 | `OfflineConversionAdjustmentTimeInvalid` |  |
| `invalid` | 5622 | `OfflineConversionFutureAdjustmentTimeCannotBeSet` |  |
| `invalid` | 5623 | `OfflineConversionAdjustmentTimeOutOfWindow` |  |
| `invalid` | 5624 | `OfflineConversionAdjustmentValueNotExpected` |  |
| `invalid` | 5625 | `OfflineConversionAdjustmentValueRequired` |  |
| `invalid` | 5626 | `OfflineConversionCurrencyValueRequired` |  |
| `invalid` | 5627 | `OfflineConversionRestateRetractNotSupported` |  |
| `invalid` | 611274 | `MaxCpcCannotBeAdded` |  |
| `transient` | 0 | `InternalError` | Also used for a refusal without a mapped code |

- **Names that end in `NotEnabledForCustomer`** (34 on the page): `permission`. The name wins over the number, so 5613 is `permission`.
- **`EditorialError`**: every batch error with this `Type` is `policy`, whatever its code.
- **`PoliticalCampaignsAreNotSupported`**: `policy`. The campaign page names it; the error page does not have it, so its number is unknown.
  Match the name.

Codes beyond the spec's table that our operations can meet. The classes are ours, and TADBS04 takes them as they stand here; the numbers and names are the page's:

| Class (our proposal) | Code | Symbolic name | Note |
| --- | --- | --- | --- |
| `auth` | 108 | `UserCompromised` | Microsoft suspects a break-in; a new password is needed |
| `auth` | 123 | `WorkIdentityNotAvailable` | A personal account is needed |
| `auth` | 124 | `PersonalIdentityMigratedToWork` | The personal account moved to a work account |
| `auth` | 125 | `PersonalIdentityNotAllowedByCustomer` | The organisation asks for its work address |
| `auth` | 126 | `IdentityTypeMismatch` | The kind of sign-in does not fit the account |
| `permission` | 2003 | `ReportingServiceAccountNotAuthorized` | Reporting's own form of 106 |
| `transient` | 1010 | `CampaignServiceSystemInReadOnlyMode` | Only reading is possible for now |
| `transient` | 1011 | `CampaignServiceFutureFeatureCode` | Described as an internal error |
| `conflict` | 4149 | `CampaignServiceConcurrentStoreModification` | Something else changed the data at the same time |
| `conflict` | 4152 | `CampaignServiceDuplicateAdGroupCriterion` |  |
| `conflict` | 4335 | `CampaignServiceNegativeKeywordAlreadyExists` | The negative keyword is there already |
| `conflict` | 4517 | `CampaignCriterionAlreadyExists` |  |
| `conflict` | 4521 | `DuplicateCampaignCriterion` |  |
| `notFound` | 210 | `EntityNotExistent` |  |
| `notFound` | 3812 | `CampaignServiceInvalidAdExtensionId` |  |
| `notFound` | 4151 | `CampaignServiceAdGroupCriterionDoesNotExist` |  |
| `notFound` | 4339 | `CampaignServiceNegativeKeywordNotFound` |  |
| `notFound` | 4526 | `CampaignServiceCampaignCriterionCampaignCriterionDoesNotExist` |  |
| `policy` | 1376 | `CampaignServiceEditorialErrorInAdTitle` |  |
| `policy` | 1377 | `CampaignServiceEditorialErrorInAdText` |  |
| `policy` | 1378 | `CampaignServiceEditorialErrorInAdDisplayUrl` |  |
| `policy` | 1379 | `CampaignServiceEditorialErrorInAdDestinationUrl` |  |
| `policy` | 1380 | `CampaignServiceEditorialErrorInAdBusinessName` |  |
| `policy` | 1381 | `CampaignServiceEditorialErrorInAdPhoneNumber` |  |
| `policy` | 1397 | `CampaignServiceEditorialGenericError` | The name `CampaignServiceEditorialGenericError` stands at 1398 too |
| `invalid` | 116 | `RequestMissingHeaders` |  |
| `invalid` | 303 | `ApiVersionNoLongerSupported` | The version has ended: staff must act |
| `invalid` | 516 | `CampaignServiceIdsNotPassed` | The ids asked for are of another type than `CampaignType` or `AdTypes` says; the campaign page calls it `EntityIdFilterMismatch` |
| `invalid` | 1009 | `CampaignServiceAccountIdMissingInRequestHeader` | The header `CustomerAccountId` was missing |
| `invalid` | 1045 | `CampaignServiceEntityMaxLimitReached` | A limit of the platform on the number of objects |
| `invalid` | 1117 | `CampaignServiceMaximumCampaignsReached` | Too many campaigns in the account |
| `invalid` | 1213 | `CampaignServiceMaximumAdGroupsReached` | Too many ad groups in the campaign |
| `invalid` | 1518 | `CampaignServiceMaxKeywordsReachedForAccount` | Too many keywords in the account |
| `invalid` | 1519 | `CampaignServiceMaxKeywordsReachedForAdGroup` | Too many keywords in the ad group |
| `invalid` | 1551 | `CampaignServiceKeywordTransactionalDependencyFailed` | Refused because another item of the same request was |
| `invalid` | 4338 | `CampaignServiceNegativeKeywordDuplicateFound` | Twice in the same request |
| `invalid` | 4345 | `CampaignServiceDuplicateNegativeKeyword` |  |
| `invalid` | 2004 | `ReportingServiceNoCompleteDataAvaliable` | Only with `ReturnOnlyCompleteData: true`, which we do not send |

The same for Customer Management and Customer Billing, whose operation errors have no name:

| Class (our proposal) | Code | Meaning |
| --- | --- | --- |
| `permission` | 1001 | The user has no right (also: the wrong kind of sign-in) |
| `permission` | 2203 | No right to change the payment |
| `permission` | 478 | The customer may not add or change insertion orders |
| `billing` | 1143, 2204 | See "Open: payment codes" |
| `conflict` | 1410, 1424 | Already invited; already managed by another agency |
| `conflict` | 1472 | The account is being linked or unlinked: try again after 5 to 30 minutes |
| `transient` | 2208 | A fault on Microsoft's side: try later |
| `invalid` | 200, 205, 207, 209, 1139 to 1148, 2207 | Address, currency and tax data (1143 excepted) |
| `invalid` | 474, 3030, 3079, 3080, 2180 | A search without or with a wrong predicate or page |
| `invalid` | 2192 | The status of the account does not allow a change |
| `invalid` | 475, 476, 477, 479, 480 | Insertion orders |

- 1410 with the name `CampaignServiceDuplicateMetroAreaLocationTarget` is another error (`invalid`).
- Limits on numbers of objects (1045, 1117, 1213, 1518, 1519) stay `invalid`, because the spec's table has no `quota` row for Microsoft. The contract's word
  for `quota` ("the account's quota is used up") would fit them too; the design's table gives Microsoft none, so `invalid` stands.
- 5615 (results sent less than two hours after the goal was made) is `invalid` by the table, though it works later. TADBS11 must not treat it as final without a look at the code.

## Time zones

Page: https://learn.microsoft.com/en-us/advertising/guides/time-zones?view=bingads-13 (campaigns)
Page: https://learn.microsoft.com/en-us/advertising/customer-management-service/timezonetype?view=bingads-13 (accounts)
Read: 2026-12-22

Each list has 75 names. **Three names are spelled differently** in the two lists:

| Campaign (`Campaign.TimeZone`) | Account (`AdvertiserAccount.TimeZone`) |
| --- | --- |
| `IslandamabadKarachiTashkent` | `IslamabadKarachiTashkent` |
| `Newfoundland and Labrador` | `Newfoundland` |
| `Yangon` | `Rangoon` |

The first looks like a slip on the page. Accept both spellings when reading; send the spelling of the object. No US zone is concerned. `msads 13.0.31` has the 75 names of the account and the 75 of the report letter for letter as given here
(`openapi_client/models/customer/time_zone_type.py`, `models/reporting/report_time_zone.py`); the campaign's zone is plain text there, so the first column rests on the page alone.

The page gives a name, a description and the offset without summer time. It gives **no IANA names** and does not mention summer time: the
IANA columns are our mapping. Every IANA name below was checked with Node's time zone data (2026e): its offset outside summer time in 2027 is the page's.
Names whose offset differs today were left out, because the days of an account would shift. "Read as" is the name `timeZone` gets; the names under "also sent for" are
accepted in a request. The column "Summer time" is of the IANA zone.

| Microsoft's name | Offset | Read as | Also sent for | Summer time | Note |
| --- | --- | --- | --- | --- | --- |
| `AbuDhabiMuscat` | UTC+4 | `Asia/Dubai` | `Asia/Muscat` | no |  |
| `Adelaide` | UTC+9.5 | `Australia/Adelaide` |  | yes |  |
| `Alaska` | UTC-9 | `America/Anchorage` | `America/Juneau`, `America/Sitka`, `America/Metlakatla`, `America/Yakutat`, `America/Nome` | yes |  |
| `AlmatyNovosibirsk` | UTC+6 | none |  |  | No place it names is at UTC+6 any more (Almaty +5, Novosibirsk +7) |
| `AmsterdamBerlinBernRomeStockholmVienna` | UTC+1 | `Europe/Berlin` | `Europe/Amsterdam`, `Europe/Zurich`, `Europe/Rome`, `Europe/Stockholm`, `Europe/Vienna`, `Europe/Oslo`, `Europe/Luxembourg` | yes |  |
| `Arizona` | UTC-7 | `America/Phoenix` |  | no |  |
| `AstanaDhaka` | UTC+6 | `Asia/Dhaka` |  | no | Astana itself is at +5 today |
| `AthensBuckarestIstanbul` | UTC+2 | `Europe/Athens` | `Asia/Beirut` | yes | Istanbul and Minsk are at +3 today |
| `AtlanticTimeCanada` | UTC-4 | `America/Halifax` | `Atlantic/Bermuda` | yes |  |
| `AucklandWellington` | UTC+12 | `Pacific/Auckland` |  | yes |  |
| `Azores` | UTC-1 | `Atlantic/Azores` |  | yes |  |
| `Baghdad` | UTC+3 | `Asia/Baghdad` |  | no |  |
| `BakuTbilisiYerevan` | UTC+4 | `Asia/Baku` | `Asia/Tbilisi`, `Asia/Yerevan` | no |  |
| `BangkokHanoiJakarta` | UTC+7 | `Asia/Bangkok` | `Asia/Ho_Chi_Minh`, `Asia/Jakarta` | no |  |
| `BeijingChongqingHongKongUrumqi` | UTC+8 | `Asia/Shanghai` | `Asia/Hong_Kong` | no |  |
| `BelgradeBratislavaBudapestLjubljanaPrague` | UTC+1 | `Europe/Prague` | `Europe/Belgrade`, `Europe/Bratislava`, `Europe/Budapest`, `Europe/Ljubljana` | yes |  |
| `BogotaLimaQuito` | UTC-5 | `America/Bogota` | `America/Lima`, `America/Guayaquil` | no |  |
| `Brasilia` | UTC-3 | `America/Sao_Paulo` |  | no |  |
| `Brisbane` | UTC+10 | `Australia/Brisbane` |  | no |  |
| `BrusselsCopenhagenMadridParis` | UTC+1 | `Europe/Paris` | `Europe/Brussels`, `Europe/Copenhagen`, `Europe/Madrid` | yes |  |
| `Bucharest` | UTC+2 | `Europe/Bucharest` |  | yes |  |
| `BuenosAiresGeorgetown` | UTC-3 | `America/Argentina/Buenos_Aires` |  | no | Georgetown (Guyana) is at -4 today |
| `Cairo` | UTC+2 | `Africa/Cairo` |  | yes |  |
| `CanberraMelbourneSydney` | UTC+10 | `Australia/Sydney` | `Australia/Melbourne` | yes |  |
| `CapeVerdeIsland` | UTC-1 | `Atlantic/Cape_Verde` |  | no |  |
| `CaracasLaPaz` | UTC-4 | `America/La_Paz` | `America/Caracas`, `America/Puerto_Rico`, `America/St_Thomas` | no | Puerto Rico and the US Virgin Islands: our choice, same offset and no summer time |
| `CasablancaMonrovia` | UTC+0 | `Africa/Monrovia` |  | no | Casablanca is at +1 today |
| `CentralAmerica` | UTC-6 | `America/Guatemala` | `America/Costa_Rica`, `America/El_Salvador`, `America/Tegucigalpa`, `America/Managua` | no |  |
| `CentralTimeUSCanada` | UTC-6 | `America/Chicago` | `America/Menominee`, `America/Indiana/Knox`, `America/Indiana/Tell_City`, `America/North_Dakota/Center`, `America/North_Dakota/New_Salem`, `America/North_Dakota/Beulah` | yes |  |
| `ChennaiKolkataMumbaiNewDelhi` | UTC+5.5 | `Asia/Kolkata` |  | no |  |
| `ChihuahuaLaPazMazatlan` | UTC-7 | `America/Mazatlan` |  | no | Chihuahua is at -6 today |
| `Darwin` | UTC+9.5 | `Australia/Darwin` |  | no |  |
| `EasternTimeUSCanada` | UTC-5 | `America/New_York` | `America/Detroit`, `America/Kentucky/Louisville`, `America/Kentucky/Monticello`, `America/Toronto` | yes |  |
| `Ekaterinburg` | UTC+5 | `Asia/Yekaterinburg` |  | no |  |
| `FijiKamchatkaMarshallIsland` | UTC+12 | `Pacific/Fiji` | `Asia/Kamchatka`, `Pacific/Majuro` | no |  |
| `Greenland` | UTC-3 | none |  |  | Greenland is at -2 since 2023 |
| `GreenwichMeanTimeDublinEdinburghLisbonLondon` | UTC+0 | `Europe/London` | `Europe/Dublin`, `Europe/Lisbon` | yes |  |
| `GuadalajaraMexicoCityMonterrey` | UTC-6 | `America/Mexico_City` | `America/Monterrey` | no |  |
| `GuamPortMoresby` | UTC+10 | `Pacific/Guam` | `Pacific/Port_Moresby`, `Pacific/Saipan` | no |  |
| `HararePretoria` | UTC+2 | `Africa/Johannesburg` | `Africa/Harare` | no |  |
| `Hawaii` | UTC-10 | `Pacific/Honolulu` |  | no |  |
| `HelsinkiKyivRigaSofiaTallinnVilnius` | UTC+2 | `Europe/Helsinki` | `Europe/Kyiv`, `Europe/Riga`, `Europe/Sofia`, `Europe/Tallinn`, `Europe/Vilnius` | yes |  |
| `Hobart` | UTC+10 | `Australia/Hobart` |  | yes |  |
| `IndianaEast` | UTC-5 | `America/Indiana/Indianapolis` | `America/Indiana/Marengo`, `America/Indiana/Petersburg`, `America/Indiana/Vevay`, `America/Indiana/Vincennes`, `America/Indiana/Winamac` | yes |  |
| `InternationalDateLineWest` | UTC-12 | `Etc/GMT+12` |  | no |  |
| `IrkutskUlaanBataar` | UTC+8 | `Asia/Irkutsk` | `Asia/Ulaanbaatar` | no |  |
| `IslandamabadKarachiTashkent` | UTC+5 | `Asia/Karachi` | `Asia/Tashkent` | no | The account's name for it is `IslamabadKarachiTashkent` |
| `Jerusalem` | UTC+2 | `Asia/Jerusalem` |  | yes |  |
| `Kabul` | UTC+4.5 | `Asia/Kabul` |  | no |  |
| `Kathmandu` | UTC+5.75 | `Asia/Kathmandu` |  | no |  |
| `Krasnoyarsk` | UTC+7 | `Asia/Krasnoyarsk` |  | no |  |
| `KualaLumpurSingapore` | UTC+8 | `Asia/Singapore` | `Asia/Kuala_Lumpur` | no |  |
| `KuwaitRiyadh` | UTC+3 | `Asia/Riyadh` | `Asia/Kuwait` | no |  |
| `MidAtlantic` | UTC-2 | `Etc/GMT+2` | `Atlantic/South_Georgia` | no | Our choice: the page names no place |
| `MidwayIslandAndSamoa` | UTC-11 | `Pacific/Pago_Pago` | `Pacific/Midway` | no |  |
| `MoscowStPetersburgVolgograd` | UTC+3 | `Europe/Moscow` | `Europe/Volgograd` | no |  |
| `MountainTimeUSCanada` | UTC-7 | `America/Denver` | `America/Boise` | yes |  |
| `Nairobi` | UTC+3 | `Africa/Nairobi` |  | no |  |
| `Newfoundland and Labrador` | UTC-3.5 | `America/St_Johns` |  | yes | The account's name for it is `Newfoundland` |
| `Nukualofa` | UTC+13 | `Pacific/Tongatapu` |  | no |  |
| `OsakaSapporoTokyo` | UTC+9 | `Asia/Tokyo` |  | no |  |
| `PacificTimeUSCanadaTijuana` | UTC-8 | `America/Los_Angeles` | `America/Tijuana` | yes |  |
| `Perth` | UTC+8 | `Australia/Perth` |  | no |  |
| `Santiago` | UTC-4 | `America/Santiago` |  | yes |  |
| `SarajevoSkopjeWarsawZagreb` | UTC+1 | `Europe/Warsaw` | `Europe/Sarajevo`, `Europe/Skopje`, `Europe/Zagreb` | yes |  |
| `Saskatchewan` | UTC-6 | `America/Regina` |  | no |  |
| `Seoul` | UTC+9 | `Asia/Seoul` |  | no |  |
| `SolomonIslandNewCaledonia` | UTC+11 | `Pacific/Guadalcanal` | `Pacific/Noumea`, `Asia/Magadan` | no |  |
| `SriJayawardenepura` | UTC+5.5 | `Asia/Colombo` |  | no |  |
| `Taipei` | UTC+8 | `Asia/Taipei` |  | no |  |
| `Tehran` | UTC+3.5 | `Asia/Tehran` |  | no |  |
| `Vladivostok` | UTC+10 | `Asia/Vladivostok` |  | no |  |
| `WestCentralAfrica` | UTC+1 | `Africa/Lagos` |  | no |  |
| `Yakutsk` | UTC+9 | `Asia/Yakutsk` |  | no |  |
| `Yangon` | UTC+6.5 | `Asia/Yangon` |  | no | The account's name for it is `Rangoon` |

- **US zones:** all of `America/*` in the 50 states and Puerto Rico are in the table, except `America/Adak` (Aleutian Islands: ten hours behind UTC with summer time, which no
  Microsoft name offers). `Pacific/Guam`, `Pacific/Saipan` and `Pacific/Pago_Pago` are there too.
- **Canada:** `America/Winnipeg`, `America/Edmonton` and `America/Vancouver` have other rules than their US neighbours from 2027 on in this time zone data. They are left out: a request with them is a `TypeError`.
- Old aliases of IANA names (`US/Eastern`, `America/Indianapolis`, `Asia/Rangoon`, `Asia/Calcutta`, `Europe/Kiev`) are not listed. TADBS04 resolves the ones its brief names and refuses all others.
- `AlmatyNovosibirsk` and `Greenland` have no name that fits today: an account with them is read with Microsoft's name and `usable: false`.
- **Our risk:** if Microsoft keeps an old rule for a zone, days differ by an hour at midnight. The page cannot settle it. For the US zones it does not matter unless Microsoft ignores summer time.
- **A report takes a third list** (`ReportTimeZone`, page `reporting-service/reporttimezone`, 75 names, read 2026-12-22). Five names differ from the campaign's; all others are the same:

| Campaign | Account | Report |
| --- | --- | --- |
| `AthensBuckarestIstanbul` | the same as the campaign | `AthensIslandanbulMinsk` |
| `MidwayIslandAndSamoa` | the same as the campaign | `MidwayIslandandSamoa` |
| `SolomonIslandNewCaledonia` | the same as the campaign | `MagadanSolomonIslandNewCaledonia` |
| `Newfoundland and Labrador` | `Newfoundland` | `Newfoundland` |
| `Yangon` | `Rangoon` | `Rangoon` |

  `IslandamabadKarachiTashkent` is spelled there as for the campaign. The odd spellings are the page's: send them as they stand. The list `src/vendor/time-zones.json` needs a name for each of the three uses.

## Languages

Page: https://learn.microsoft.com/en-us/advertising/guides/ad-languages?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/campaign?view=bingads-13
Page: https://learn.microsoft.com/en-us/advertising/customer-management-service/languagetype?view=bingads-13
Read: 2026-12-22

`Campaign.Languages` is a list of the names below, or the one entry `All`. **Search campaigns take 27 of them** ("Search" yes). "Limited": the page says
the language is not yet open to every account. The guide lists 35 languages with a code; the BCP 47 tags are our mapping from it.

| Microsoft's name | Code on the page | BCP 47 | Search | Limited |
| --- | --- | --- | --- | --- |
| `Albanian` | SQ | `sq` | yes |  |
| `Arabic` | AR | `ar` | no |  |
| `Bosnian` | BS | `bs` | no |  |
| `Bulgarian` | BG | `bg` | yes | yes |
| `Croatian` | HR | `hr` | yes | yes |
| `Czech` | CS | `cs` | yes | yes |
| `Danish` | DA | `da` | yes |  |
| `Dutch` | NL | `nl` | yes |  |
| `English` | EN | `en` | yes |  |
| `Estonian` | ET | `et` | yes | yes |
| `Finnish` | FI | `fi` | yes |  |
| `French` | FR | `fr` | yes |  |
| `German` | DE | `de` | yes |  |
| `Greek` | EL | `el` | yes | yes |
| `Hebrew` | HE | `he` | no |  |
| `Hungarian` | HU | `hu` | yes | yes |
| `Icelandic` | IS | `is` | no |  |
| `Italian` | IT | `it` | yes |  |
| `Japanese` | JA | `ja` | yes | yes |
| `Latvian` | LV | `lv` | yes | yes |
| `Lithuanian` | LT | `lt` | yes | yes |
| `Macedonian` | MK | `mk` | no |  |
| `Maltese` | MT | `mt` | yes | yes |
| `Norwegian` | NB | `nb` | yes |  |
| `Polish` | PL | `pl` | yes | yes |
| `Portuguese` | PT | `pt` | yes |  |
| `Romanian` | RO | `ro` | yes | yes |
| `Russian` | RU | `ru` | no |  |
| `Serbian` | SR | `sr` | no |  |
| `Slovak` | SK | `sk` | yes | yes |
| `Slovenian` | SL | `sl` | yes | yes |
| `Spanish` | ES | `es` | yes |  |
| `Swedish` | SV | `sv` | yes |  |
| `TraditionalChinese` | ZH | `zh-Hant` | yes |  |
| `Turkish` | TR | `tr` | no |  |

- A tag with a region goes to its language: `es-US`, `es-MX` and `es` are `Spanish`; `en-US` is `English`; `pt-BR` is `Portuguese`.
  `no` and `nn` go to `Norwegian`. `zh-TW`, `zh-HK` and `zh-Hant` go to `TraditionalChinese`; `zh-CN`, `zh-Hans` and a bare `zh` are an
  unknown tag, because simplified Chinese is not offered.
- A known language that search campaigns do not take (Arabic, Bosnian, Hebrew, Icelandic, Macedonian, Russian, Serbian, Turkish) is a `TypeError` in `createCampaign`: we make search campaigns only.
- An empty list is sent as `["All"]`.
- `AdGroup.Language` is one name and wins over the campaign's list. Its page has 25 names: `Albanian` and `Japanese` are missing. We do not send it; the
  campaign's list then holds.
- The language of a **customer** (`Customer.MarketLanguage`, `LanguageType`) is another list of 36 names, with `Arabic`, `Hebrew`, `Russian` and `Turkish`, and with nine that no ad can have:
  `Filipino`, `Hindi`, `Indonesian`, `Korean`, `Malay`, `SimplifiedChinese`, `Thai`, `Ukrainian`, `Vietnamese`. The guide's table misspells two (`Romnian`, `Ukranian`); send the spelling of `LanguageType`.

### Market language of a country

`Customer.MarketLanguage` for `Customer.MarketCountry`, from the table "Product Language" of `guides/ad-languages`, read 2026-12-22, in the spelling of `LanguageType`. 207 countries; `CA`, `ID`, `IN` and `PH` stand at a second language too on the page, English is ours.

| Language | Countries |
| --- | --- |
| `Czech` | CZ |
| `Dutch` | NL |
| `English` | AD AG AI AL AM AQ AS AU AW AZ BA BB BD BE BG BI BM BN BS BT BW BY BZ CA CC CK CV CX CY DJ DM EE ER ET FJ FM FO GA GB GD GE GF GH GI GL GM GN GP GQ GU GW GY HR ID IE IL IN IS JM KE KG KH KI KM KN KY KZ LA LC LI LK LR LS LT LV MC MD ME MG MH MK MM MN MO MP MQ MR MS MT MU MV MW NA NC NF NG NP NR NU NZ PF PG PH PK PM PN PR PS PW RE RS RW SB SC SG SH SI SK SL SM SO SR ST SZ TC TJ TK TM TO TT TV TZ UG US UZ VA VG VI VU WF WS YT ZA ZM ZW |
| `Finnish` | FI |
| `French` | BF BJ CD CF CG CI CM FR HT LU ML NE SN TD TG |
| `German` | AT CH DE |
| `Greek` | GR |
| `Hungarian` | HU |
| `Italian` | IT |
| `Japanese` | JP |
| `Korean` | KR |
| `Malay` | MY |
| `Norwegian` | NO |
| `Polish` | PL |
| `Portuguese` | AO BR MZ PT TL |
| `Romanian` | RO |
| `Russian` | RU |
| `SimplifiedChinese` | CN |
| `Spanish` | AR BO CL CO CR DO EC ES GT HN MX NI PA PE PY SV UY VE |
| `Swedish` | SE |
| `Thai` | TH |
| `TraditionalChinese` | HK TW |
| `Turkish` | TR |
| `Ukrainian` | UA |
| `Vietnamese` | VN |

## Insertion orders

Pages only; TADB2 writes the code, and only with monthly invoicing. An insertion order is a contract for one account with a highest amount
and an end. The page calls the amount a hard limit. **It does not include tax.** Read 2026-12-22.

| Operation | Address | Page |
| --- | --- | --- |
| Add | `POST https://clientcenter.api.bingads.microsoft.com/CustomerBilling/v13/InsertionOrder` | `customer-billing-service/addinsertionorder` |
| Read | `POST https://clientcenter.api.bingads.microsoft.com/CustomerBilling/v13/InsertionOrders/Search` | `customer-billing-service/searchinsertionorders` |
| Change, end | `PUT https://clientcenter.api.bingads.microsoft.com/CustomerBilling/v13/InsertionOrder` | `customer-billing-service/updateinsertionorder` |

Also read: `/insertionorder`, `/insertionorderpendingchanges`, `/insertionorderstatus`, `/insertionorderadditionalfield`, `/predicate`.

- Headers: `Authorization` and `DeveloperToken` only. The account stands in the body, in `InsertionOrder.AccountId` or in the predicate; `accountOf` must learn both.
- **Add** sends `InsertionOrder` with `AccountId`, `SpendCapAmount` (number, main unit), `StartDate` and `EndDate` (dateTime in UTC, only the day counts), all required;
  `Name` (100), `Comment` (100) and `PurchaseOrder` (50, printed on the invoice) optional. `Status` must be missing (477). `StartDate` must be **later than today**, so an order cannot start on the day it is made.
  Unlimited or endless orders cannot be made. `BookingCountryCode` is "required for some accounts" and otherwise unexplained. Answer: `InsertionOrderId`, `CreateTime`.
- A new order is `Active`, `NotStarted` or `Declined` at once: the status must be read back.
- **Read** takes up to six `Predicates`; `AccountId` `Equals` is required; also `InsertionOrderId`, `StartDate`, `EndDate`. With `PageInfo`, `Ordering` by `Id` or `Name`, and
  `ReturnAdditionalFields: "UnlimitedAndEndlessFlags"`. Answer: `InsertionOrders[]` with `BudgetSpent`, `BudgetRemaining` and `Status`.
- **Status**: `Active`, `Canceled`, `Declined`, `Exhausted`, `Expired`, `NotStarted`, `PendingUserReview`, `Queued`.
- **Change** of an approved order goes through `InsertionOrder.PendingChanges` (`SpendCapAmount`, `EndDate`, `Name` and more), not through the order's own fields. **End** it with `Status: "Canceled"`, which is final and
  works from `Active`, `Exhausted` and `NotStarted`. A status and other fields cannot go in one request.
- When the amount is used up and no other order follows, the **account** goes to `Pause`. `getAccount` shows that; `WireAccount.usable` is then false.
- Without an active order an account on monthly invoice shows no ads.
- Series that repeat exist only in Microsoft's screens.
- Codes: 475 to 480, 1001.

### Tax on what the ads cost

Read 2026-12-24. It concerns `createCampaign`, `setBudget`, `createAccount` and insertion orders; their notes say the same.

- **Tax comes on top.** "The insertion order budget only applies to ad spend" (https://learn.microsoft.com/en-us/advertising/customer-billing-service/insertionorder, and help
  article 52094). The page goes on that whoever has a strict limit may need to account for taxes in the amount of the order.
- **Whose place counts.** The tax follows the business location of the advertiser, not where the ad is shown (https://help.ads.microsoft.com/apex/index/3/en/52032). It is the address in
  `Account.BusinessAddress`, see `createAccount`.
- **United States.** Microsoft is not required to charge tax, but "Alaska, Hawaii, and Washington State may be charged in certain areas" (the same article).
- **No surcharge by country found.** No page read here names a surcharge by the country where an ad is shown. That is not a promise that there is none.
- For whoever checks this again: both help articles load by script, so a plain fetch gets an error page. They were read in a browser on 24 December 2026 and the quotes compared word for word; article 52032 shows another text for each business location, and none of them names a surcharge.
- Open: how tax is charged on a prepaid managed account for our own business address (`docs/HUMAN_TODO.md`, TADB-2).

## What this track uses

Rule 14 and `autobuild/CHAIN_E.md` difference 5. Searched on 2026-12-22: the catalog of `pnpm-workspace.yaml`, then the npm registry.

| Need | Code or package | Licence | Where |
| --- | --- | --- | --- |
| Opening connections | none in this package: it builds requests and reads answers; `@erp/egress` sends them | own | TADH, `packages/server` |
| A pure package | the pattern of `packages/stock`: `package.json`, `tsconfig.json`, one entry, `test/imports.test.ts` | own | TADBS02 |
| Hashing | `@noble/hashes` 2.4.0, `sha2.js` and `utils.js` (`bytesToHex`, `utf8ToBytes`), as `packages/settings-registry/src/hash.ts` does | MIT | in the catalog; `src/hash.ts` |
| Telephone numbers | `libphonenumber-js` 1.13.17, `parsePhoneNumberFromString`, as `packages/server/src/inbox/leads-resolve.ts` does; the number of a campaign by the full data (`libphonenumber-js/max`) | MIT | in the catalog; `src/hash.ts`, `src/call.ts` |
| Unpacking (zip, GZip) | `fflate` 0.8.4, in steps, so that the limit of 64 MiB can stop it | MIT | in the catalog; `src/unpack.ts` |
| CSV | `csv-parse` 7 (7.0.3 on npm, no dependencies), entry `csv-parse/browser/esm/sync`, which needs no `Buffer` | MIT | new in the catalog with TADBS02; `src/report-file.ts`, `src/places-file.ts` |
| Dates | the language itself: a day is text `YYYY-MM-DD` taken apart; `Date.UTC` with values for sums of days; `Intl.DateTimeFormat` where an instant must become a day. No clock | – | built in |
| Money | own `src/money.ts`: text in, text out, whole numbers; `ctx.currencyDigits` gives the digits | own | TADBS04 |
| Time zone and language names | own data files made from the tables of this document. `windows-iana` (MIT) was looked at: it maps the names of Windows, not those of Microsoft Advertising | own | `src/vendor/*.json`, TADBS04 |
| Text and bytes, base64 | `TextEncoder`, `TextDecoder`, `btoa`: globals of browser and Node, no Node module | – | built in |
| Checking an answer's shape | small readers of our own that never throw. `zod` is in the catalog, but Q41.802 names the four packages allowed | own | `src/request.ts` and others |
| Names of fields | Microsoft's documentation, compared with the MIT package `msads` 13.0.31, read as text from PyPI and never installed. No code of it was copied | – | this file |

**No other `@erp` package.** The package imports none, so that every wire package can be built, tested and merged alone and
`.dependency-cruiser.cjs` gives it an empty list of allowed imports. That excludes `@erp/money` as well. It would not help either: it converts between
currencies and knows the digits of each currency, but the contract hands the digits over in `ctx.currencyDigits`, and it has no function that turns
Microsoft's decimal number into minor units.

## Corrections to the spec

Facts of `autobuild/SPEC.md` as it stood on 21 December 2026 that a page contradicts or narrows. The spec was brought in line on 2026-12-22; the table stays as the reason. Where the two still differ, this section counts, and the contract over both.

| Spec | What the page says | Page |
| --- | --- | --- |
| Q41.805: 207 is `rate` | Only with the name `ConcurrentRequestOverLimit`. In Customer Management 207 is a wrong address line: `invalid` | `guides/operation-error-codes` |
| Q41.805: 5600 to 5627 are `invalid` | 5613 is `OfflineConversionPilotNotEnabledForCustomer`: by the spec's own rule for names it is `permission`. 5612 is `transient`, as the spec says elsewhere | the same |
| Q41.805: `PoliticalCampaignsAreNotSupported` among the codes | It has no number on the error page; match the name | `campaign-management-service/campaign` |
| Q41.805: "the symbolic one where no number is given", names ending in `NotEnabledForCustomer` | The operation and batch errors of Customer Management and Customer Billing have no name; only their `AdApiFaultDetail` has one | `guides/operation-error-codes`, `customer-management-service/adapierror` |
| Q41.805: HTTP status first, then the code | No page ties codes to statuses in REST. 401, 403 and 429 decide by themselves; for every other status of 400 and above, 400 as well as 500, a known code in the body decides, and only without one the status | `guides/handle-service-errors-exceptions` |
| Q41.805: `billing` codes to be found | 1143 and 2204, nothing for a declined card; see "Open: payment codes" | `guides/operation-error-codes` |
| Q41.807: the page has about 85 zones | 75, in two lists that spell three names differently; two of them have no IANA name that fits today | `guides/time-zones`, `customer-management-service/timezonetype` |
| Q41.809: additional fields "show" lifetime budgets and bid strategies | Without `LifetimeBudgetFields` and `CpvCpmBiddingScheme` such **campaigns are missing from the answer**. Leaving one out hides spending from the guard | `campaign-management-service/campaignadditionalfield` |
| Q41.809: "all ad types" | All but `Image`, which is reserved for the future | `campaign-management-service/adtype` |
| Q41.812 and "No cap per click": 611274 | True today by the release notes and the error page. The page of the bidding schemes names 12 January 2027 as the start. The wire sends no cap in either case | `guides/release-notes`, `campaign-management-service/biddingscheme` |
| Q41.822: fields of `createAccount` | `Customer.MarketLanguage` is required and has no input: it follows from the country. `Customer.Name` has 90 characters at most, a line of the address 35. The address and the legal name go into `Account.BusinessAddress`, not into `Customer.CustomerAddress` | `customer-management-service/customer`, `/address`, `/advertiseraccount` |
| Q41.822: `findAccounts` by our customer id | It may leave out what we made, because each new account has a customer of its own. Unconfirmed; see `findAccounts` | `customer-management-service/predicate` |
| Q41.812: the bid strategies are `MaxClicksBiddingScheme` and `MaxConversionsBiddingScheme` | Those are the names of the objects. The JSON tabs of their pages give `MaxClicks` and `MaxConversions` as `Type`, the text of the same pages the long names. Send the short ones, accept both; `msads 13.0.31` does the same, see `createCampaign` | `campaign-management-service/maxclicksbiddingscheme`, `/maxconversionsbiddingscheme` |
| Q41.814: `placesFile` gives `country` | The file has no such column. It is taken from the last part of the English display name, which the page advises against; see `placesFile` | `guides/geographical-location-codes` |
| Q41.816: `ReportTimeZone` is the account's | Five names are spelled differently there, and it does **not** move the days of the rows: it only settles what today is. Whose days the rows have is open | `reporting-service/reporttimezone`, `guides/reports` |
| Q41.818: `leads` is `Conversions` at a level that lacks `ConversionsQualified` | No level lacks it, and `Conversions` has been returning 0 since 2022 (at the campaign level an inaccurate number). No fallback: a missing column makes the report unreadable | `reporting-service/<level>performancereportcolumn` |
| Q41.818: clicks and impressions with thousands separators are read | `Spend` and `ConversionsQualified` can have them too: format 2.0 removes them only from `Revenue`, `AllRevenue`, `Assists` and `ExtendedCost` | `guides/reports` |
| Q41.819: a goal in the account | Its name must be unique in the whole **customer**. With several accounts under one customer the same name is refused (5317) | `campaign-management-service/conversiongoal` |
| Q41.821: e-mail "as Microsoft's page says" | The page of the operation says nothing. A guide on another interface removes dots and the `+` part before the `@`, for every domain | `guides/uet-conversion-api-integration` |
| Decision: click ids need auto-tagging, TADB2 sets it | It is on for a new account and goes on again by itself when a goal is made or changed. Only an older account without an offline goal can have it off | `campaign-management-service/accountproperty` |
| Decision: housing, employment and credit | The rule also names insurance and education; credit stands there as "financial" | `guides/show-ads-target-audience` |
| Vendor facts: the role is needed "typically" | A guide says plainly that it is required | `guides/account-hierarchy-permissions` |

Notes for the steps after this one, no contradiction:

- Q41.814: a list with only `excludedPlaces` leaves the campaign open to the rest of the world; see `setTargets`. The wire therefore refuses it, unless the caller says that `readTargets` has just shown a wanted place (`hasPlace`, brief of TADBS08).
- Q41.820 sends an empty list when nothing is left to send. Microsoft refuses that (5600). It does no harm, because `parse` then gives only our own refusals; it must not turn the 5600 into an error of the whole call.
- Q41.808: ask for `AccountMode`. An account that is not `Expert` answers reads but refuses most campaign operations; so `usable` is false there, which the contract
  allows ("no right to change"). An answer without the field leaves `usable` as it is.
- Q41.813 and Q41.814: an answer `{}` without the list of errors is not "done"; see "Open: answer of a change" for the exact rule.
- Q41.815: two of our calls make two extensions, because nothing marks an extension as ours. Whoever repeats `createPhone` after an outcome `unknown` leaves one behind; without an association it is never shown.
- For TADB2: the account property `AutoApplyRecommendations` (`campaign-management-service/accountproperty`) can let Microsoft change the ads of an account by itself after 7 or 14 days. It is managed in another service (Ad Insight), which this track does not use. The guard should know that a change it did not make can come from there.

## Found while building

Added by TADBS15b. Nothing here was tried against Microsoft.

- `sendResults`: "at most 1,000" is Microsoft's limit; the body limit of the gate allows less. The wire takes 350 (measured, TADBS11).
- `getAccount`, `listAccounts`: the pages above say nothing of a `PauseReason` other than 1, 2 and 4 beside `ClearFinancialStatus`. The wire gives `payable` true only for no reason, 0 and 1, and null for one it does not know (TADBS05).
- `createKeywords`, `addNegativeKeywords`: an answer without the list of errors is decided by the ids, as "Values in JSON" and "Open: answer of a change" say; the strict rule is for changes only (TADBS07b).
- `Confirmed:` above and `confirmed` in `WIRE_NOTES` differ for seven operations: `addNegativeKeywords`, `listAccounts`, `listObjects`, `findByMarker`, `submitReport`, `createCampaign` and `createAdGroup` are "yes" here and `false` there, because each note names an open part of its own. `WIRE_NOTES` is the more careful one and counts (TADBS12b).
- **Digits of a currency.** The wire no longer takes `ctx.currencyDigits` on trust: `src/vendor/currencies.json` holds the 176 codes of `@erp/money` with their digits (CLDR, not ISO 4217: for example HUF, IDR, COP,
  PKR and IQD have none), and an operation with an amount refuses a pair that does not fit (`bad_currency`). `packages/server/test/advertising/wire-microsoft-currencies.test.ts` compares the two tables (2026-12-24).
- `addNegativeKeywords`: what the list of ids holds when the campaign itself is refused is on no page. Only one place for each word is read; an empty list is unreadable, so `confirmed` is `false` in
  `WIRE_NOTES` (TADB follow-up, 2026-12-25).
