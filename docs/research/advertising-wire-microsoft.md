# Microsoft Advertising: the wire, page by page

What a request to Microsoft Advertising's REST interface, version 13, must look like and what the
answer holds. Track TADB (part 41) builds `packages/ads-wire-microsoft` from this file. Written in
step TADBS01a; step TADBS01b adds the operations that create, change, report and send results.

How to read it:

- Everything comes from Microsoft's documentation, view `bingads-13`. Nothing was tried against
  Microsoft: no account, no token, no call.
- `Confirmed: yes`: the page says it. `Confirmed: no, …`: the named part is missing on the page, two
  pages disagree, or it is our reading. Those shapes need the live check.
- "Our reading" marks a conclusion of ours. The rest is what the page says, in our words.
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
| Reporting | `https://reporting.api.bingads.microsoft.com/Reporting/v13/` (its pages are read in TADBS01b) |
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

### Values in JSON

Pages: the JSON templates of all operations read here. Read 2026-12-22.

| Kind | In the templates | So the wire |
| --- | --- | --- |
| Ids (`long`) | a quoted string, `"LongValueHere"` | sends text; accepts text, and a whole number only up to `Number.MAX_SAFE_INTEGER`: a larger one has already lost digits in `JSON.parse` and would name another object |
| `int`, `double`, `decimal` | a bare number | sends a number; accepts a number |
| `boolean` | quoted, like every other value (`"ValueHere"`) | sends `true` or `false`; accepts these and the texts, any case. **The page does not say** which form comes back |
| Enumeration with one value | a string with the exact name | the same |
| Enumeration with several values ("flags") | one string | joins with a comma and no space, see below |
| Lists | a plain JSON list | the same; no wrapper object as in SOAP |
| Kinds of an object (`Ad`, `BiddingScheme`, `Setting`, `Criterion`, faults) | a member `Type` with the kind's name | sends `Type`; tells kinds apart by it |
| No value | an absent member or `null` | treats both the same |

- **Several values in one enumeration field.** The operation pages show one string and give only the
  SOAP rule (values separated by a space). `guides/php-sdk-migration-soap-to-rest`, "Flag Enums",
  says that REST separates them with a comma, and names campaign types and criterion types among
  the fields it holds for. It does not name `ReturnAdditionalFields`. That the same comma holds there
  is our reading: its type is an enumeration too and its template is one string.
- `AdTypes` is no such field: it is a real JSON list.
- **Dates.** A day of an ad group is the object `{"Day": 31, "Month": 1, "Year": 2027}`, three whole
  numbers, no zone. A `dateTime` is ISO text (XML Schema `dateTime`); the pages say UTC for the time
  stamps of accounts, users and insertion orders. Read no `dateTime` as a day of the account.
- **Money** is a decimal number in the currency's main unit: `12.5` is 12 dollars and 50 cents.
- **Partial updates.** Campaign Management leaves alone what an update does not send (extensions of
  ads are the exception: what is missing there is deleted). Customer Management writes the whole
  object: what is missing is emptied. (`guides/services-protocol`)

### Limits on calls

Page: `guides/services-protocol`. Read 2026-12-22.

- Campaign Management counts calls per user and per customer in a sliding window of 60 seconds. The
  number is not published. Too many: code 117, wait 60 seconds.
- Reporting limits the reports that run at the same time. Too many: code 207, wait until earlier ones
  are done. The page gives no time; 60 seconds is our choice.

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

Every fault also has `TrackingId`. The entries:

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
Confirmed: no, that a comma separates several values of ReturnAdditionalFields; for CampaignType a guide says so. All else is on the pages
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
`PmaxAppCampaign`, `PmaxXboxCampaign`, `UnifiedCampaignFields`. All fourteen are sent as one string.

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
 "CampaignType": "App,Audience,DynamicSearchAds,Hotel,ObjectiveBased,PerformanceMax,Search,Shopping",
 "ReturnAdditionalFields": "LifetimeBudgetFields,CpvCpmBiddingScheme,BidStrategyId,CostPerSaleBiddingScheme,CrossAccountBidStrategyFields,ManualCpc,ManualCpi,MaxConversionValueBiddingScheme,MaxConversionValueWithMaxCpc,TargetCpaInMaxConversion,TargetImpressionShareBiddingScheme,PmaxAppCampaign,PmaxXboxCampaign,UnifiedCampaignFields"}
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
Confirmed: no, the separator of ReturnAdditionalFields as in listObjects, and the code that comes with an unknown id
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
{"AccountId": "9000000101", "CampaignIds": ["9000000399"], "CampaignType": "Search", "ReturnAdditionalFields": "LifetimeBudgetFields"}
{"Campaigns": [null], "PartialErrors": [{"Index": 0, "Code": 1100, "ErrorCode": "CampaignServiceInvalidCampaignId",
  "Message": "The campaign identifier is not valid.", "Details": null, "FieldPath": null, "Type": "BatchError"}]}
```

### findByMarker

Page: https://learn.microsoft.com/en-us/advertising/campaign-management-service/getcampaignsbyaccountid?view=bingads-13
Read: 2026-12-22
Confirmed: no, the separator of ReturnAdditionalFields as in listObjects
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
(`guides/geographical-location-codes`; the side operations `placesFileUrl` and `placesFile` of TADBS01b). So the
request is the smallest harmless read, `{"UserId": null}`, and `parse` answers class `invalid`, code
`not_supported`, outcome `not_applied`, whatever came back. The answer of `User/Query` holds personal data of our own
user: it is not read and not put into the error.

```json
{"UserId": null}
{"User": {"Id": "9000000901"}, "CustomerRoles": []}
```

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

## Open points

### Open: fault body

Answer: JSON with the members of "Fault and partial error". Two pages differ about the outside: the page of each fault object shows the bare object with `Type`, `TrackingId` and its lists; the guide `guides/php-sdk-migration-soap-to-rest`, "Error Response Structure", shows the same object inside a member `ApplicationFault`. The reader accepts both: it takes `ApplicationFault` when that is an object, else the body itself, and then collects `Errors`, `OperationErrors`, `BatchErrors` and `EditorialErrors`, whatever `Type` says.
Confirmed: no, the pages disagree on the wrapper `ApplicationFault`

- Several errors: the first with a known code decides, in the order `Errors`, `OperationErrors`, `BatchErrors`.
- `EditorialErrors` entries have a `ReasonCode` but no `Code` in the template of the fault: class `policy`, code 1042. The page of the entry itself
  (`campaign-management-service/editorialerror`) lists an inherited `Code`: when one is there, it is the `code`; the class stays `policy`.
- No page shows the body of an answer that never reached the service (a 401 or 503 of a front server). It may be empty
  or HTML: then the HTTP status alone decides.

### Open: partial errors

Answer: a partial error comes inside a successful answer, not as a fault. The guides say the operation succeeds for the other items; the sample in `guides/php-sdk-migration-soap-to-rest` reads the partial errors from the answer of a call that did not fail. That the status is exactly `200` is printed nowhere. The reader takes every 2xx as success and always looks into `PartialErrors` and `NestedPartialErrors`.
Confirmed: no, the number 200 stands on no page

- When all items are refused, the pages still describe `null` entries with partial errors, not a fault. Our operations send
  one item, so this is the usual form of a refusal: a 2xx never proves that a change was made. Only an id in the answer does.

### Open: status of refusals

Answer: the page does not say. `guides/handle-service-errors-exceptions` says that errors come with HTTP 500, and gives the SOAP standard as the reason. The guides for the REST packages show handling of 400, 401, 403, 429 and 5xx (one also 404, 409 and 422), but as general handling, without saying which code comes with which status. The reader therefore lets 401, 403 and 429 decide by themselves (the contract's order: status first) and reads the body for every other status of 400 and above: there a known code decides, with 400 and with 500 alike.
Confirmed: no, no page ties a code to a status in REST

- 401 is `auth`, 403 `permission`, 429 `rate`; `code` and `message` still come from the body when it can be read. 408 and 5xx without a known code: `transient`.

### Open: payment codes

Answer: 1143 (the payment option should be set for this account) and 2204 (billing the open balance failed; only when an account is closed) are the only codes about money that is missing. Both come from Customer Management, without a symbolic name. No code says that an advertiser's card was declined or that an account is held for payment. That is seen in `getAccount`: `AccountFinancialStatus` `Hold` or `WriteOff`, or `PauseReason` 2 or 4.
Confirmed: yes

- Searched on 2026-12-22 in all 1,621 entries of `guides/operation-error-codes` for payment, billing, credit, invoice, finance,
  insertion, prepaid, balance, past due, settle and fund. Near misses, and not `billing`: 1137 and 1138 (invoice accounts may not
  change tax id or address: `invalid`), 1471 (a prepaid account cannot be linked by an agency: `invalid`), 2203 (no right to change
  the payment: `permission`), 475 to 480 (insertion orders, below).
- What Campaign Management answers for a held account is not said. 1008 (account status not valid for the operation) fits best.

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

Codes beyond the spec's table that our operations can meet. The classes are our proposal for TADBS04; the numbers and names are the page's:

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
  for `quota` ("the account's quota is used up") would fit them too; TADBS04 decides.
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

The first looks like a slip on the page. Accept both spellings when reading; send the spelling of the object. No US zone is concerned.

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
- Old aliases of IANA names (`US/Eastern`, `America/Indianapolis`, `Asia/Rangoon`, `Asia/Calcutta`, `Europe/Kiev`) are not listed. TADBS04 resolves them or refuses them.
- `AlmatyNovosibirsk` and `Greenland` have no name that fits today: an account with them is read with Microsoft's name and `usable: false`.
- **Our risk:** if Microsoft keeps an old rule for a zone, days differ by an hour at midnight. The page cannot settle it. For the US zones it does not matter unless Microsoft ignores summer time.
- The names a report takes (`ReportTimeZone`) are another list; TADBS01b reads it.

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

## What this track uses

Rule 14 and `autobuild/CHAIN_E.md` difference 5. Searched on 2026-12-22: the catalog of `pnpm-workspace.yaml`, then the npm registry.

| Need | Code or package | Licence | Where |
| --- | --- | --- | --- |
| Opening connections | none in this package: it builds requests and reads answers; `@erp/egress` sends them | own | TADH, `packages/server` |
| A pure package | the pattern of `packages/stock`: `package.json`, `tsconfig.json`, one entry, `test/imports.test.ts` | own | TADBS02 |
| Hashing | `@noble/hashes` 2.4.0, `sha2.js` and `utils.js` (`bytesToHex`, `utf8ToBytes`), as `packages/settings-registry/src/hash.ts` does | MIT | in the catalog; `src/hash.ts` |
| Telephone numbers | `libphonenumber-js` 1.13.17, `parsePhoneNumberFromString`, as `packages/server/src/inbox/leads-resolve.ts` does | MIT | in the catalog; `src/hash.ts` |
| Unpacking (zip, GZip) | `fflate` 0.8.4, in steps, so that the limit of 64 MiB can stop it | MIT | in the catalog; `src/unpack.ts` |
| CSV | `csv-parse` 7 (7.0.3 on npm, no dependencies), entry `csv-parse/browser/esm/sync`, which needs no `Buffer` | MIT | new in the catalog with TADBS02; `src/report-file.ts`, `src/places-file.ts` |
| Dates | the language itself: a day is text `YYYY-MM-DD` taken apart; `Date.UTC` with values for sums of days; `Intl.DateTimeFormat` where an instant must become a day. No clock | – | built in |
| Money | own `src/money.ts`: text in, text out, whole numbers; `ctx.currencyDigits` gives the digits | own | TADBS04 |
| Time zone and language names | own data files made from the tables of this document. `windows-iana` (MIT) was looked at: it maps the names of Windows, not those of Microsoft Advertising | own | `src/vendor/*.json`, TADBS04 |
| Text and bytes, base64 | `TextEncoder`, `TextDecoder`, `btoa`: globals of browser and Node, no Node module | – | built in |
| Checking an answer's shape | small readers of our own that never throw. `zod` is in the catalog, but Q41.802 names the four packages allowed | own | `src/request.ts` and others |
| Names of fields | Microsoft's documentation. The MIT package `msads` could not be opened from here (see the report of TADBS01a) | – | this file |

**No other `@erp` package.** The package imports none, so that every wire package can be built, tested and merged alone and
`.dependency-cruiser.cjs` gives it an empty list of allowed imports. That excludes `@erp/money` as well. It would not help either: it converts between
currencies and knows the digits of each currency, but the contract hands the digits over in `ctx.currencyDigits`, and it has no function that turns
Microsoft's decimal number into minor units.

## Corrections to the spec

Facts of `autobuild/SPEC.md` that a page contradicts or narrows. Builders follow this section over the spec, and the contract over both.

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
| Vendor facts: the role is needed "typically" | A guide says plainly that it is required | `guides/account-hierarchy-permissions` |

Notes for the steps after this one, no contradiction:

- Q41.820 sends an empty list when nothing is left to send. Microsoft refuses that (5600). It does no harm, because `parse` then gives only our own refusals; it must not turn the 5600 into an error of the whole call.
- Q41.808: ask for `AccountMode`. An account that is not `Expert` answers reads but refuses most campaign operations; `usable: false` would be the careful reading. The contract
  allows it ("no right to change"). TADBS05 decides.
