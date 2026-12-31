# Assistant rows, share 1: `read` and `write` rows of ai.ts to formulas.ts, knowledge.ts, limits.ts, me.ts, members.ts

Read only, in the worktree `/tmp/claude-0/s/558872763876/scratchpad/tree`. Nothing was run, so every
finding below is **unproven** until the named test shows it. Paths are relative to
`packages/server/src/` unless they start with `packages/`.

Counted in the 25 rule files of the share: 30 rows of class `read`, 0 rows of class `write`
(the other rows are `always` or `never` and are not in this share). All 30 procedures have
`scope: 'tenant'`, no `access: 'lazy'` and `effect: 'read'` in the contract, so `offeredAction`
(`assistant/run.ts:75`) offers each of them and the gate checks feature and grant as for a request.

## Table

| # | Procedure | Class | Handler | Followed to | Verdict |
| --- | --- | --- | --- | --- | --- |
| 1 | approvals.list | read | procedures/approvals.ts:188 | `listApprovals` (workflows/approvals.ts:375, one read tx, own assignments only), `itemsFor` :155: `localeOf` (notifications/prefs.ts:233, select), `readableRecords` (caller's `store.getMany` + `labels`), `runPeople` (select), `listPeople` (30 s member cache, library adapter `findMany`), `publishedConfig` (cached loader). No write, no mark-as-seen. Grounds: `record` is non-null exactly when the label is in the title. | right |
| 2 | approvals.get | read | procedures/approvals.ts:204 | `getApproval` (workflows/approvals.ts:437, read tx, null for a non-assignee), then as row 1; assignee names from `listPeople`. Title is the author's text (`steps/approval.ts:73`), never rendered record values. | right |
| 3 | billing.status | read | procedures/billing.ts:63 | `ctx.runtime` only, `findMember` (auth/members.ts:198, library `listMembers` with the request's headers), `countSeats` (adapter counts). Output: payer name and email (a member, not a record). No write. | right |
| 4 | billing.plans | read | procedures/billing.ts:127 | `billingUserOnly`, `subscriptionSeats` (billing/store.ts:147, platform function), `plans_public` (stable SQL), `priceObjectOf` (billing/checkout.ts:103: Stripe `prices.list`, 5 min memory cache). Outbound GET to Stripe only; nothing saved or charged. | right |
| 5 | billing.preview | read | procedures/billing.ts:152 | `checkPlanChange` (billing/change.ts:113: Stripe `subscriptions.list`, platform reads), `previewPlanChange` → `previewChange` (billing/stripe.ts:161: Stripe `invoices.createPreview`, which stores nothing). No `commitChange`. | right |
| 6 | builder.versions | read | procedures/builder.ts:294 | `listVersions` (packages/config/src/server/object-store.ts:250: `readHead`, `versionsOf`, one read tx). Output: version, source, note, pins, createdBy, createdAt. | right |
| 7 | comments.list | read | procedures/comments.ts:68 | `listTimeline` (comments/store.ts:338): `readRecord` (caller's `store.get`), one select, `people` (member cache), catalog texts with number values only. Grounds name the record of the input, which the store has just read. | right |
| 8 | connections.types | read | procedures/connections.ts:86 | `connectorTypes()` of the registry and `ctx.features`; no I/O. | right |
| 9 | connections.list | read | procedures/connections.ts:110 | `listConnections` (connectors/store.ts:672, select): secret names with `set` only, reserved OAuth names filtered, never the box. | right |
| 10 | connections.calls | read | procedures/connections.ts:171 | `listCalls` (connectors/store.ts:784): `readConnection`, one select of `tenant.connector_calls`. `path` is stored with secret placeholders as written and named values cleaned (connectors/call.ts:160, 203, 289). `overflow` is right (a path can hold record values). | right (note N3) |
| 11 | connections.oauth.status | read | procedures/connections.ts:196 | `readConnection`, `readOAuthStatus` (connectors/oauth/store.ts:120, select; `has_token` boolean, no token). No refresh is started. | right |
| 12 | design.settingsGet | read | procedures/design.ts:19 | `tenantDesign` (design.ts:33, select), `platformDesignPack` (`platform_api.design_default`, select only), `designPackList()`. | right |
| 13 | domains.list | read | procedures/domains.ts:41 | `listDomains` (custom-domains.ts:329) → `listDomainsOn` :316 → `platform_api.domain_list` (pure select) and, **for every pending domain**, `recordOf` :300 → `checkDomain` (adapters/hosting.ts:257) → `providerCheck` :193: GET domain, **POST `/verify`** (:205) when not verified, GET config. | **not a pure read: finding F1** |
| 14 | emailDomains.list | read | procedures/email.ts:73 | `listEmailDomains` (email/domains.ts:194): `email_domains_of` (stable SQL), `tenantMailLimits` (`tenant_runtime`, `billing_state`). No provider call. DNS values are public (DKIM public key). | right |
| 15 | emailLog.list | read | procedures/email.ts:170 | `listEmailLog` (email/log.ts:109): one select, at most 100 rows, recipient looked up by fingerprint. `overflow` is right (`recipient` and `ref.id` can come from records). | right |
| 16 | emailSenders.list | read | procedures/email.ts:107 | `listEmailSenders` (email/senders.ts:112): select and `email_domains_of`. | right |
| 17 | emailSettings.get | read | procedures/email.ts:142 | `getEmailSettings` (email/settings.ts:49): `email_tenant_info` (stable), limits, two selects in one read tx. | right |
| 18 | emailSuppressions.check | read | procedures/email.ts:181 | `checkEmailSuppression` (email/log.ts:179): fingerprint of the input address, one select. Output holds no address. | right |
| 19 | files.info | read | procedures/files.ts:305 | `attachedFiles` (packages/records/src/store/attachments.ts:230): `visibleIds` :157 (caller's `store.get`, hidden field is NOT_FOUND), `heldFiles` :196 (select). No link, no signing. Grounds name the record of the input. | right |
| 20 | files.pending | read | procedures/files.ts:269 | one select of the caller's own unattached uploads among at most 20 ids. No link. | right |
| 21 | formulas.check | read | procedures/formulas.ts:364 | `draftWithLayers` (procedures/builder.ts:198: `getDraft`, cached loader with `readOnly` preview), `callerHolder` :198 (`loadConfigInput`, `holderAttributes`, `getUserRoleIds`: selects), `formulaCheck` :152 (pure). Hidden types and fields are taken out first. | right |
| 22 | formulas.functions | read | procedures/formulas.ts:375 | `functionList()`; static. | right |
| 23 | formulas.plans | read | procedures/formulas.ts:384 | `visiblePlans` :233 on `ctx.schema` and `ctx.policy`; pure, filtered by the caller's effective policy. | right for D4's `read`; see F4 (consistency) |
| 24 | formulas.status | read | procedures/formulas.ts:389 | one select of `tenant.computed_fields`; `error` is a short code by construction (packages/records/src/store/computed.ts:634, 1405). | right |
| 25 | knowledge.sources.list | read | procedures/knowledge.ts:149 | `listSources` (knowledge/sources.ts:129, select). No crawl is counted or queued. | right |
| 26 | knowledge.items.list | read | procedures/knowledge.ts:197 | `listItems` (knowledge/items.ts:219, select); `itemOut` drops person and key. | right |
| 27 | knowledge.search | read | procedures/knowledge.ts:227 | `retrieveKnowledge` (knowledge/retrieve.ts:125): full-text select in one read tx, `rankFacts` in memory. No model, no embedding, no usage row. | right |
| 28 | limits.status | read | procedures/limits.ts:15 | `store.peek` twice (limits/rate.ts:145, counts nothing), `tenantWorkInUse`, `usageNow` (limits/quota.ts:166: 60 s per-tenant memory cache of `usage_now`, not access-dependent). | right |
| 29 | me.get | read | procedures/me.ts:102 | **`trackFirstOpen` :18 → `platform_api.funnel_track`** (packages/db/migrations/platform/0643_billing_trial_signup.sql:226 insert, :234 update), then `buildMe` :54: context values, `signInOf` :37, `inboxOf` (count), `openApprovalCount` (count), `navigationOrDefault` (settings reader). | **findings F2, F3** |
| 30 | members.list | read | procedures/members.ts:81 | `listMembers` (auth/members.ts:112), `listInvitations` :242 (library, then its store), `countSeats` :268, `getUserRoleIds` per member (select). Output holds invitation ids; accepting one still needs a session of the invited address, so the id does not work by itself. | right |

## Findings (all unproven)

### F1. `domains.list` asks the hosting provider to verify, for every pending domain. Severity: medium.

- Path: `packages/server/src/procedures/domains.ts:41` → `packages/server/src/custom-domains.ts:329`
  (`listDomains`) → `:316` (`listDomainsOn`, `:323` calls `recordOf` for each pending domain) → `:300`
  (`recordOf`) → `packages/server/src/adapters/hosting.ts:257` (`checkDomain`) → `:193`
  (`providerCheck`) → `:205`: `call(cfg, 'POST', '<project>/domains/<hostname>/verify')` with the
  platform's `HOSTING_API_TOKEN`.
- Why: D4's `read` "only reads". This row sends a state-changing request to an outside system with
  the platform's own credential: the provider re-reads DNS and can mark the name verified in the
  project. It is the provider half of `domains.verify`, which is `always`, and the same kind of
  ask as `emailDomains.check`, which is `always` and limited to 20 an hour. Here nothing limits
  it: one call makes up to three provider requests per pending domain, and text in data that gets
  the assistant to list domains repeatedly spends the provider's rate limit that every tenant's
  domain work shares. No platform row changes (the name is activated only by `domains.verify`).
- Correction: as the handler stands the row is not `read`; the stricter class is `always` (as
  `domains.verify`). The row can stay `read` once `recordOf` (or a list-only variant of
  `providerCheck`) makes GET requests only. `portalDomains.list` (not in this share) goes through
  the same `listDomainsOn` and has the same problem.
- How a test would prove it: with `HOSTING_API_TOKEN` and `HOSTING_PROJECT_ID` set, replace
  `globalThis.fetch` with a stand-in that records method and URL and answers the domain GET with
  `{ verified: false, verification: [{ type: 'TXT', domain: '_vercel.x', value: 'v' }] }`. Give
  tenant A one pending custom domain (a row of `platform.tenant_domains`, kind `custom`, status
  `pending`), then `runAction(ctx, 'domains.list', undefined, 'none')` with the owner's context
  (`test/assistant/support.ts`, `contextOf`). Expect every recorded request to have method `GET`.
  Today one is `POST …/verify`.

### F2. `me.get` saves a funnel event. Severity: low.

- Path: `packages/server/src/procedures/me.ts:104` (`await trackFirstOpen(ctx.tenant.id)`) → `:18`
  to `:26` → `platformApi().funnel_track(null, tenantId, 'workspace_first_opened')` →
  `packages/db/migrations/platform/0643_billing_trial_signup.sql:226` (insert into
  `platform.funnel_events`) and `:234` (update of its `tenant_id`).
- Why: a `read` row must save nothing. The first `me.get` of a tenant in a process writes a
  platform row that means "a person opened the workspace"; through the assistant's door it would
  be recorded by a turn instead. In practice the client calls `me.get` before the assistant can
  be reached, and the insert is `on conflict do nothing`, so the row is normally there already;
  the write statement still runs once per tenant in every new process.
- Correction: record the event on the request path (or have the assistant's door call `buildMe`,
  which the file already says "records nothing"), and keep the row `read`. From the rule file
  alone the stricter class is `never`; see F3.
- How a test would prove it: a tenant with a row in `platform.signups` and no
  `workspace_first_opened` event (the isolation world made without a `me.get` call, the module
  loaded fresh with `vi.resetModules()` so that the set `opened` is empty). Count
  `platform.funnel_events` for the tenant, `runAction(ctx, 'me.get', undefined, 'none')`, count
  again: expect no new row. Today there is one. A general form of the same test covers every row
  of this table: for each `read` row, the row counts of `tenant.audit_log`, `tenant.outbox` and
  the platform tables are equal before and after the run, and a recording `fetch` saw no request
  other than GET (Stripe's `invoices/create_preview` named as the one allowed POST).

### F3. `me.get` hands session facts to the model. Severity: low.

- Path: `packages/server/src/procedures/me.ts:87` (`signIn: signInOf(ctx)`) and `:37` to `:45`:
  `signIn.methods` (how this session signed in), `signIn.authenticatedAt`, `signIn.accountUrl`;
  `:84` `support` is always null here (`outsideAssistant` refuses a support session).
- Why: D4 puts "sign-in, sessions and their rules" under `never`, and every row of
  `packages/server/src/assistant/rules/signin.ts` is `never` with the reason "how people sign in,
  their sessions". `me.get` carries part of the same facts and the row's `about` line does not say
  so. Nothing here is a secret and `accountUrl` is a plain address that still needs a sign-in, so
  this is a question of the rule, not a leak.
- Correction: decide it once and write it in the row: either `never` ("the assistant has the
  user's roles, rights and features in its own context"; in doubt the stricter class), or keep
  `read` and say in a comment why the sign-in members may be shown. With F2 unfixed, `never` is
  the consistent choice.
- How a test would prove it: `forModel((await runAction(ctx, 'me.get', undefined, 'none')).output)`
  must not contain `"signIn"`. Today it does.

### F4. `formulas.plans` hands over every published plan in one call. Severity: low (consistency).

- Path: `packages/server/src/procedures/formulas.ts:384` → `visiblePlans` `:233`: the plans
  (syntax trees) of every computed field, default, show condition and rule of every readable type.
- Why: it reads nothing it should not (filtered by the caller's effective policy, no record data,
  grounds `none` is right). But the neighbouring rows `config.resolved` and `builder.draftGet` are
  `never` because they hand over the configuration in one call, and this is the same kind of
  answer made for the screens: a model cannot use syntax trees, and the answer of a normal
  template is longer than the 8,000 characters `forModel` passes on.
- Correction: none required by D4's `read`; for consistency `never` with the reason of
  `config.resolved`, or leave as is and note it in `docs/DECISIONS.md`.
- How a test would prove it: with the CRM template published, `forModel(output)` of
  `runAction(ctx, 'formulas.plans', undefined, 'none')` ends with `… [cut: the output is longer]`.

## Notes (no correction asked)

- N1. `billing.plans` and `billing.preview` call Stripe (`prices.list`, `subscriptions.list`,
  `invoices.createPreview`). These store nothing and cost nothing; both are refused to anyone but
  the billing user. The general test of F2 should name them as the allowed outbound calls.
- N2. `billing.status` and `members.list` call the sign-in library with the request's headers
  (`auth/members.ts:112`, `:198`, `:242`), which looks the session up as the request path already
  did. No row change is expected from it; the general test of F2 would show one.
- N3. `connections.calls` shows `path` with secret placeholders as written. A token that an author
  typed literally into the path of an `http` operation, instead of a secret placeholder, would be
  shown as it is on the screen too; nothing in the row can change that.
- N4. No row of this share marks anything as seen, calls a model, signs a link or returns a token.
  Memory caches written on the way (member names 30 s, usage 60 s, Stripe prices 5 min, effective
  configuration) are per tenant and do not depend on the caller's rights.
- N5. Grounds: the 30 rows' grounds were read against each handler's output and agree with it.
  `test/assistant/grounds.test.ts` already runs every `read` row on data for ids and unique texts;
  nothing found here contradicts it.
