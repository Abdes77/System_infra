# GoHighLevel (HighLevel): vendor notes for part 40

State: 21 December 2026. For the builders of the reader (API connection) and of the profile for its export files.

Marks. A mark at the end of a bullet, paragraph or table row covers all of it.

- **[S]** read at source: the vendor's own file was opened (its OpenAPI files, its docs repository, its SDK package).
- **[X]** read through a search extract: the search tool returned text of the vendor's own page; the page was not opened. Wording and exact strings need a check.
- **[M]** from memory or from a third-party page; not checked.
- *Advice* and *Conclusion* are our own reasoning, not vendor facts.

The vendor's sites could not be opened: this machine's network policy blocks them. Hosts to allow for a second reading: `marketplace.gohighlevel.com`, `help.gohighlevel.com`, `ideas.gohighlevel.com`, `www.gohighlevel.com`, `doc.clickup.com` (the vendor's filter reference). For live tests: `services.leadconnectorhq.com`, `marketplace.leadconnectorhq.com`.

**The local OpenAPI files are of 19 June 2026. The live docs have moved on since** (changelog entries of November and December 2026 [X]). Where they differ, trust the live docs and check once more at build time.

## The points that decide the design

1. Use API v2 with a token of one **sub-account** ("location"). API v1 ended support on 31 December 2025. (3.1, 3.2)
2. Send `Version: v3`. Same host and same paths, but the OAuth field names and some parameters differ. (3.3)
3. Contacts and opportunities have a real "changed since" filter. Companies, notes, tasks, appointments, products and estimates have none documented. (3.5)
4. **Notes cost one call per contact.** Tasks do not: there is a location-wide task search. (3.6)
5. A private app stops at **5 agencies**. After that: public listing or security review. (6)
6. The vendor's terms bar competitors from using the platform. The owner must look at this before registering an app. (6)
7. The exact headers of the export files are published nowhere we could find. (2.3)

## 1. Who uses it and what a small company keeps in it

HighLevel is sold to marketing agencies. The agency (API word: **company**) opens one **sub-account** (API word: **location**) for each client. The small company is usually the client and may know the product only under the agency's own brand (white label). [S] for the words, [M] for the market.

Consequence: "company" means the agency in `companyId`, and a client firm in the object "Company". The API calls that second one **business**. Do not mix them. [S]

What a small company keeps:

| Vendor's word | API word | What it is | Mark |
| --- | --- | --- | --- |
| Contact | `contact` | A person, with tags, address, source, do-not-disturb settings, custom fields | [S] |
| Company | `business` | A firm. A contact points to one with `businessId` | [S] |
| Opportunity | `opportunity` | A deal, in one pipeline and one stage, with a separate status | [S] |
| Note, Task | `note`, `task` | Hang on a contact | [S] |
| Appointment, Calendar | `event`, `calendar` | Bookings | [S] |
| Conversation, Message | `conversation`, `message` | SMS, e-mail, calls, WhatsApp, Messenger, Instagram, web chat; also system entries | [S] |
| Product, Price | `product`, `price` | Price list | [S] |
| Estimate, Invoice | `estimate`, `invoice` | Quotes and invoices | [S] |
| Custom Object | `custom_objects.<name>` | Own object types, linked by associations | [S] |
| Custom Value | `customValue` | Account-wide merge texts (not a field of a record) | [S] |

## 2. Export by hand

### 2.1 Where to click

| Object | Path | Notes | Mark |
| --- | --- | --- | --- |
| Contacts | Contacts > set the columns with **Manage Fields** > select contacts > **More** or the three dots beside "+ Add Contact" > **Export**. Download from **Bulk Actions** | Admins only. File stays 30 days. One export per sub-account | [X] |
| Opportunities | Opportunities > open a Smart List (list view) > three dots beside "+ Add Opportunity" > **Export** | The file holds what the list shows. List view can show all pipelines | [X] |
| Companies | Companies page > three dots > export all; or tick rows > action bar | | [X] |
| Orders, Transactions, Subscriptions | Payments > the list > export | A link by e-mail, valid 7 days. An order may take several rows | [X] |
| Invoices | Payments > Invoices & Estimates | A CSV export was announced in the changelog | [X] |
| Estimates, products, tasks, all notes, conversations, appointments | No export found | Conclusion: these need the API | |

### 2.2 File form

- CSV. [X]
- File name, encoding, byte-order mark, separator, date form, number form: **not found**. The reader must detect them.
- Import side only, as a hint: the vendor accepts `.csv` under 30 MB with dates as `MM/DD/YYYY`, `YYYY/MM/DD`, `MM-DD-YYYY` or `YYYY-MM-DD`, and money as plain digits, or with commas for thousands and a point for decimals. This says nothing certain about exports. [X]

### 2.3 Headers

The vendor publishes no list of export headers that we found. The columns are those visible in the table at export time, so **two customers' files differ**. A profile must not demand a fixed set of columns.

| Object | What is known about the columns | Mark |
| --- | --- | --- |
| Contacts, certain by name | `Additional Phones` (comma-separated, appears by itself when the phone column is chosen) | [X] |
| Contacts, likely: confirm with a real export | `Contact Id`, `First Name`, `Last Name`, `Business Name`, `Company Name`, `Phone`, `Email`, `Created`, `Last Activity`, `Tags`, `Additional Emails`, `Last Note`. A third-party page describes about the first set in words, not as exact headers | [M] |
| Opportunities, content known, header text not | The opportunity id is always exported; a followers column (user names, comma-separated) is there by default; lost reason; "days since" columns; all opportunity custom fields | [X] |
| Opportunities, likely: confirm | `Opportunity Name`, `Contact Name`, `phone`, `email`, `pipeline`, `stage`, `Lead Value`, `source`, `assigned`, `Created on`, `Updated on`, `status`, `Opportunity ID`, `Contact ID`, `Pipeline Stage ID`, `Pipeline ID` | [M] |
| Companies | Holds a `Company ID` column, the visible fields and custom fields | [X] |

*Advice:* fingerprint on a few loose signals (an id column plus "pipeline" and "stage" words), ignore case and spaces, and let the person confirm. Do not write the [M] names into a profile as exact.

### 2.4 Language of the headers

- The platform has Swedish: Sub-Account Settings > Business Profile > Platform Language for the account, Settings > My Profile > Platform Language for the person. The personal one wins. [X]
- Whether export headers follow that language: **not found**. No Swedish header was found. The builder should ask for one export made in Swedish and one in English.
- Names of custom fields are the customer's own words in any language. [M]

### 2.5 What an export leaves out

- Notes: only the **latest** note, cut at 255 characters. [X]
- Message history and automation history. [X]
- Custom fields of contacts, unless ticked in Manage Fields. [X]
- Company name in the opportunity export: users report that it is missing (undated request). [X]
- Tasks, appointments, files and earlier stage changes: nothing found that says they are included.

## 3. API for reading

### 3.1 API v1 is over

- Support for v1 ended on 31 December 2025. Old integrations may keep working, without updates or help. New v1 keys can no longer be made, and keys unused for 90 days are marked expired. No shutdown date was found. [X]
- *Advice:* never ask a customer for a v1 "API key".

### 3.2 Sign-in

**OAuth 2, authorization code** (the way for our product):

| Item | Value | Mark |
| --- | --- | --- |
| Authorize, standard | `https://marketplace.gohighlevel.com/v2/oauth/chooselocation` | [S] |
| Authorize, white label | `https://marketplace.leadconnectorhq.com/v2/oauth/chooselocation` | [S] |
| Query parameters | `response_type=code`, `redirect_uri`, `client_id`, `scope` (separated by spaces); optional `loginWindowOpenMode=self` | [S] |
| `state` | supported on the authorize URL | [X] |
| Token | `POST https://services.leadconnectorhq.com/oauth/token` | [S] |
| Body, v2 | form-encoded: `client_id`, `client_secret`, `grant_type`, `code`, `refresh_token`, `user_type`, `redirect_uri` | [S] |
| Body, `Version: v3` | form or JSON, names in camel case: `clientId`, `clientSecret`, `grantType`, `code`, `refreshToken`, `userType`, `redirectUri` | [S] |
| Answer, v2 | `access_token`, `token_type`, `expires_in`, `refresh_token`, `scope`, `userType`, `locationId`, `companyId`, `userId` and others | [S] |
| Answer, v3 | `accessToken`, `tokenType`, `expiresIn`, `refreshToken`, the rest as above | [S] |
| `user_type` | `Location` for a sub-account, `Company` for an agency | [S] |

- The person picks the sub-account on the vendor's page. The answer's `locationId` is needed in almost every later call: store it with the connection. [S]
- **Two token kinds.** Contacts, opportunities, notes, tasks, conversations and calendars take only a **sub-account** token. An agency token must first be turned into one with `POST /oauth/locationToken` (v3: `/oauth/location-token`), which needs the scope `oauth.write`. [S]
- *Advice:* register the app with target user **Sub-account**. Then sign-in gives the right token directly and no write scope is needed for this.
- **Access token** life: one day (86,399 seconds). [S] for one day, [X] for the seconds.
- **Refresh token**: valid one year, and **replaced on every use**. The old one becomes invalid. Save the new pair in one step, and let only one job refresh at a time. A grace period for a used refresh token was not found. [S] for one year and the new token, [X] for the old one becoming invalid.
- The white-label host exists so that clients do not see the HighLevel brand. A user board post reports that people logged in on an agency's own domain must log in again on the consent page. No fix was found. [X]
- *Advice:* offer the white-label address by default. Our person may not know the name "HighLevel"; ask "does your agency give you this system?".

**Private Integration Token** (a fixed token made in Settings > Private Integrations, with chosen scopes): sent as a bearer token, exists for sub-accounts and for agencies. [S] The vendor advises rotation every 90 days with 7 days of overlap; a changelog post says tokens unused for 90 days expire. [X] *Advice:* a fallback for a customer above the app limit of section 6. The person copies the token and the location id by hand.

**Cut-over (revoking).** No token revoke endpoint was found. `DELETE /marketplace/app/{appId}/installations` uninstalls the app; it needs `oauth.write`. [S] Whether it kills live tokens at once is not stated. [X] *Conclusion:* with read scopes only, we delete our tokens and tell the person to uninstall the app; or `oauth.write` is accepted as the one exception. This needs a decision.

**Read scopes**, exact names:

| For | Scope | Mark |
| --- | --- | --- |
| Contacts, their notes, tasks and appointments | `contacts.readonly` | [S] |
| Companies | `businesses.readonly` | [S] |
| Opportunities, pipelines, lost reasons | `opportunities.readonly` | [S] |
| Task search over the whole sub-account | `locations/tasks.readonly` | [S] |
| Sub-account details | `locations.readonly` | [S] |
| Custom fields, custom values, tags, text templates | `locations/customFields.readonly`, `locations/customValues.readonly`, `locations/tags.readonly`, `locations/templates.readonly` | [S] |
| Users | `users.readonly` | [S] |
| Conversations; messages and recordings | `conversations.readonly`; `conversations/message.readonly` | [S] |
| Calendars; groups; events | `calendars.readonly`; `calendars/groups.readonly`; `calendars/events.readonly` | [S] |
| Products; prices | `products.readonly`; `products/prices.readonly` | [S] |
| Estimates; invoices | `invoices/estimate.readonly`; `invoices.readonly` | [S] |
| Files | `medias.readonly` | [S] |
| Custom object types; their records | `objects/schema.readonly`; `objects/record.readonly` | [S] |
| Links between objects | `associations.readonly`; `associations/relation.readonly` | [S] |
| E-mail templates | `emails/builder.readonly` | [S] |

`invoices/estimate.readonly`, `associations.readonly` and `associations/relation.readonly` are in the OpenAPI files but not in the repository's `Scopes.md`. Trust the OpenAPI files and confirm in the app's settings. [S]

*Advice:* the first version asks for the first seven rows, up to and including users. More scopes mean more to explain in a review.

### 3.3 Host and version header

- One host for every customer: `https://services.leadconnectorhq.com`. The gate can fix it. [S]
- Header `Version` is required on nearly every call. In the files: `2021-07-28` for most objects, `2021-04-15` for conversations and calendars, and `v3` in the folder `apps/v3`. [S]
- The vendor lists the versions v3 (released 11 June 2026), `2023-02-21`, `2021-07-28`, `2021-04-15` and "legacy", all with "supported until: TBD". An older version gets fixes only, then its header is refused. [X]
- There is no `/v3` in the path. One vendor page says otherwise; the OpenAPI files show none, trust them. [S]
- v3 differences that matter here: camel-case OAuth fields; `GET /contacts/` is gone; opportunity search takes `locationId`, `pipelineId`, `pipelineStageId`, `contactId`, `assignedTo` where the old one takes `location_id`, `pipeline_id`, `pipeline_stage_id`, `contact_id`, `assigned_to`; opportunities also give `forecastExpectedCloseDate`, `forecastProbability` and `effectiveProbability`. [S]
- *Advice:* use `v3` everywhere. The expected close date exists only there.

### 3.4 Lists, paging and fields

All paths are on the host above. "Page" is the documented page limit.

| Object | Endpoint | Paging | Fields that matter | Mark |
| --- | --- | --- | --- | --- |
| Contacts | `POST /contacts/search` | body `locationId`, `pageLimit`, `searchAfter`; see below | Schema not in the files | [S] path, [X] body |
| Contacts, old list | `GET /contacts/` | `startAfterId` + `startAfter`, `limit` max 100, default 20. **Deprecated**, absent from v3 | | [S] |
| One contact | `GET /contacts/{contactId}` | | `id`, `firstName`, `lastName`, `name`, `companyName`, `businessId`, `email`, `phone`, `type`, `source`, `assignedTo`, `address1`, `city`, `state`, `country`, `postalCode`, `website`, `tags`, `dateOfBirth`, `dnd`, `dndSettings`, `dateAdded`, `dateUpdated`, `lastActivity`, `customFields[id, value]`, `attachments` | [S] |
| Companies | `GET /businesses/` | `skip`, `limit` default 100, maximum not stated | `id`, `name`, `phone`, `email`, `website`, `address`, `city`, `state`, `postalCode`, `country`, `description`, `createdAt`, `updatedAt` | [S] |
| Contacts of a company | `GET /contacts/business/{businessId}` | `skip`, `limit` default 25 | not needed: contacts carry `businessId` | [S] |
| Opportunities | `POST /opportunities/search` | `limit`, `page`, `searchAfter` | next row | [S] |
| Opportunities, simple | `GET /opportunities/search` | `startAfterId` + `startAfter` or `page`, `limit` max 100, default 20 | `id`, `name`, `monetaryValue`, `pipelineId`, `pipelineStageId`, `status`, `source`, `assignedTo`, `contactId`, `contact`, `lostReasonId`, `customFields[id, fieldValue]`, `createdAt`, `updatedAt`, `lastStatusChangeAt`, `lastStageChangeAt`, `followers` | [S] |
| Notes of a contact | `GET /contacts/{contactId}/notes` | none documented | `id`, `title`, `body`, `userId`, `dateAdded`, `contactId`, `pinned` | [S] |
| Tasks, all | `POST /locations/{locationId}/tasks/search` | `skip`, `limit` default 25 | Row shape not in the files; expect the next row's | [S] |
| Tasks of a contact | `GET /contacts/{contactId}/tasks` | none documented | `id`, `title`, `body`, `assignedTo`, `dueDate`, `completed`, `contactId` | [S] |
| Calendars | `GET /calendars/` | none | `id`, `name`, `teamMembers` | [S] |
| Appointments | `GET /calendars/events` | none; `startTime` and `endTime` (milliseconds) are required, and one of `calendarId`, `userId`, `groupId` | `id`, `title`, `contactId`, `assignedUserId`, `appointmentStatus`, `startTime`, `endTime`, `address`, `notes`, `isRecurring`, `masterEventId`, `dateAdded`, `dateUpdated` | [S] |
| Appointments of a contact | `GET /contacts/{contactId}/appointments` | none | same kind of fields | [S] |
| Messages, all | `GET /conversations/messages/export` | `cursor` / `nextCursor`, `limit` max 500, default 100 | `id`, `messageType`, `contactId`, `conversationId`, `dateAdded`, `body`, `direction`, `status`, `attachments`, `meta.callDuration`, `meta.callStatus`, `userId` | [S] |
| One e-mail | `GET /conversations/messages/email/{id}` | | `subject`, `body`, `from`, `to`, `cc`, `direction`, `attachments` | [S] |
| Conversations | `GET /conversations/search` | `startAfterDate`, `limit` default 20 | needed only for the inbox | [S] |
| Products | `GET /products/` | `offset`, `limit` | `_id`, `name`, `description`, `productType`, `variants`, `createdAt`, `updatedAt` | [S] |
| Prices | `GET /products/{productId}/price` | `offset`, `limit`; one call per product | `_id`, `name`, `type` (`one_time`, `recurring`), `currency`, `amount` | [S] |
| Estimates | `GET /invoices/estimate/list` | `offset`, `limit` (both required); `altId` = location id, `altType=location` | Row shape not given for the list; see 5.6 | [S] |
| Invoices | `GET /invoices/` | the same | wait for the accounting parts | [S] |
| Custom object types | `GET /objects/`, `GET /objects/{key}?fetchProperties=true` | | `key`, `labels`, `fields` | [S] |
| Custom object records | `POST /objects/{schemaKey}/records/search` | body `locationId`, `page`, `pageLimit`, `query`, `searchAfter` | `id`, `owner`, `properties`, `createdAt`, `updatedAt` | [S] |
| Links | `GET /associations/`; `GET /associations/relations/{recordId}` | `skip`, `limit`; one call per record | | [S] |

**Contacts: which endpoint.** Use the search. `pageLimit` is required, at most 500. Page numbers work for the first 10,000 records only; beyond that send `searchAfter`, copied unchanged from the **last contact of the previous page**; `page` is then ignored. [X] The OpenAPI files leave the request and answer of this endpoint empty. [S] An extract confirms `id`, `locationId`, `dnd`, `dateAdded`, `businessName`, `tags` and `customFields` in the answer. [X] *Builder:* check on a live answer whether `phone`, `businessId`, `assignedTo` and `dateUpdated` are there, and whether the company text is `businessName` or `companyName`. If something is missing, `GET /contacts/{contactId}` has it at one call per contact.

**Opportunities.** The live docs give `limit` up to 500, the same 10,000 limit for pages, and `searchAfter` beyond it. [X] The files list only `locationId`, `query`, `limit`, `page`, `searchAfter` and `additionalDetails` as body, all marked required; the filters are described only in the live docs. [S] In November 2026 `q` was replaced by `query` on the GET form. [X]

**Tasks.** A changelog entry of 30 November 2026 says the task list and search use `cursor` / `nextCursor`. The June files say `skip`. Trust the changelog; support both. [X]

### 3.5 Changed since a time

| Object | How | Mark |
| --- | --- | --- |
| Contacts | In `POST /contacts/search`: filter field `dateUpdated`, operator `range`, bound `gte`; sort by `dateUpdated` ascending; page with `searchAfter` | [X] |
| Opportunities | In `POST /opportunities/search`: filter field `date_updated`, operator `range`, bound `gte`; sort by it ascending | [X] |
| Messages | Export with `sortBy=updatedAt` and `startDate` / `endDate`. Which date these filter is not stated | [S] |
| Companies | No filter. Read all and compare `updatedAt`: few rows, cheap | [S] |
| Custom object records | No filter found. Compare `updatedAt` | [S] |
| Products, prices | No filter. Compare `updatedAt` | [S] |
| Estimates, invoices | `startAt` / `endAt` filter by a date that is not explained; treat as no filter. Compare `updatedAt` | [S] |
| Tasks | No filter, and no change date in the documented fields. Read all and compare | [S] |
| Notes | No filter, only `dateAdded`. An edited note shows only by comparing the text | [S] |
| Appointments | Only by appointment time. Read a window and compare `dateUpdated` | [S] |

- Times are ISO 8601 with a time zone. The index lags: start at least 10 seconds before the last run (more is safer) and drop repeats by id. A row that changes during paging can appear twice. [X]
- **Deleted** contacts just vanish from the search; only a webhook reports them. [X] *Advice:* at cut-over compare the full list of ids.
- Whether a new note or task moves the contact's `dateUpdated`: **not found**. Test it. If it does not, refreshing notes means one call for every contact again.

### 3.6 What the reading costs

*Conclusion*, at 100 calls in 10 seconds:

| Reading | Calls for 20,000 contacts, 3,000 opportunities | Time at full speed |
| --- | --- | --- |
| Contacts and opportunities (500 a page) | about 46 | seconds |
| Notes, one call per contact | 20,000 | about 34 minutes, a tenth of the day's allowance |
| Tasks through the location search | hundreds or fewer | about a minute |
| E-mail subjects, one call per e-mail | as many as there are e-mails | can exceed a day |

- Opportunity search can return `notes`, `tasks` and `calendarEvents` with `additionalDetails` (the GET form: `getNotes`, `getTasks`, "in contact"). [S] It covers only contacts that have an opportunity, and the row shape is not described. Useful as a shortcut, not as the only way.
- *Advice:* notes run last, as their own resumable step with a cursor on the contact id. E-mails and messages only if the person asks.

### 3.7 Settings and links

- **Custom fields** of contacts and opportunities: `GET /locations/{locationId}/customFields?model=contact|opportunity|all`. Fields: `id`, `name`, `fieldKey`, `dataType`, `picklistOptions`, `model`. [S]
- For companies and custom objects: `GET /custom-fields/object-key/{objectKey}`. It says it supports only these two. Options there have `key` and `label`. [S]
- Data types named by the vendor: `TEXT`, `LARGE_TEXT`, `NUMERICAL`, `PHONE`, `MONETORY` (the vendor's spelling), `CHECKBOX`, `SINGLE_OPTIONS`, `MULTIPLE_OPTIONS`, `DATE`, `TEXTBOX_LIST`, `FILE_UPLOAD`, `RADIO`. [S] A signature field exists on screen without a listed type; `URL`, `USER`, `TIME`, `DATE_TIME` and `RICH_TEXT` are in the vendor's Labs. [X] Treat an unknown type as text.
- The values: a contact has `customFields[].value`, an opportunity `customFields[].fieldValue` (text, list or object). Look the name up by `id`. [S]
- **Pipelines and stages:** `GET /opportunities/pipelines`; `id`, `name`, `stages`. [S] The stage's fields are not in the files; the live docs name `id`, `name`, `position`, `stageWinProbability` (0 to 100). [X]
- **Lost reasons:** `GET /opportunities/lost-reason`. [S]
- **Users:** `GET /users/search` with `companyId` (required, from the token answer) and `locationId`; `skip`, `limit` default 25. `GET /users/` is deprecated and absent from v3. Fields: `id`, `name`, `firstName`, `lastName`, `email`, `phone`. [S] *Builder:* check that a sub-account token may call the search; the files say yes.
- **Tags:** plain texts on the contact; the list is `GET /locations/{locationId}/tags`. [S]
- **Files.** Four places, and no "files of this contact" endpoint in the contacts file: [S]
  1. custom fields of type `FILE_UPLOAD` (the shape of the value is not documented),
  2. the contact's `attachments`,
  3. message `attachments` (web addresses), recordings by `GET /conversations/messages/{messageId}/locations/{locationId}/recording`,
  4. the media library, `GET /medias/files` (`sortBy`, `sortOrder`, `type`, `altType`, `altId` required), which is mostly marketing pictures.
- The host of file addresses is not one fixed name; the examples show `storage.googleapis.com`. Whether a token is needed is not stated. [S] *Builder:* collect the real hosts in a live test before setting the gate.
- **Links.** Contact to company: `businessId`. Opportunity to contact: `contactId`. Opportunity to company: only through the contact, or an association. Note and task: `contactId`. Appointment: `contactId`, `assignedUserId`. [S]
- A help article says a contact has one company; a newer one speaks of a primary company and more through labels. Read `businessId` as the main one. [X]

### 3.8 Rate limits

- 100 requests in 10 seconds and 200,000 a day, for each app and each sub-account. [S]
- Headers: `X-RateLimit-Limit-Daily`, `X-RateLimit-Daily-Remaining`, `X-RateLimit-Interval-Milliseconds`, `X-RateLimit-Max`, `X-RateLimit-Remaining`. [S] Also `X-RateLimit-Daily-Reset`, a duration in milliseconds. [X]
- Over the limit: status `429`. [S] There is no `Retry-After`. If the daily remainder is 0, wait the reset time; otherwise wait 10 seconds. Refused calls are not counted. The day starts with the first call, not at midnight. [X]
- For Private Integration Tokens the daily count is shared by all such tokens of the sub-account. Sandbox tokens: 25 in 10 seconds and 10,000 a day. The vendor may set other values for one app, so read the headers. [X]
- Webhooks exist for creating, changing and deleting contacts, opportunities, notes, tasks and others; they are registered per app and not needed for an import. [S]

## 4. Settings worth bringing over

| Setting | Source | Becomes |
| --- | --- | --- |
| Pipelines and stages, in order, with win probability | `GET /opportunities/pipelines` | A choice field `pipeline` and new options of `deal.stage` (design M10) |
| Status and lost reasons | fixed statuses; `GET /opportunities/lost-reason` | `won` and `lost` options exist; lost reason needs a new choice field |
| Custom fields with options | 3.7 | New fields: `TEXT` text, `LARGE_TEXT` long text, `NUMERICAL` number, `PHONE` phone, `MONETORY` money, `DATE` date, `SINGLE_OPTIONS` and `RADIO` choice, `MULTIPLE_OPTIONS` and `CHECKBOX` several choices, `TEXTBOX_LIST` long text, `FILE_UPLOAD` files |
| Tags | `GET /locations/{locationId}/tags` | Options of `contact.tags`. Agencies often use hundreds as automation switches [M]: let the person choose |
| Users | `GET /users/search` | List of people to invite. Roles only as a reading aid. Agency staff may be in the list: let the person untick |
| Sub-account | `GET /locations/{locationId}`: name, address, `timezone`, country [S] | Company settings. **No currency field and no language field in the answer** [S]: ask the person |
| Products and prices | 3.4 | No product type in the template: see 5.7 |
| Text and e-mail templates | `GET /locations/{locationId}/templates` (`originId` required, meaning unclear), `GET /emails/builder` [S] | Listed by name only |
| Workflows, campaigns, funnels, forms | outside part 40 | Listed by name only |
| Custom objects | `GET /objects/` | New record types, each confirmed by the person |

## 5. Mapping to the CRM template

Every type key, field key and option below was checked in `templates/crm/objects/*.json`. **(required)** marks a field the template demands.

### 5.1 Company

| Source | Target | Note |
| --- | --- | --- |
| business `name` | `company.name` (required) | Always filled at the source [S] |
| `website`, `phone`, `email` | `company.website`, `company.phone`, `company.email` | |
| `address`, `postalCode`, `city`, `state`, `country` | `company.address` | Joined into one text |
| none | `company.industry`, `company.size`, `company.owner` | No standard source field. A custom field may hold it; options must be matched |
| `description` | no home | New field or the "Other imported details" text |

Many contacts have only a company **text** (`companyName`) and no `businessId`. *Advice:* offer to make one company per distinct text, with the preview showing the count.

### 5.2 Contact

| Source | Target | Note |
| --- | --- | --- |
| `firstName` | `contact.first_name` | |
| `lastName` | `contact.last_name` (required) | **Often empty.** The vendor needs only a first name, an e-mail or a phone [X]. Rule: last name, else last word of `name`, else first name, else e-mail, else phone |
| `email`, `phone` | `contact.email`, `contact.phone` | One each. Additional ones have no home |
| `businessId` or `companyName` | `contact.company` | |
| `assignedTo` | `contact.owner` | A user id; needs the user list |
| `tags` | `contact.tags` | Existing options: `customer`, `partner`, `vip`, `newsletter`, `cold`. All other tags need new options |
| none | `contact.job_title` | No standard source field; may be a custom field |
| `lastActivity` | `contact.last_contacted` | Not the same meaning (also counts the contact's own actions [M]). Better: newest message or call, else empty |
| address fields, `website`, `source`, `type`, `dateOfBirth`, `timezone`, `dateAdded` | no home | |
| `dnd`, `dndSettings` | no home | **Matters:** these people asked not to be contacted. Bring it over as a field, or show the count in the preview |
| `ssn` | do not import | The API can return a social security number [S]. Drop it before staging, and leave it out of logs |

### 5.3 Lead

`lead` in the template is a person from the inbox. HighLevel has one contact object. *Advice:* import all as `contact` and fill no `lead` rows. `lead.channels` and `lead.last_channel` have no option for SMS.

### 5.4 Deal

| Source | Target | Note |
| --- | --- | --- |
| `name` | `deal.name` (required) | If empty: the contact's name |
| `pipelineStageId` + `status` | `deal.stage` (required) | See below |
| `monetaryValue` | `deal.amount` | A plain number, no currency anywhere on the opportunity [S]. Ask once for the currency. Decimal amounts, to be turned into minor units |
| `contactId` | `deal.contact` | |
| the contact's `businessId` | `deal.company` | |
| `assignedTo` | `deal.owner` | |
| `forecastExpectedCloseDate` (v3 only) | `deal.expected_close` | |
| `forecastProbability`, else `effectiveProbability` (v3 only) | `deal.probability` | 0 to 100. Check the template's scale |
| none | `deal.description` | |
| `source`, `lostReasonId`, `followers`, `createdAt`, stage dates | no home | |

Stage: HighLevel keeps two facts, the **stage** (free names) and the **status** (`open`, `won`, `lost`, `abandoned`). The template has one, with the options `lead`, `qualified`, `proposal`, `negotiation`, `won`, `lost`. Rule: `won` gives `won`; `lost` gives `lost`; `open` gives the option matched to its stage; `abandoned` has **no option**: propose `lost`, and keep the word in a field. For closed deals the last stage is lost unless a new field keeps it.

### 5.5 Note, task, interaction

| Source | Target | Note |
| --- | --- | --- |
| note `body` | `note.body` (required) | May hold HTML [M]. Put `title` in front as a first line. Skip empty notes with a reason |
| `userId`, `contactId` | `note.author`, `note.contact` | `dateAdded` has no home: keep the date in the text or a new field |
| none | `note.deal`, `note.company` | Notes hang on the contact |
| task `title` | `task.title` (required) | If empty: start of `body`, else "Task" |
| `dueDate` | `task.due` | A date and time becomes a date. Use the sub-account's time zone |
| `completed`, `assignedTo`, `contactId` | `task.done`, `task.assignee`, `task.contact` | |
| none | `task.priority`, `task.deal` | |
| task `body` | no home | New long text field, or added to a note |
| appointment | `interaction.kind` = `meeting` | |
| appointment `title` | `interaction.subject` (required) | If empty: the calendar's name |
| `startTime`, `endTime` | `interaction.happened_at` (required), `interaction.ends_at` | |
| `notes` | `interaction.body` | |
| `contactId` | `interaction.contact` | |
| `appointmentStatus` | no home | Values: `new`, `confirmed`, `cancelled`, `showed`, `noshow`, `invalid` (also `active`, `completed`) [S]. Leave out `cancelled` and `invalid` by default |
| message `TYPE_CALL` | `interaction.kind` = `call` | No subject at the source: build one. Direction `inbound` / `outbound` fits `interaction.direction` exactly |
| message `TYPE_EMAIL` | `interaction.kind` = `email` | Subject only through one call per e-mail; required, so use a fallback text |
| message `dateAdded`, `body`, `contactId` | `interaction.happened_at`, `interaction.body`, `interaction.contact` | |
| SMS, WhatsApp, Messenger, Instagram, chat | no home in `interaction` | The options are only `call`, `meeting`, `email`. Skip, or add an option |
| `TYPE_ACTIVITY_...` messages | skip | System entries. They come along when no `channel` is set [S] |

### 5.6 Quote and quote line

The list endpoint does not describe its rows. The names below come from the answer and create schemas of a single estimate in the same file. [S]

| Source | Target | Note |
| --- | --- | --- |
| `estimateNumberPrefix` + `estimateNumber` | `quote.number` | The template numbers by itself; keep the old number if the writer allows it. `estimateNumber` is not in the answer schema: check |
| status | `quote.status` | `draft`, `sent`, `accepted`, `declined` fit. `viewed` becomes `sent`; `invoiced` becomes `accepted`. The template's `expired` has no source value: derive it from `expiryDate`. The status field of the answer is not documented; `estimateStatus` appears in a request schema of the same file [S] |
| `issueDate`, `expiryDate` | `quote.issued_on`, `quote.valid_until` | If empty, the template would fill in **today** and one month later: send an explicit value |
| `contactDetails` | `quote.contact` | |
| the contact's company | `quote.company` | |
| none | `quote.deal` | No opportunity id in the schema |
| `termsNotes` | `quote.notes` | May hold HTML [S] |
| `total` | not written | `quote.total` is computed. Compare the two in the report |
| item `name`, `description`, `qty`, `amount` | `quote_line.product` (required), `quote_line.description`, `quote_line.quantity` (required), `quote_line.unit_price` (required) | `quote_line.quote` (required) from the parent; `quote_line.position` from the order; `quote_line.amount` is computed |
| `discount` of the whole estimate | no home | `quote_line.discount_pct` is per line. A percentage can be put on every line; a fixed sum cannot without rounding |
| `taxes`, `taxInclusive` | no home | |

### 5.7 No home at all

Products and prices (`quote_line.product` is a text), custom values, conversations, invoices, orders, subscriptions, forms, media library, followers.

**Money unit.** Price examples in the vendor's file contradict each other: some are decimal amounts, some look like minor units. [S] The live docs show decimal amounts. [X] Take amounts as decimals, but confirm with a known price before importing any.

## 6. What the platform's owner must do before a live test

1. **Read the terms first.** The Terms of Service say that a person who is employee, partner or director of a competitor, or who seeks access in order to compete with the platform, may not use it. The vendor may also limit or stop API access at its own judgement. [X] A CRM that imports from HighLevel may be seen as a competitor. No clause was found that forbids a customer from taking out their own data. The owner should open the current terms and, best, ask the vendor in writing.
2. Create a developer account at `https://marketplace.gohighlevel.com`, then My Apps > Create App. [S] Phone and e-mail are verified. A price for the account was not found. [X]
3. Settings of the app:
   - Target user **Sub-account**. It cannot be changed later. [X]
   - Who can install: both agency and sub-account users. [X]
   - Listing type **white label** if clients of branded agencies must be able to connect. Then the app's texts and website may not name HighLevel or GHL, and neither may the redirect address. [X]
   - The read scopes of 3.2, the redirect address, the client keys.
4. **Private app limit:** a private app can be used at once, without review, by **up to 5 agencies** (each with any number of sub-accounts). The 6th is blocked; existing ones keep working. The policy covers apps created since 18 November 2025. The way out: a public listing with review, or a security review, which can be asked for only after reaching the limit (demo video, video on the scopes, reason to stay private). [X]
   *Conclusion:* each customer usually comes from a different agency, so the limit is reached at about the sixth customer. Plan the public listing early.
5. **Public review:** name, icon, 3 to 6 screenshots, privacy and terms pages, a statement on data use, a security contact, support that answers within 24 hours, and a demo video. Only needed scopes are accepted. Apps built mainly for data harvesting, and hidden data extraction, are refused: say openly that this is a move the customer asks for. Review time: 10 working days in a post of 2023; no current figure. A fee was not found. [X]
6. **Test account:** Developer Portal > Testing > "+ Create App Test Account". One per developer, active 6 months, up to 2 sub-accounts (older post). No real customer data may be stored in it. A ready set of sample data was not found: the tester enters it. [X]
7. **The customer's side:** an agency can hide apps from its clients ("Show only approved apps to sub-accounts"). Then the agency must approve ours. [X] The help text must say this, and offer the file route.
8. **Customer's plan:** two help articles say OAuth and Private Integration Tokens work on all plans (Starter, Unlimited, and Founder, formerly Agency Pro), with some endpoints for the top plan only. An older pricing page names API access only from Unlimited. Trust the help articles, and test with a Starter account if possible. [X]

First live test, in this order: search answer of contacts (3.4), stage fields, task paging, whether a new note moves `dateUpdated`, the amount unit, the file hosts, one estimate, and two CSV exports in English and Swedish.

## 7. Official SDK and OpenAPI description

| What | Where | Version | Licence | Mark |
| --- | --- | --- | --- | --- |
| OpenAPI files and docs | GitHub `GoHighLevel/highlevel-api-docs` (`apps/*.json`, `apps/v3/*-v3.json`, `docs/oauth`) | commit `0af86a4`, 19 June 2026 | `LICENSE` file is CC0 1.0; `package.json` says ISC | [S] |
| SDK for JavaScript | npm `@gohighlevel/api-client` | 3.1.1 | MIT | [S] |

- CC0 is not on the project's list of allowed licences (MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL). Read the shapes; copy no file from there unless the owner clears it. The SDK's MIT types may be copied with a `THIRD_PARTY.md` row.
- The SDK cannot make our calls, because every call goes through the gate. Its default version header is `2023-02-21`. [S]
- The files are thin in places: search body of contacts, stages, task rows, estimates list and media rows are empty or typed as plain text. [S] Checks of answers must be tolerant and tested against a live answer.

## 8. Sources

All read on 21 December 2026.

**Opened and read [S]:**

- `/home/user/gohighlevel/highlevel-api-docs` (address `https://github.com/GoHighLevel/highlevel-api-docs`): `LICENSE`, `README.md`, `package.json`; `docs/oauth/Authorization.md`, `Overview.md`, `Faqs.md`, `Scopes.md`, `Billing.md` (first part); names of the files in `docs/webhook events`.
- In `apps/`: `contacts`, `businesses`, `opportunities`, `locations`, `users`, `calendars`, `conversations`, `custom-fields`, `objects`, `associations`, `products`, `invoices`, `payments`, `medias`, `emails`, `forms`, `oauth`, `marketplace` (`.json`), and the matching files in `apps/v3/` for those named in section 3.
- npm package `@gohighlevel/api-client` 3.1.1: `package.json`, `LICENSE`, `README.md`, `dist/lib/HighLevel.js` (host and version header).

**Read through search extracts [X]** (pages not opened):

- `marketplace.gohighlevel.com/docs/`: `Versioning/`, `Changelog/`, `other/rate-limits/`, `Authorization/OAuth2.0/`, `Authorization/TargetUserSubAccount/`, `Authorization/PrivateIntegrationsToken/`, `oauth/SandboxPIT/`, `oauth/SandboxAccount/`, `oauth/CreateDeveloperAccount/`, `oauth/CreateMarketplaceApp/`, `oauth/AppDistribution/`, `oauth/AppReviewGuidelines/`, `MarketplacePolicies/PrivateAppInstallLimits/`, `MarketplacePolicies/SandBoxFUP/`, `sdk/marketplace-cli/`, `ghl/contacts/search-contacts-advanced/`, `ghl/contacts/lookup-contact/`, `ghl/opportunities/search-opportunities-advanced/`, `ghl/opportunities/search-opportunity/`, `ghl/opportunities/get-pipelines/`, `ghl/locations/task-search/`, `ghl/locations/create-custom-field/`, `ghl/objects/search-object-records/`, `ghl/invoices/update-estimate/`, `2021-04-15/ghl/invoices/list-estimates/`, `ghl/products/create-price-for-product/`, `ghl/marketplace/uninstall-application/`.
- `help.gohighlevel.com/support/solutions/articles/`: `48001238482` (contact export), `155000007394` (company export), `155000008400` (company import), `155000007734` and `155000002432` (opportunity lists), `155000005143` and `155000003905` (CSV format), `155000004432` (contact import), `155000007157` and `155000007158` (transactions, orders), `48001060529` (API and plans), `155000003054` (private integrations), `155000008488` (v1 migration), `155000000566` (languages), `155000002141` and `155000001559` (distribution, listing type), `155000001163` (approval by the agency), `155000005002` (consent page), `48001223777` and `155000009404` (companies), `155000001983` and `48000982199` (statuses).
- `ideas.gohighlevel.com`: changelog posts on opportunity export, followers, additional phones, sandbox, private app limit, review, unused keys and tokens; user requests on notes, opportunity id and business name in exports, and on the login of white-label users.
- `www.gohighlevel.com`: `terms-of-service`, `pricing`, `post/deprecating-the-highlevel-api-v1-and-migrating-to-v2`, `post/app-marketplace-policy-update-private-app-installation-limits`.

**Third-party page, not checked [M]:** `confluencebusinessolutions.freshdesk.com`, article on contact export (description of the columns).

**Not found:** exact export headers and file form; Swedish headers; whether headers follow the language; a changed-since filter for companies, notes, tasks, appointments, products and estimates; a location-wide notes list; the shape of file field values; the end date of v1 and of the dated versions; a fee for developers.
