# Work on the look of the app, deferred to the end

The owner decided on 9 December 2026 (docs/DECISIONS.md) that no effort goes into the look of
the app before the end: features get the plain, working screen they need. Work that is only about
the look is listed here and done after part 36, when the owner says so.

Checked on 9 December 2026: no track of `autobuild/tracks.json` is about the look only, so no
track was moved. The prepared specs ask for working screens (pages, forms, blocks) that features
need to be used and tested; those stay. (Superseded on the same day for new screens: see "Screens deferred until the owner's mockups" below.) Running tracks skip steps or parts of steps that are only
about the look and add them below at closing.

| Track | Step | What was deferred |
| --- | --- | --- |

## Screens deferred until the owner's mockups (owner, 9 December 2026, later)

The owner decided later on 9 December 2026 (`docs/DECISIONS.md`, last OWNER line; builder rule 16
of `autobuild/RULES.md`; `autobuild/CHAIN.md` "No new UI until the owner's mockups") that no new
UI is built until the owner sends mockups. New features are built as data, logic, API procedures
and background work, proven by API-level and unit tests. The prepared specs were cut accordingly
on 9 December 2026: every screen, page, block's visual part, editor, console layout, form and
browser test for a new screen a track would have built is listed below and built later from the
mockups. Each spec names its taken-out steps in its section "Screens for later" (old step ids;
the kept steps were renumbered).

Tracks that are only UI and wait at the end: T08D (the workflow editor), T19S (console layout per
staff role), T19W (the staff workspace app). Their specs keep their steps for then.

**Blocks first (owner, 25 December 2026, order 935).** A row below that asks for a block of one module (`invoicing.lines`, `inventory.summary`, `purchasing.payments`, `ledger.*`, `console.<screen>` and the like), for a settings page or for a hand-built list is overruled by `docs/design/part-60.md`, section 11, which says per track what is built instead. What the screen must do stays as the row says.

| Track | Step (old id) | What the screen must do | API procedures |
| --- | --- | --- | --- |
| T05 | T05S14 | Client sign-in pages: the tenant's sign-in page offering the methods its policy accepts, with the "Stay signed in" box (unticked, remembered on the device); password, second-factor (authenticator, backup code) and passkey screens; the platform login page taking `workspace`, `method` and `next`; Passkey, Google and Microsoft buttons leading to the platform address; tenant logo and colours with the line `auth:securedBy` | `GET /api/signin/options`; the Better Auth routes of design section 4.4 (email code, password, two-factor, passkey, social); `tenants.handoff` |
| T05 | T05S15 | Account page on the platform address (password, authenticator, backup codes, passkeys, linked accounts, devices with end and end-all-others); tenant settings page for the sign-in policy with the dry-run count; the member action "sign out of the workspace"; the user-menu link to the account page; admin app: staff passkey button and list, "Remove authenticator" action | `signin.account`, `signin.devices`, `signin.deviceEnd`, `signin.devicesEndOthers`, `me.get` (`signIn.accountUrl`), `signin.policyGet`, `signin.policySet` (`dryRun`), `signin.sessionsEnd`; admin `signin.authenticatorRemove`; the staff passkey routes |
| T05 | T05S16 | Accessibility scans and browser suites for the screens of T05S14 and T05S15 | those of old T05S14 and T05S15 |
| T06B | T06BS05 | (Built on 19 December 2026 at the owner's request: `/plans` and `/plans/$planKey` with `plans.list`, `plans.get`, `plans.setFeature`; the rest of this row stays deferred.) Staff routes `plans`, `billing-policies` and `trials` (list and edit plans, billing policies and trial offers for the three scopes, extend a trial with a reason) and the new fields in the tenant's plan and billing views | admin `plans.list`, `plans.get`, `plans.save`, `plans.setFeature`, `plans.setLimit`, `billingPolicies.list`, `billingPolicies.save`, `trials.offers.list`, `trials.offers.save`, `trials.offers.end`, `trials.extend`, `overrides.setStage` |
| T06B | T06BS10 | Client billing page with `billing.self_service`: public plans, seat field, change preview, confirm step; days left of a trial for `manageMembers` holders and "add payment" for the billing user; signup pages showing the offer's terms and the six-digit code step of a card-less trial | `billing.status`, `billing.plans`, `billing.preview`, `billing.change`, `billing.checkout`, `billing.portal`, `signup.start` (`offer`), `signup.verify` |
| T06C | T06CS07 | Client view `/settings/usage`: mode, used and limit for each quota and rate | `limits.status` |
| T06C | T06CS08 | (Built on 25 December 2026 by TUI06, TUI06S07 and TUI06S08.) Import dialog: starts an import, shows progress every 2 seconds and the errors, can cancel (browser test with 1,000 rows) | `records.importStart`, `records.importStatus`, `records.importCancel` |
| T06C | T06CS09 | Staff route `limits`: per tenant and limit key how often a limit would have acted in 1 to 30 days, link to the tenant's plan view; `over.*` metrics in the tenant's usage view | admin `limits.report`, `usage.daily` |
| T06D | T06DS03 | Client usage view shows `billedBeyond` for an item; staff usage view shows the metered amounts reported for the month | `limits.status`, admin `usage.daily` |
| T07C | T07CS06 | Block `timeline` (settings of design 4.5, registered in `standard.ts`): comments and record changes merged, paging of both feeds, nothing without the feature, `print()` of loaded entries; `docs/BLOCKS.md` | `comments.*` through `useTimeline`; `useRecordHistory` |
| T07C | T07CS07 | Composer of the timeline: text area, `@` people combobox (search-box pattern) storing a mention token shown as a name; reply, edit, delete own comments | `comments.*` (post, edit, delete) through `useTimeline`; `usePeople` |
| T07C | T07CS08 | Browser and accessibility suites `e2e/timeline.spec.ts`, `e2e/a11y/timeline.spec.ts` (post, reply, mention reaches the inbox, edit, delete, changes between comments, no notification without read right) | as old T07CS06 and T07CS07 |
| T07D | T07DS14 | Form block: live read-only values of `save` fields, fields hidden by `showWhen` (value kept), rule messages before saving or after `rule_failed`, defaults filled in a new record's form | `usePlans`, `useComputed` (runtime `BlockRuntime.formulas`); record save refusal `rule_failed` |
| T07D | T07DS15 | `list`, `detail`, `board` blocks: computed fields read-only, `read` fields from `useComputed`, `partial`/`stale`/being-calculated shown with catalog texts, `read` fields not offered for sort, filter or group; the settings forms | `useComputed`, records list and get |
| T07D | T07DS16 | Builder `FormulaEditor`: field and function suggestions as a combobox, signature at the cursor, first error with its position, checking after 300 ms | `formulas.check` |
| T07D | T07DS17 | Builder forms: four sections of the field form, the stored switch with confirmation, rules editor of a record type, status line with retry, "Formula" tab of the condition editor storing a version 1 condition | `formulas.check`, `formulas.retry`, configuration draft save procedures |
| T07D | T07DS19 | Browser suites `e2e/formulas.spec.ts` and `e2e/a11y/formula-editor.spec.ts` (computed field in form and list, rule message, default, show-when, number pattern, recalculation of 3,000 records shown then sorted) | as old T07DS14 to T07DS17 |
| T08D | T08DS01 | Builder section "Workflows" for `config.edit.workflows` in a tenant with `workflows.core`: list of the draft's workflows (name, trigger summary, enabled, issue count), create from five starting points, duplicate, remove | builder draft operations (`builder.*` draft source), `workflows.check` |
| T08D | T08DS02 | Workflow editor with one trigger form per kind (record type, field, events, schedule with next five run times, button type and roles, incoming-call inputs) and the run-as picker | draft source, `nextRunAt` (workflow package), `workflows.check` |
| T08D | T08DS03 | Step tree: nested lists with headed lanes; add, move up and down, remove with a count confirmation; pure `tree-model.ts` with 1,000 random edits test | draft source, `workflows.check` |
| T08D | T08DS04 | `FormulaInput` (issues from `workflows.check` after 400 ms, function list), `TemplateInput` (per language, placeholders), `AuthorTextInput` | `workflows.check` |
| T08D | T08DS05 to T08DS07 | Step forms: condition, create and update record, wait, email, notify, approval (`RecipientsPicker`), call a connector (`ConnectionPicker`) | `people.list`, connections list procedures, `workflows.check` |
| T08D | T08DS08 | "Run a workflow" in the block-event action editor (workflows with a button trigger, record operand); draft issues per workflow and step; the `run_as_exceeds` explanation on a refused publish | draft source, builder publish |
| T08D | T08DS09 | Browser and accessibility suites `e2e/workflow-editor.spec.ts`, `e2e/a11y/workflow-editor.spec.ts` | as old T08DS01 to T08DS08 |
| T08E | T08ES14 | Client `/approvals` and `/approvals/$id`: tabs Open and Decided, approve, reject with confirmation and optional comment, record link; "Approvals" with the open count in the user menu | `approvals.list`, `approvals.get`, `approvals.decide`, `me.get` (`approvals.open`) |
| T08E | T08ES15 | Client `/settings/workflows` (list with 7-day runs and failures, usage against limits, endpoints with the secret shown once and the signing recipe, cancel all) and `/settings/workflows/runs` (filters, run drawer with steps, cancel, retry); every status and error code in namespace `workflows`; the four limit keys on the staff tenant plan view | `workflows.list`, `workflows.runs`, `workflows.runGet`, `workflows.cancel`, `workflows.retry`, `workflowHooks.list`, `workflowHooks.create`, `workflowHooks.rotate`, `workflowHooks.remove`; admin plan procedures |
| T08E | T08ES17 | Browser and accessibility suites `e2e/workflows.spec.ts` (through the T08D editor, approvals page, button start, signed webhook), `e2e/approvals.spec.ts`, `e2e/a11y/approvals.spec.ts`, `e2e/a11y/workflow-settings.spec.ts` | as old T08ES14 and T08ES15 |
| T09D | T09DS04 | `/settings/api/reference` (design 4.1), lazy, with `api.keys` and grant `manageMembers`: every operation with input and output field tables, errors, how to send the key, rate-limit headers, versioning rule, copyable `curl` example; settings menu item "API"; namespace `api` in every locale folder; browser and accessibility tests | the OpenAPI document served by `routes/openapi.ts` |
| T09A | T09AS10 | Client `/settings/api` (design 4.2): list keys, create with the fresh sign-in prompt, key shown once with copy and warning, revoke with confirmation, usage drawer, link to the reference; the settings menu item "API" opens it; staff tenant usage view shows `api_key_calls`; browser and accessibility tests | `apiKeys.list`, `apiKeys.create`, `apiKeys.rename`, `apiKeys.revoke`, `apiKeys.usage`; admin `usage.daily` |
| T09E | T09ES06, T09ES07 | Client `/settings/webhooks` (design 4.3): endpoints, create with the fresh sign-in prompt, secret shown once with the verification recipe, test, rotate, disable and resume, deliveries with redeliver; settings menu item; namespace `webhooks`; staff tenant usage view shows `webhook_deliveries`; `e2e/webhooks.spec.ts`, `e2e/a11y/webhooks.spec.ts` | `webhooks.events`, `webhooks.list`, `webhooks.create`, `webhooks.update`, `webhooks.rotateSecret`, `webhooks.remove`, `webhooks.test`, `webhooks.deliveries`, `webhooks.redeliver`, `webhooks.resume`; admin `usage.daily` |
| T09B | T09BS03 (part) | `viewId` setting on the `list`, `board`, `chart` and `figure` blocks (version + 1, `migrate`), the text "This view is not available to you"; the release raising `MIN_CLIENT_BUILD` (old T09BS08) | `useView`, `expandView`, `records.list`, `records.totals` |
| T09B | T09BS04 | Builder query builder `views-editor` (design 4.5, 2.38): type, columns, filter rows (all/any, operators, operands) with `rowsToExpr`/`exprToRows` round trip and a JSON panel for what rows cannot show, sort, grouping and measures, roles, the `indexed` flag, live preview; the settings widget `view`; a "Views" builder entry; namespace `views` | `builder.draftApply` (view operations), `records.list`, `records.totals` |
| T09B | T09BS05 | Browser suites `e2e/views.spec.ts` (build, publish, use in a list, a user without the hidden field does not get it), `e2e/a11y/views.spec.ts` | as old T09BS03 and T09BS04 |
| T09F | T09FS04 (part) | (Built on 25 December 2026 by TUI06, TUI06S09.) Block `datasource.table` (design 4.6): settings, refresh, typed formatting, page size, registered in the standard blocks, accessible table markup | `useDataSourceRows` → `dataSources.rows` |
| T09F | T09FS05 | (Built on 25 December 2026 by TUI06, TUI06S10 and TUI06S11; "Try it" stands under the form of the source, not under the preview.) Builder `datasource-editor` (design 4.6): connection by key, operation, input with params, rows and columns, "Try it" under the preview; namespace `datasources` | `builder.draftApply` (data source operations), `dataSources.rows` (preview) |
| T09F | T09FS11 | (Built on 25 December 2026 by TUI06, TUI06S12 and TUI06S13, with the reservations: no settings menu item; browser tests are `e2e/data-from-outside.spec.ts` and `e2e/a11y/data-in.spec.ts`; of the staff part only the name of the metric `datasource_calls`, the rest is TUI08's.) Client `/settings/imports` (design 4.6): schedules, last runs linking to the import status, the editor with the preview, settings menu item, namespace `imports`; staff usage view shows `datasource_calls`; `e2e/data-sources.spec.ts`, `e2e/import-schedules.spec.ts` and their accessibility files | `importSchedules.list`, `create`, `update`, `pause`, `resume`, `remove`, `runNow`, `preview`; `records.importStatus`; admin `usage.daily` |
| T09F | T09FS11 | (Open, looked at on 25 December 2026 by TUI06: not built by TUI06 but by TUI08 (order 109); on origin/main 8a8fd3a7 (25 December 2026) it is not there (the plan tab takes a typed limit key, it offers neither of the two), so the row stays open.) Admin plan tab: offers the limits `datasources.calls_month` and `imports.schedules` | admin `overrides.setLimit`, `usage.daily` |
| T09F | T09FS11 | (Built on 25 December 2026 by TUI06, TUI06S12 (why it stopped, "Take over") with TUI06S01b, TUI06S09 and TUI06S13 (the quota texts).) Schedule page: shows `lastCode` in words and offers "take over" (resume, which makes the caller the owner); the client has the texts of `402 QUOTA_EXCEEDED` for `datasources.calls_month` | `importSchedules.list`, `resume` |
| T09F | T09FS11 | (Decided and built on 25 December 2026: decided by TUI06 D1 and built in TUI06S11: "Try it" for a holder of `config.publish`; no contract change.) A limit of the builder's editor to decide with the mockups: "Try it" shows a **draft's** rows only to a holder of both `config.edit.workflows` and `config.publish`, since every other preview gives the published data sources, a holder of `config.publish` alone included (configuration.md §8.2, §8.3); giving it to editors alone is a change of that contract | `dataSources.rows` |
| T10A | T10AS10 | Screen definitions of the print blocks (`packages/blocks/src/blocks/print/`, `standard.ts`, `docs/BLOCKS.md`): `print.document` with record picker, sandboxed `srcdoc` preview with title, header and footer, notices, "Download PDF"; `email.document` with subject, HTML and text; placeholders for the other print blocks | `usePrint` → `print.templates`, `print.preview`, `print.render`, `print.emailPreview`, `print.outputDownload` |
| T10A | T10AS11 | `print.button` with a progress dialog (`role="status"`) and catalog errors; route `/outputs` (My files) with a user-menu link: outputs with state, download, "Attach to record" after the notice of decision 021 | `print.render`, `print.outputList`, `print.outputGet`, `print.outputDownload`, `print.outputAttach` |
| T10A | T10AS12 | Builder starters "New print template" and "New e-mail template" and the "Document preview" panel on the draft (design 4.2) | `builder.draftApply`, `print.preview`, `print.emailPreview` |
| T10A | T10AS14 | Browser suites `e2e/print-templates.spec.ts` (starter, publish, preview, download, PDF text read back, hidden field blank), `e2e/outputs.spec.ts`, `e2e/a11y/print.spec.ts` | as old T10AS10 to T10AS12 |
| T10B | T10BS04, T10BS05 | Report screen blocks in `packages/blocks/src/blocks/report/`: `report.params` (parameter bar setting page variables and the initial period), `report.table`, `report.compare` (change with a text sign), `report.pivot`, `report.chart` (from `chartSvg`, with a hidden table of its numbers), `report.list`; accessible tables; `computedAt` and the guard's messages; `docs/BLOCKS.md` | `records.totals` (with `thenBy`), `records.list`, `useReports` |
| T10B | T10BS08 (part), T10BS09 | Block `report.export` with the output's state inline; builder starter "New report page" | `reports.export`, `usePrint().useOutput`, `print.outputDownload`; `builder.draftApply` |
| T10B | T10BS11 | Browser suites `e2e/reports.spec.ts` (starter page with parameter bar, calculated column, pivot, chart, compare, list; export to spreadsheet and PDF, notification, file in My files; hidden measure refused on screen and empty in the file), `e2e/a11y/reports.spec.ts` | as above |
| T10D | T10DS01 | Block `timeline` version 2 with `related` sources and the event `openRelated` (design 4.5), `migrate` from version 1, sources read through `useRecords`, merged by T07C's rule | `useTimeline`, `useRecords` |
| T10D | T10DS03 | CRM: interaction drawer page; timeline with related source `interaction` and buttons "Log a call", "Log a meeting", "Log an e-mail" on company, contact and deal pages (`defaults` fill record and kind) | records create, list, get |
| T10D | T10DS04 | CRM: navigation "Quotes", quote list page, quote page (details, lines add/edit/remove, total, `print.button`, timeline), line drawer; on the deal page its quotes and "New quote" | records create, update, list, get; `print.render` |
| T10D | T10DS06 | CRM: navigation "Calendar"; `calendar` with tasks by `due` and meetings by `happened_at`/`ends_at`; create opens the interaction drawer with date and kind `meeting` | records list, create, update |
| T10D | T10DS09 | Browser suites `e2e/crm-depth.spec.ts` (quote with lines and total, its PDF, logged call in the deal timeline, meeting created from the calendar and moved), `e2e/a11y/crm-depth.spec.ts` | as above |
| T11D | T11DS05 | Admin: route `alerts` (list, acknowledge, run); "Health" tab on the tenant page (state, reasons, 30 or 90 days of every metric, open job failures linking to Operations); fleet figures on the admin start page; health column and filter in the tenant list; components in `packages/blocks-staff`; `e2e/admin/health.spec.ts`, `e2e/admin/alerts.spec.ts` | the six staff procedures of design 4.4 (part 11, T11DS04), `tenants.list` (`health` input and field) |
| T11E | T11ES05 | Admin: route `rollouts` (list, create from a template version, preview report with state and wave filters, start, pause, resume, cancel, rollback) and route `change-sets` (create from pasted or built ops, preview, apply, then "start a rollout" per new version); `upgrades` links to rollouts; `e2e/admin/rollouts.spec.ts`, `e2e/admin/change-sets.spec.ts` | `rollouts.list`, `rollouts.get`, `rollouts.create`, `rollouts.targets`, `rollouts.start`, pause, resume, cancel, `rollouts.rollback`; `changeSets.create`, `changeSets.preview`, `changeSets.apply` |
| T11F | T11FS10 (part) | Admin: section "Data lifecycle" on the tenant page (retention, pending deletion with its date, operations with progress, export button and link, certificate of a deleted tenant, archived months with links for `tenants.write`); a section on `/operations` for operations and archive runs; components in `packages/blocks-staff`; `e2e/admin/lifecycle.spec.ts` | the eleven staff procedures of design 4.6 (part 11, T11FS09), among them `lifecycle.retention`, `lifecycle.setRetention`, `lifecycle.exportLink`, `tenants.export`, `tenants.delete` |
| T12C | T12CS11 | `orgUnit` input and display widgets in `packages/blocks`: searchable select over the units (archived hidden), the unit's name; work without the key | `org.unitsList` |
| T12C | T12CS12 | Builder with feature key `access.rules` (added with the screens, starting off): role editor scope picker of design 4.5 writing conditions and `via` entries; advanced condition editor accepting the role variables; field editor offering `orgUnit` and its default | `builder.draftApply`, `org.unitsList` |
| T12C | T12CS13, T12CS17 | `e2e/access-scopes.spec.ts` (a branch manager sees their branch's deals and not another's; a contact through its account) and the accessibility scan of the role editor and widgets | records list through the scoped roles |
| T12C | T12CS08 (as built) | Admin: the tenant view's plan tab shows `roles.perUser` with its default (200) and lets staff raise it; `access.rules` is added already (starting off), so the builder screens above only need the key enforced in the client | `overrides.setLimit` (key `roles.perUser`), the plan/limits read |
| T12D | T12DS09 | Builder with feature key `access.tags` (added with the screens, starting off): tags in the field editor, tag rules in the role editor, named actions (the `export` switch) per type; `exceeds_own_rights` shown at the role it concerns | `builder.draftApply`, draft issues |
| T12D | T12DS10, T12DS11 | Client `settings/access-explain` opened from a member ("Check access") and a record's menu ("Who can see this?"): per role and in total actions, readable conditions with whether each holds, branches, variable sizes, hidden fields with reason, refusals; three states for `holds` and `record.visible` (yes, no, "depends on something you cannot see" for `null`), and the and/or/not layout of a condition built from `path` (T12DS08); `e2e/access-explain.spec.ts` and the accessibility scan | `access.explain` |
| T12E | T12ES15 | Client `settings/company-sign-on` (design 4.5): domains with verification, OIDC and SAML connections, SCIM tokens, directory group mapping, `sso_required` with the count of sessions it would end, break-glass user | `signin.ssoList` and the connection procedures, `signin.domainAdd`, `signin.domainCheck`, `signin.scimTokens`, `scimTokenCreate`, `signin.directoryGroups`, `directoryMapGet`, `directoryMapSet`, `signin.policySet` (dry run) |
| T12E | T12ES16 | "Sign in with <name>" buttons on the tenant's sign-in page (active connections of the host's tenant only) and the page `sso-confirm`; `e2e/sso.spec.ts` (OIDC and SAML sign-in against the stand-in, confirm step, a directory replay adding and removing a member) | `GET /api/signin/options`, the SSO start, callback, ACS and confirm routes |
| T12E | T12ES18 | Accessibility scan and whole browser suite with the screens above | as above |
| T12E | T12ES17 | The page `sso-confirm` says that the code went to the address of the person's existing account, which can differ from the one at the company's provider | `POST /api/sso/confirm` |
| T12E | merge of main | The page after a provider's answer: today raw JSON for 403 `NETWORK_NOT_ALLOWED` and for the 503 answers (`SERVICE_UNAVAILABLE`, `TENANT_MOVING`), as at the hand-off | `GET /api/sso/oidc/callback/<connection id>`, `POST /api/sso/saml/acs` |
| T12E | merge of main and its reviews | `company-sign-on` shows `exceeds_own_rights` at `roleIds.<role id>`: for `signin.scimTokenCreate` also for a role somebody holds and not only one the map gives, and for `signin.directoryMapSet` also for a role somebody holds when the map gets its first role | `signin.ssoSave`, `signin.directoryMapSet`, `signin.scimTokenCreate` |
| T12E | review of the merged tree | `company-sign-on`: an OIDC connection shows its redirect address only once it is saved, so the screen saves a draft first | `signin.ssoSave`, `signin.ssoList` (`callbackUrls`) |
| T12E | T12ES05 to T12ES13 | The texts: each refusal code on `/login?error=` (`packages/server/src/sso/refusal.ts`, `method_not_allowed`, `policy_changed`, `sso_error`), `sso_not_allowed` on the account page, `sso_required` on the sign-in page and the workspace picker; in `company-sign-on` the `VALIDATION` codes and the fresh sign-in of domains and connections, the callback, metadata and SCIM addresses to copy, the warning that changing the identity provider unlinks everybody, map entries whose group was deleted; `sso` among the accepted methods of the policy settings; on the members screen who is directory-managed and the refusal `directory_managed` | `GET /api/signin/options`, `GET /api/sso/start`, `signin.domainAdd`, `signin.domainRemove`, `signin.ssoList`, `signin.ssoSave`, `signin.ssoRemove`, `signin.policyGet`, `signin.directoryMapGet`, `members.list` |
| T12F | T12FS04 | Client `settings/network`: the allowed address list, the address the admin is using now, the warning before saving, linked from the sign-in settings; accessibility scan; `e2e/network.spec.ts` (`would_lock_out` refusal) | `signin.networkGet`, `signin.networkSet` |
| T12G | T12GS10 | Client `settings/audit-log` with filters, paging and export; `e2e/audit-log.spec.ts` | `audit.list`, `audit.export` |
| T12G | T12GS13 | Accessibility scan and whole browser suite with the screens above | as above |
| T12H | T12HS09 (part) | Admin: waiting states of the one-off upgrade screens (a link to the rollout), the Operations warning while `OPS_*` URLs are set on the admin web project (design 2.29); `e2e/admin/reach.spec.ts`. (The two grant links of Q12.95 stay in T12H, because removing `tenantConfig.*` and `audit.list` would otherwise break the existing tabs.) | rollouts procedures of T11E, admin health of the deployment settings |
| T12I | T12IS12 | Client `settings/privacy` (requests, export of a person, erasing a member) and the two record menu entries (erase record, export person); `settings/retention` (values, lengthen with fresh sign-in, note that shortening is asked of staff); admin "Verify audit chain" button on the tenant page; `e2e/privacy.spec.ts` | `privacy.requests`, `privacy.exportPerson`, `privacy.download`, `privacy.eraseRecord`, `privacy.eraseMember`, `retention.get`, `retention.lengthen`; admin `audit.verify` |
| T12I | T12IS13 | Accessibility scan and whole browser suite with the screens above | as above |
| T13B | T13BS05 (part) | Chat block `parts/ProposalCard.tsx`: action, record type, record chip, each field's label and proposed value (current value beside it for an update, via `useRecord`), workflow name, state, "Confirm" and "Dismiss", failed and expired states; `e2e/ai-actions.spec.ts` (create a contact, update with old and new values, dismissed stays dismissed after reload, workflow start shows its run); the card in the `e2e/a11y` scans. The `proposal` part also gives `expiresAt`, `workflowName`, `runId`, `code` and `begun`; texts `records:chat.proposal.*`, and `proposalErrorKey` for a failed confirm or dismiss; a card with `begun` or `confirmed` cannot be dismissed; a `begun` one can be confirmed again; the chat block must first ask through `converse` (row T13D) | `ai.converse`, `ai.actions`, `ai.actionConfirm`, `ai.actionDismiss`, `useRecord`; `AskRunner.confirm`, `AskRunner.dismiss` |
| T13D | T13DS08 (part) | Chat block: conversation list (a select on narrow screens), "New conversation", delete with confirmation, closed and withheld states (`records:chat.history.*`), the parts `RecordChip` (`useLabels`), `PartTable` (`useRecord`, "not available"), `PartChart` (`useTotals`, chart renderer) rendered through `markup.ts`; `e2e/ai-history.spec.ts`, `e2e/ai-rendering.spec.ts` (cases 5, 6); the block in the `e2e/a11y` scans | `ai.converse`, `ai.conversationList`, `ai.conversationGet`, `ai.conversationRemove` |
| T13E | T13ES04 (part), T13ES05 (part), T13ES07 (part) | Builder `assist/AssistPanel.tsx` and `validate.ts`: description box, focus choice (page, data, workflow, any; open page as `pageId`), summary, issues, the proposed document read-only in the preview, "Apply" (only when every proposed block's settings pass) and "Discard"; the same panel for staff templates; `e2e/ai-builder.spec.ts`, `e2e/admin/template-assist.spec.ts`, both panels in the `e2e/a11y` scans | `aiBuilder.propose` through `DraftSource.propose`; admin `templates.aiPropose`; `builder.draftGet` |
| T13F | T13FS03 | The AI step's form in the workflow editor: instruction (template editor with formula help), output kind, options or maximum length, `saveAs`; only with `workflows.ai`; catalog keys `workflowEditor:steps.ai.*`; browser test that builds and publishes a workflow with the step and sees its run's output; the form in the `e2e/a11y` scans | builder draft source, `workflows.check`, `workflows.runGet` |
| T14E | old T14ES10 | (Built on 25 December 2026 by TUI06, TUI06S05, with the reservations: the currency rule is not built (no field has such a rule); the converted amount stands beside a shown value, not beside the input being typed.) Money input: currency rule and currency select; the converted amount beside a foreign value in the input and the detail block (`money:converted`, `money:staleRate`) | `useMoney` → `money.context`, `money.rates.table` |
| T14E | old T14ES11 | (Built on 25 December 2026 by TUI06, TUI06S06a.) `convertMoney` setting in `figure`, `chart`, `board` and `list` (where it totals money); `docs/BLOCKS.md` | `useTotals` with `convert`, `money.rates.table` |
| T14E | old T14ES12 | (Built on 25 December 2026 by TUI06, TUI06S02a and TUI06S03, at `/settings/legal-entities` (D7), browser test `e2e/money-settings.spec.ts`; no menu entry.) Client `/settings/company` (legal entities, the default entity), lazy, menu entry with the feature and `customize`; `e2e/money-company.spec.ts`; accessibility scan | `money.context`, `money.entities.*` |
| T14E | old T14ES13 | (Built on 25 December 2026 by TUI06, TUI06S04 and TUI06S06b (`e2e/money-settings.spec.ts`); no menu entry.) Client `/settings/currencies` (enable currencies, enter manual rates), lazy, menu entry; `e2e/money-currencies.spec.ts` (enable a currency, enter a rate, a figure with `convertMoney`, a converted amount in a form); accessibility scan | `money.currencies.*`, `money.rates.list`, `money.rates.*` (manual rates), `money.rates.table` |
| T14F | T14FS03 (part) | `legalEntity` input and value widgets, the list block's `FilterEditor.tsx` and group labels for the type, the money input taking the base currency of the entity chosen in the form's first `legalEntity` field | `money.context`, `useMoney` |
| T14F | T14FS04 (part) | Schema editor offers the `legalEntity` type in `FieldForm.tsx` and `model.ts` only with `money.entities` | `builder.draftApply` |
| T14F | T14FS05 | `e2e/money-entity-field.spec.ts` (add the field, a record on a second entity, the money currency follows, filter and group) | as above |
| T14N | T14NS03 | Client `/settings/numbering` (counters per record type and field, sample of the next number, raise with confirmation), lazy, menu entry with the feature and `customize`; T07D's pattern editor lists the three tokens with `money.numbering` and shows a sample with the default entity | `money.numbering.list`, `money.numbering.setNext`, `money.context` |
| T14N | T14NS04 | `e2e/money-numbering.spec.ts` (two entities with fiscal years from July, raise a counter, the next record's number); the page in the `e2e/a11y` scans | as above |
| T15K | T15KS07, T15KS08 | Client `/settings/tax`, lazy, menu with the feature and `customize`: codes with the current rate, rate history, starter set per country, registrations per entity, a VAT-number check box; namespace `tax`; `e2e/finance-tax.spec.ts` (install the Swedish set, change a rate from a date, add a registration, check a fixture number valid and one unavailable); accessibility scan | the `finance.tax.*` procedures of design 4 (codes, rates, starter sets, registrations, VAT-number check) |
| T15D | T15DS11, T15DS12 | Client `/settings/periods`, lazy, menu with the feature and `customize`: periods with lock and reopen with a reason; namespace `finance`; `e2e/finance-periods.spec.ts`; accessibility scan | `finance.periods.list` and the lock and reopen procedures of `finance.periods` |
| T15I | T15IS10 (part) | Client `/settings/invoicing` (per entity: payment terms, accounts, OCR, own Peppol id, print and e-mail pages, footer), route, menu line | `invoicing.settings.get`, `invoicing.settings.set` |
| T15I | T15IS12 (part), T15IS13 | Blocks `invoicing.lines`, `invoicing.summary`, `invoicing.payments` (design 4.6), registered with feature `invoicing.core`, lazy, `docs/BLOCKS.md` | the `invoicing` hook → `invoicing.documents.calculate`, `invoicing.documents.post`, `invoicing.documents.credit`, `invoicing.payments.*`, `finance.tax.codes.list` |
| T15I | T15IS14 (part) | Template `invoicing_pages.json` (pages behind `invoicing.core`) and the navigation section | records procedures, the `invoicing` hook |
| T15I | T15IS16 | `e2e/invoicing.spec.ts` (a product, a draft with three lines and two rates, post, the number, a payment, a credit note, a reverse-charge invoice to a fixture German VAT number); the pages in the accessibility scans | as above |
| T15S | T15SS08 (part), T15SS09 | Block `invoicing.delivery` (files, render state, deliveries, send by e-mail or Peppol), registered, lazy, `docs/BLOCKS.md`, its node on the "Invoice" page; the Peppol section of the invoicing settings page | `invoicing.documents.files`, `invoicing.documents.render`, `invoicing.documents.send`, `invoicing.peppol.senders.list`, `.register`, `invoicing.peppol.lookup` |
| T15S | T15SS11 | `e2e/invoicing-send.spec.ts` (post, see both files, download the PDF, send by e-mail to the stand-in, register a fixture sender, send by Peppol, see delivered); the block in the accessibility scans | as above |
| T15W | T15WS02, T15WS04 | Workflow editor form of the step `invoicing.post`; `e2e/invoicing-workflow.spec.ts` (switch on the approval workflow, request approval, approve as Finance, the invoice is posted) | builder draft source, `workflows.check`, `approvals.decide` |
| T15Q | T15QS02, T15QS03 | "Create invoice" on T10D's quote page (itself deferred), behind `invoicing.core`, opening the new draft; `e2e/invoicing-quote.spec.ts` (a quote with two lines becomes a draft invoice) | `invoicing.documents.fromQuote` |
| T16C | T16CS14 (part), T16CS15 | Blocks `inventory.lines` and `inventory.summary` (design 4.7), registered with feature `inventory.core`, lazy, `docs/BLOCKS.md` | the `inventory` hook → `inventory.moves.preview`, `inventory.moves.post`, `inventory.moves.reverse`, `inventory.moves.fillCount`, `inventory.warehouses.list` |
| T16C | T16CS16 | Client `/settings/inventory` (warehouses, reorder settings; design 4.7) with a menu line | `inventory.warehouses.list`, `inventory.warehouse.save`, `inventory.reorder.sync` |
| T16C | T16CS17 (part) | Template `inventory_pages.json`, the navigation section, the Product page's stock node | records procedures, the `inventory` hook |
| T16C | T16CS19 | `e2e/inventory.spec.ts` (warehouse, receipt, transfer, issue refused below zero, count filled and posted, reversal; a `warehouse` user sees only its unit and no cost); accessibility scans | as above |
| T16I | T16IS05, T16IS07 | Section per legal entity on `/settings/inventory`: "Take goods out of stock when an invoice is posted" (off, as a draft, posted) and the default warehouse; `e2e/inventory-invoice.spec.ts` | `inventory.settings.get`, `inventory.settings.set` |
| T16W | T16WS01 (part) | Workflow editor form of the step `inventory.post` (design 4.9), lazily loaded | builder draft source, `workflows.check` |
| T17O | T17OS12 (part), T17OS13 | Blocks `purchasing.lines` and `purchasing.summary` for orders and receipts (design 4.5), feature `purchasing.orders`, lazy, `docs/BLOCKS.md` | the `purchasing` hook → `purchasing.orders.calculate`, `purchasing.orders.place`, close, cancel, the receipt procedures |
| T17O | T17OS14 (part) | Template `purchasing_pages.json` (six pages of design 4.6), navigation "Purchasing", the Product page's node of open order lines | records procedures, the `purchasing` hook |
| T17O | T17OS18 | `e2e/purchasing.spec.ts` (supplier marked, order drafted and placed, two receipts with the second refused beyond what is open, a receipt reversed, the order closed; a `viewer` cannot place); accessibility scans | as above |
| T17I | T17IS15 (part) | `invoice` variant of `purchasing.lines` and `purchasing.summary` (feature `purchasing.invoices`), block `purchasing.payments`, `docs/BLOCKS.md` | the `purchasing` hook → `purchasing.invoices.calculate`, `.post`, `.credit`, `.release`, `purchasing.payments.*` |
| T17I | T17IS16 | Client `/settings/purchasing` with a menu line: settings per entity, the purchase kinds of tax codes, the starter button | `purchasing.settings.get`, `purchasing.settings.set` |
| T17I | T17IS19 (part) | Template pages "Supplier invoices", "Supplier invoice", "To pay" and the invoice button on the order page | records procedures, the `purchasing` hook |
| T17I | T17IS21 | `e2e/purchasing-invoices.spec.ts` (invoice from a received order posted; above the order's price posted, blocked, payment refused, released, paid; a credit note); accessibility scans | as above |
| T17S | T17SS06 (part), T17SS07 | Block `purchasing.suggestions` and the template page "Reorder suggestions", `docs/BLOCKS.md`; `e2e/purchasing-stock.spec.ts` (a receipt raises the stock level, its reversal lowers it, a suggestion becomes a draft order); accessibility scan | `purchasing.suggestions.list` and the suggestion-to-order procedure through the `purchasing` hook |
| T17W | T17WS01 (part) | Workflow editor form of the step `purchasing.post` (target: trigger or variable) | builder draft source, `workflows.check` |
| T17E | T17ES04 (part) | "Send" button with a recipient field in the `purchasing.summary` block (itself deferred with T17O) | `purchasing.send` through the purchasing hook |
| T18L | T18LS12 (part) | Client `/settings/ledger` (account roles, accounts of an allowed kind, `autopost_from`; chart install), route and menu line | `ledger.settings.get`, `ledger.settings.set`, `ledger.chart.starters`, `ledger.chart.install` |
| T18L | T18LS15 (part), T18LS16 | Blocks `ledger.lines` and `ledger.summary` (design 4.2), feature `ledger.core`, lazy, `docs/BLOCKS.md` | the `ledger` hook → `ledger.entries.check`, `ledger.entries.post`, `ledger.entries.reverse`, `ledger.settings.get` |
| T18L | T18LS17 (part) | Template `ledger_pages.json` and the navigation section "Accounting" | records procedures, the `ledger` hook |
| T18L | T18LS19 | `e2e/ledger.spec.ts` (install the Swedish chart, map roles, an entry of three lines with its difference, post, its number, reverse); accessibility scans | as above |
| T18A | T18AS10 (part), T18AS11 (part) | Block `ledger.postingState` on the "Invoice" page; page "Unposted documents" with block `ledger.postings` (feature `ledger.autopost`, lazy, `docs/BLOCKS.md`); "Tax accounts" section on the ledger settings page | `ledger.postings.list`, `ledger.postNow`, `ledger.taxAccounts.list` and its save, through the `ledger` hook |
| T18A | T18AS13 | `e2e/ledger-autopost.spec.ts` (an invoice posted and its entry; a payment; an unmapped role fails, mapped, retried); accessibility scans | as above |
| T18R | T18RS08 (part), T18RS09, T18RS10 | Blocks `ledger.trialBalance` (with its period bar), `ledger.balanceSheet`, `ledger.incomeStatement`, `ledger.accountStatement`: settings of design 4.4, entity and period bar, accessible tables, `docs/BLOCKS.md` | the `ledger` hook → `ledger.reports.periods`, `ledger.trialBalance`, `ledger.reports.balanceSheet`, `ledger.incomeStatement`, `ledger.accountStatement`, journal |
| T18R | T18RS11, T18RS12 | Template pages "Trial balance", "Balance sheet", "Income statement", "Journal report" in "Accounting", `ledger.accountStatement` on the "Account" page; `e2e/ledger-reports.spec.ts` (each page, a period change, a comparison, an account statement); accessibility scans | as above |
| T18V | T18VS06 (part), T18VS07, T18VS08 | Blocks `ledger.vatReport` (codes, boxes, the check) and `ledger.ecSales` with entity and period bar (months and quarters), lazy, `docs/BLOCKS.md`; template page "VAT report" in "Accounting"; `e2e/ledger-vat.spec.ts` (the page for a quarter of the seed); accessibility scans | `ledger.vat.report`, `ledger.vat.ecSales` through the `ledger` hook |
| T18S | T18SS07 (part), T18SS08 | Client `/settings/sie`, route and menu line: export a fiscal year, the exports with download, import with a preview step; `e2e/ledger-sie.spec.ts` (export, download, preview, import into a second entity); accessibility scans | `ledger.sie.export`, `ledger.sie.exports`, `ledger.sie.download`, `ledger.sie.preview`, `ledger.sie.import` |
| T18W | T18WS02 | Workflow editor form `packages/builder/src/workflows/steps/ledger-post.tsx` (target choice) with catalog keys | builder draft source, `workflows.check` |
| T19B | T19BS11 | Admin script screens (design 4.2): Scripts, Script, Version (editor with line numbers and diagnostics, Save, Submit, Withdraw, Test run with its result, review view with diff, role, connections with hosts, limits, Approve, Reject, the step-up dialog), Flagged publishes, the tenant page's Scripts tab; routes in `apps/admin/src/routes/scripts/`; `e2e/admin/scripts.spec.ts`; accessibility scan | admin `scripts.list`, `scripts.read`, `scripts.write`, `scripts.submit`, `scripts.withdraw`, `scripts.approve`, `scripts.reject`, `scripts.publish`, `scripts.kill`, `scripts.revive`, `scripts.flagged`, `scripts.operation`, `scripts.policyGet`, `scripts.policySet` |
| T19C | T19CS06 | Workflow editor form `steps/script.tsx`: script picker, formula inputs, outputs; catalog keys in `workflowEditor` | `scripts.installed`, `workflows.check` |
| T19C | T19CS07 (part) | The data source editor offers the kind `script` when `scripts.core` is on | `scripts.installed`, `dataSources.rows` (preview) |
| T19C | T19CS11 (part) | Client `/settings/scripts` (feature `scripts.core`, grant `manageMembers`, settings menu line): installed scripts with purpose, role, outside hosts, version, how approved, published, stopped; runs with filters by script and status; run drawer with times, counts, hosts, error and logs; staff usage view lists the four script meters | `scripts.installed`, `scripts.runs`, `scripts.runGet`; admin `usage.daily` |
| T19C | T19CS13 (part) | `e2e/scripts.spec.ts`: the end-to-end flow of Q19.55 in the browser (staff screens, workflow editor with the script step, a button click, the Scripts page with the run and logs, kill and the catalog text of `script_killed`) | as above, with T19B's admin procedures |
| T19S | T19SS01 to T19SS04 | Host hook (`useHostQuery`, `useHostMutation`) and runtime prop; console document storage and `console.*` procedures with permission `console.layout`; validation `consoleIssues`; `CONSOLE_BLOCKS` and `consoleVisibleBlocks` with the import rule (the foundation of the console screens) | admin `console.get`, `draftGet`, `draftApply`, `draftDiscard`, `publish`, `versions`, `rollback` |
| T19S | T19SS05, T19SS06 | The console app (`apps/admin/src/console/`: host calls, runtime API, routes `/p/$pageId` and `/`, preview mode, legacy redirects) and the default layout of every console block | the staff contract's procedures through the host hook; `console.get` |
| T19S | T19SS07 to T19SS11 | Every admin screen converted to a staff block `console.<screen>` (tenants and tenant tabs, templates, rollouts, billing, operations, integrations, staff, scripts) | the staff procedures each screen calls today |
| T19S | T19SS12, T19SS13 | Console editor `/console/edit` with the console `DraftSource` and preview, the profiles panel per staff role (home page, order); the `console-routes` check and the final router | `console.*`, `staffRoles.list` |
| T19S | T19SS14 | `e2e/admin/console-layout.spec.ts` (a support profile with its own home page and navigation, redirects, rollback, preview read-only) and the accessibility scans | as above |
| T19W | T19WS01, T19WS02 | Client app as an entry (`mountClientApp`, `RegistryProvider`); `blocks-staff/workspace` entry and the first workspace block `staffws.note` | none new |
| T19W | T19WS03, T19WS04 | Server side of the workspace host: `createApp` option `workspace`, host alias stages, sign-in and sessions on the workspace host (tenancy §6.1, §4.4) | the sign-in routes on the workspace host |
| T19W | T19WS05, T19WS06 | `apps/workspace` (build, dev script, stack and browser set-up) and the bundle boundary check (`check:markers`, dependency rules) | the client API on the workspace host |
| T19W | T19WS07 | `e2e/workspace/workspace.spec.ts` (sign in at the workspace host, place `staffws.note`, publish; the client app shows an unknown-block placeholder) and K1 case 11 | as above |
| T20A | T20AS11 | Portal app screens `apps/portal/{vite.config.ts,index.html,src/**}`: sign-in with email then code (with "Stay signed in"), home, profile, not found, "portal unavailable"; shell; theme from the bootstrap; namespace `portal`; markers check and dependency rule over `apps/portal/dist`; `bundle:report --app portal` (KP5, gzipped shell at most 250 kB) | `portal.signin.code` (start and verify routes), `portal.signout`, `portal.me`, `portal.profileSet` |
| T20A | T20AS12 | Client `/settings/portal` (design 4.8 without roles) with a settings-menu link shown with feature `portal` and `manageMembers`: switch the portal on, invite, disable portal users | `portalSettings.get`, `portalSettings.set`, `portalUsers.list`, `portalUsers.invite`, `portalUsers.update` |
| T20A | T20AS13 | `e2e/portal/signin.spec.ts` (code from the fake inbox, home text, sign out, wrong code, "Stay signed in"), `e2e/portal/manage.spec.ts` (switch on, invite, disable, the portal user is signed out), `e2e/a11y/portal.spec.ts` | as above |
| T20B | T20BS06 (part) | Portal role chips for portal users on the client's portal settings page | `portalUsers.invite`, `portalUsers.update` (`roleIds`) |
| T20B | T20BS08 (part), T20BS09 | Portal app draws pages: `apps/portal/src/registry.ts` (blocks whose audiences include `portal`), `runtime-api.ts` (`me.get` from `portal.me`, `records.*` and file procedures to `portal.*`, others `NOT_FOUND`), `AppRuntime` on `/p/$pageId`, home redirect, navigation in the shell, "nothing shared" text | `portal.config`, `portal.me`, `portal.records.list` and the other `portal.records.*`, `portal.files.info`, `portal.files.download` |
| T20B | T20BS10 | Builder with feature `portal`: "Audience" choice when a role is created (read-only afterwards), no grants section for a portal role, the scope "The portal user's own record", portal roles marked in the role pickers of pages, navigation items and block nodes, notes in the page and navigation editors | `builder.draftApply` (refusals `portal_role_grant`, `audience_changed`) |
| T20B | T20BS11 | `e2e/portal/data.spec.ts` (two portal users see only their own invoices, a ticket a member then sees, never a members-only page), `e2e/builder-portal-roles.spec.ts`, the portal pages in `e2e/a11y/portal.spec.ts` | as above |
| T20B | T20BS01, T20BS03, T20BS06a | Texts for `portal_role`, `not_portal_role`, `portal_role_grant`, `audience_changed` and `exceeds_own_rights` of portal users where they are shown (also `out_of_range` at portal roles); a choice of audience in the role editor, and portal roles left out of the role lists and pickers for members; the role dialog of the members page leaves out a portal role a member has through a raw row | `portalUsers.invite`, `portalUsers.update`, `members.setRoles`, `members.invite`, `builder.draftApply`, `builder.publish`, `config.resolved` (`roles[].audience`) |
| T20B | T20BS05c | Portal forms to create and change a record and to remove one, the conflict answer, a text for `402 QUOTA_EXCEEDED` without numbers; the files of a record with a download link and the states "being checked" and "blocked" | `portal.records.create`, `.update`, `.remove`, `portal.files.info`, `portal.files.download` |
| T20B | T20BS05b | Computed values shown while someone types come from the server, because `formulas.plans` has no portal form | `portal.records.computed` |
| T20B | T20BS09b | Warning in the field editor when the field's type is read by a portal role ("customers see this field unless the role hides it"), and in the role editor when a portal role may write a unique field | `builder.draftGet`, `builder.draftApply` |
| T20B | T20BS01 | The page and view editors tell that views need a portal role for the portal and then hide from members whose role is not named | `builder.draftApply` |
| T20B | T20BS08 | KP5: the size of the portal's shell with `bundle:report -- --app portal` and the marker check, measured with the portal app's screens | none (`pnpm bundle:report`, `pnpm check:markers`) |
| T20C | T20CS03 | Portal app answers limits: retries of a refused read after `retryAfterSeconds` (twice at most) in `apps/portal/src/api.ts`, `portal:limits.rateWrite` on a write, `portal:limits.rateSignIn` on the sign-in page; `limits:quota.portal.users` on the client's portal settings page on `QUOTA_EXCEEDED`; a case in `e2e/portal/signin.spec.ts` with a stubbed `429`; the text for `CODE_INVALID` on the sign-in page says that the code is wrong **or could not be checked just now, try it again**: at the tenant's database cap a right code gets this answer, is not used up and works again | every `portal.*` procedure (answers `RATE_LIMITED`, `TENANT_BUSY`), `portalUsers.invite` (`QUOTA_EXCEEDED`) |
| T20D | T20DS05 | Portal link page `/l/$token` → `/l` (token in `sessionStorage`, header `x-portal-link`), draws the link's page for the record through `AppRuntime` without navigation and person menu; "This link has ended" | `portal.linkOpen`, `portal.records.*` with `x-portal-link` |
| T20D | T20DS06 | Client `/settings/portal/links` (feature `portal.links`, design 4.8): list, new link, address shown once with a copy button, revoke; a link from the portal settings page | `portalLinks.list`, `portalLinks.create`, `portalLinks.revoke` |
| T20D | T20DS07 | `e2e/portal/links.spec.ts` and the two pages in `e2e/a11y/portal.spec.ts` | as above |
| T20E | T20ES04, T20ES05 | Client `settings/portal-domain` (counterpart of `settings/domain`: the DNS record to create, state, failing since, expiry), linked from the portal settings page; `e2e/portal/domain.spec.ts` with the hosting mock; the page in `e2e/a11y/portal.spec.ts` | `portalDomains.list`, `portalDomains.request`, `portalDomains.verify`, `portalDomains.remove` |
| Chain F repairs 17 | C-3 | Client portal users page: "Let them ask for a code again" on one portal user, beside "End sessions"; says when it was used 3 times in the hour (`rate_limited`) | `portalUsers.resetSignIn` |
| T21A | T21AS08 | `ChangesView` (two groups "Needs attention" and "Waiting to be sent"; per item type, record label, time, changed fields; conflicts with both values and "Keep mine" / "Take theirs", then "Send"; refused and old items with reason, "Send again", "Discard") and `OfflineStatus` (four states, `aria-live`); namespace `offlineQueue` | the offline queue of `@erp/runtime` (`pending()`, resolve, send, discard); `records.create`, `records.update`, `records.remove` on replay |
| T21B | T21BS05 | Client `/settings/offline` (settings-menu line for `customize`): consent text before the switch, the window, the roles, the working sets (type, scope, max rows), the devices with revoke; `e2e/offline-settings.spec.ts`; the page in `e2e/a11y` | `offline.settingsGet`, `offline.settingsSet`, `offline.workingSetSet`, `offline.workingSetRemove`, `offline.devicesAll`, `offline.deviceRevoke` |
| T21C | T21CS09 (part) | Offline banner ("Offline, data as of <checkedAt>") on an offline start; the no-connection page `views/offline/no-connection.tsx`. The banner is required by permissions §5.6 before offline use can be switched on for users: until it exists the app offers no enrolment (`enrollDevice` has no caller) | `device.open`, `offline.check` |
| T21C | T21CS12a | `OfflineStatus` and the banner in `views/shell.tsx`; route `/offline` mounting `ChangesView` with the configuration's types and the device's labels, one notice on start linking there; device page `settings/offline-device` (what is kept and how long, turn on, turn off with wipe, "Update now", size, persisted storage, the user's devices with revoke) with a user-menu line; namespace `offline`; the three pages in `e2e/a11y`; the conflict resolved on the changes page in `e2e/pwa/offline-work.spec.ts`. No enrolment path exists until this device page lands, and it may land only with the offline banner of the row above (permissions §5.6) and once finding T21C-F2 of `autobuild/FINDINGS.md` (a tagged field in the queue) is closed | `offline.policy`, `offline.enroll`, `offline.devices`, `offline.deviceRevoke`, `offline.check`; the runtime queue |
| T21C | T21CS10a | The dialog that asks before a sign-out loses unsent changes: their number, "sign out" and "stay". It replaces `window.confirm`, through `setAskSignOut` in `apps/client/src/offline.ts` | `offline.deviceRevoke` (called by `signOut`) |
| TS9B | TS9BS13 (part) | `TotalsNote.tsx` ("As of {time}" when `computedAt` is more than 60 seconds old; the advice with `role="note"`) used by `figure` and `chart`; the eight catalog texts `blocks:totals.*` | `useTotals` (`computedAt`, `advice`) → `records.totals` |
| TS9B | TS9BS14 (part) | Admin: section "Pre-computed totals" on the tenant page with its actions and a create form | admin `totalsRollups.tenant`, `.create`, `.rebuild`, `.setEnabled` |
| TS9B | TS9BS16 (part) | `e2e/totals/stored-totals.spec.ts` (design section 9) | as above |
| TS9C | TS9CS03 (part) | `TotalsNote` in the four report screen blocks (`report.table`, `report.pivot`, `report.chart`, `report.compare`; themselves deferred with T10B) | `records.totals` (`computedAt`, `advice`) |
| TS9C | TS9CS05 (part) | Admin: section "Reporting copy" on the Operations page | admin `reporting.status` |
| TS9C | TS9CS06 (part) | `e2e/totals/report-stored.spec.ts`: a report page from stored totals equals the live one; preview as a role with a non-reducible rule shows the note; an export says "Data as of" | `records.totals`, `reports.export` |
| TS10S | the page (Q33.25; was TS10SS04), built by TUI20 | Admin route `/record-type-moves` with menu item "Large record types": list with a state filter, progress, live count and its age, last error in plain words, "Move now" confirmation, cancel, settings form; rows on the tenant page; `e2e/admin/record-type-moves.spec.ts`, `e2e/a11y/record-type-moves.spec.ts`; buttons "Move now", "Cancel" and "Retry" only in the states that allow them and only with `recordTypeMoves.manage`, each asking once; a waiting cancel (`cancelRequestedAt`) is shown, and "Move now" and "Retry" are then not offered; in `failed` the time of the last retry (`retryRequestedAt`) is shown; the row is read again after any error; on the tenant page a `requested` row without an error says that it waits when `recordStorage.tenant` is not `split`; the window's length after a move; the form "Prepare a move" (a type id) on the tenant page; the note "A confirmed move starts within about 10 minutes"; the settings for `manage` only, quiet hours in UTC, with the word "never" when start and end are the same; no number of tables from `tablesInDatabase`; catalog text for all six error codes (`value_not_castable`, `check_failed`, `index_failed`, `table_cap`, `too_small`, `unknown_type`) and one for any other code | admin `recordTypeMoves.list`, `prepare`, `confirm`, `cancel`, `retry`, `recordTypeMoves.settings`, `recordTypeMoves.settingsSet` |
| TS10B | TS10BS04 (part) | Form, list, board and inline-edit blocks show `blocks:records.typeMoving` on `RECORD_TYPE_MOVING` and keep the input | records create, update, remove (503 `RECORD_TYPE_MOVING`) |
| TS10B | TS10BS13 (part) | `e2e/record-type-moving.spec.ts` (message in the window, input kept); admin: the placement column in the tenant page's "Record storage" section with a link to `/record-type-moves`, and the counts of flagged, ready, failed and moved types on the Operations page | admin `recordTypeMoves.list` and the staff status procedures |
| TS6B | TS6BS09 | Admin `/databases` with the columns and edit form of design 2.13, a menu entry; `e2e/admin/databases.spec.ts` (list, stop accepting new tenants, refused disable while tenants exist); the page in the accessibility scan | admin `databases.list`, `databases.update` |
| TS6D | TS6DS11 | Shell banner in `packages/runtime` (texts of design 2.22): calls `hosting.notice` at load, every 10 minutes and after any `TENANT_MOVING`; `e2e/hosting-move.spec.ts` (banner before, a save refused during the window with the reason, saving works after the switch); the banner in `e2e/a11y` | `hosting.notice` |
| TS6D | TS6DS13 | Admin `/databases/moves` and the tenant page's "Move to another database" action; `e2e/admin/moves.spec.ts`; the pages in `e2e/a11y` | admin `moves.list`, `moves.schedule`, `moves.reschedule`, `moves.cancel` |
| TS6E | TS6ES07 | Admin `/databases/restores`: list, request form, report with counts and id lists, copy-back form; `e2e/admin/restores.spec.ts`; the page in `e2e/a11y` | admin `restores.list`, `restores.get`, `restores.request`, `restores.copyBack` |
| TS7B | TS7BS06 (part) | Radio group of regions on the signup page when two regions or more are open; its `e2e/a11y` scan | `signup.regions`, `signup.start` (`region`) |
| TF14 | TF14S08 (part) | `LanguageMenu` (each language under its own name, a note beside a machine-translated one) on the login, picker and signup pages; client `/settings/locale` (my language, format locale, time zone, with samples) and `/settings/languages` (default, offered, format locale, digits, time zone) with user-menu entries; the admin app starting in the staff member's stored language with `LanguageMenu` in its shell and login page | `GET /api/languages`, `branding.get`, `me.get` (`locale`), `languages.setMine`, `languages.settingsGet`, `languages.settingsSet` |
| TF14 | TF14S09 (part), TF14S10 | Formats sweep of screen code: `fields/format.ts`, the blocks, field widgets, the calendar of `packages/ui` (names, first weekday, direction), digit input (Arabic-Indic and Persian), the builder and the apps through `useLocale()`; then `locale-use` in `tools/checks/index.json` | none (client formatting through `createFormats`) |
| TF14 | TF14S11 (part), TF14S12 (part) | Builder section `translations` (feature `languages.editor`): grid editing a target language beside a source language, read-only rows without grant, missing-label counts in the section and the publish dialog, export and import of rows as JSON and CSV; `LocalizedTextEditor` showing the default language first | builder draft source (`update` batches of at most 200), `DraftSource.languages` |
| TF14 | TF14S13 | Admin `/languages` and `/languages/$tag` (design 4.9): list with counts, add, publish, unpublish, machine label, versions and rollback; editor with source, namespace and filter pickers, one box per plural category, review marks, "Draft the missing texts"; the tenant's languages tab | admin `languages.list`, `add`, `publish`, `unpublish`, `rollback`, `setMachineLabel`, `versions`; `translations.rows`, `save`, `export`, `import`, `preview`, `draft`; `tenantLanguages.get`, `tenantLanguages.set` |
| TF14 | TF14S17 | Browser suites `e2e/languages-added.spec.ts`, `e2e/languages-arabic.spec.ts`, `e2e/languages-user.spec.ts`, `e2e/builder-translations.spec.ts`, `e2e/admin/languages.spec.ts`; accessibility scans of the five new screens in `en` and `ar-XB` | as above |
| T10B | T10BS03 (part) | The issues of a calculated column shown under the column in the builder preview; the formula parser loaded lazily in the browser (as the formula editor does) | `builder.draftApply`, `print.preview` |

Country packs re-cut (9 December 2026, autobuild/designs/recut-country-packs.md): the rows below are added; for T15K, T17I, T17V and T18L they replace the earlier rows of the same steps (T17V is removed, its screen part moves to T18V).

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| Track | Step | What the screen must do | API procedures |
| T14K | (new) | (Built on 25 December 2026 by TUI06, TUI06S03; "with what it installs" shows what the API knows, since nothing is installed yet.) Settings, Company: each company's pack (name, version, status), "Apply" with what it installs, the notice for a country without a pack; the company form pre-filled with the pack's currency, time zone and fiscal-year default; once a pack is applied the country is fixed (`locked`) and only the pack's start months are allowed (`not_in_pack`) | `money.packs.list`, `money.packs.status`, `money.packs.defaults`, `money.packs.apply` |
| T15U | (new) | Invoice page: the "waiting for sales tax" state with the next attempt; the jurisdiction breakdown of a posted US invoice; ship-to fields on invoice and company forms; tax class on the product form | records procedures, `invoicing.documents.calculate` (`quote`), `invoicing.documents.post` |
| T15U | (new) | Settings, Tax: the company's Stripe account id and its status (Connect onboarding later) | `finance.taxProvider.get`, `finance.taxProvider.set` |
| T15N | (new) | Per US company: states with sales, threshold, progress, registered or not; alerts to acknowledge | `finance.nexus.list`, `finance.nexus.acknowledge` |
| T15R | (new) | Report "Sales tax due": company and period bar (months, quarters), rows per jurisdiction, totals, export to PDF and spreadsheet | `finance.salesTax.due` |
| T17N | (new) | Supplier form: "1099 vendor", box, TIN (finance roles only); yearly 1099-NEC list per company with reportable vendors and missing TINs, spreadsheet export | records procedures, `purchasing.form1099.totals` |
| Track | Step | What the screen must do | API procedures |
| T15K | T15KS07, T15KS08 (replaces the row of line 109) | Client `/settings/tax`: per company the pack's codes with today's rate (read only) and which are offered, defaults, exemption options, registrations (VAT, OSS, US states), a VAT-number check box; no rate entry, no starter set; `e2e/finance-tax.spec.ts` (offer codes, add a registration, check a fixture number valid and one unavailable); accessibility scan | `finance.tax.codes.list`, `finance.tax.settings.*`, `finance.tax.registrations.*`, `finance.vat.check`, `finance.vat.history` |
| T17I | T17IS16 (replaces) | Client `/settings/purchasing`: settings per entity and the pack's purchase codes with their kinds (read only); no starter button | `purchasing.settings.get`, `purchasing.settings.set`, `purchasing.taxCodes.list` |
| T17V | T17VS02 (part) (moves to T18V) | The VAT report block shows each row's purchase kind | `ledger.vat.report` |
| T18L | T18LS12 (part) (replaces) | Client `/settings/ledger`: account roles mapped to accounts of the company's pack, `autopost_from`, "install the chart of the company's pack" | `ledger.settings.get`, `ledger.settings.set`, `ledger.chart.install`, `money.packs.status` |
| T18L | T18LS19 (replaces) | `e2e/ledger.spec.ts` (apply the Sweden pack, map roles, an entry of three lines with its difference, post, its number, reverse; a US company's chart beside it); accessibility scans | as above |
| T18V | T18VS06 (part), T18VS07, T18VS08 (replaces) | Blocks `ledger.vatReport` (codes with purchase kinds, the pack's boxes, the check) and `ledger.ecSales` with entity and period bar; template page "VAT report"; `e2e/ledger-vat.spec.ts`; accessibility scans | `ledger.vat.report`, `ledger.vat.ecSales` |

Unified inbox, lead-centred (owner, 10 December 2026):

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TINB (and TINB2-4) | (new) | (Built on 24 December 2026 by TUI17: the pages `inbox` (`inboxLeads`) and `conversation` (`inboxConversation`).) Inbox page lists leads, not conversations, ordered by latest message; each row: lead name, latest message preview and time, unread count, one icon per platform the person has used (email, WhatsApp, Messenger, Instagram, website chat, test). Clicking a lead opens one timeline of all that lead's conversations across platforms, each message marked with its platform; reply picks the platform. | the lead-centred inbox procedures of TINB (lead list with channels, lead timeline) |
| TRST1 | TRST1S07 (screen part) | Admin, tenant page, section "Restore to a past moment" (staff with `tenants.restore`): pick a time (UTC shown with the staff member's local time), a reason; start a preview; show the preview's report (rows per table that go, come back and stay; records per type; events set aside; access changes with user names from the tenant page's member list; missing files; refusals in plain words); start the real run with the typed subdomain and the two options (`restoreRemovedAccess`, `confirmAccessChanges`); progress by phase; cancel before the swap; the list of past runs with their undo point (`undoAt`); a switch for the feature `tenant_restore` on the tenant. Components in `packages/blocks-staff`, text from the catalog, logical directions | `tenantRestore.preview`, `tenantRestore.start`, `tenantRestore.cancel`, `tenantRestore.get`, `tenantRestore.list`, `overrides.get`, `overrides.setFeature` |

Test hosting mode (track TDEP, 11 December 2026):

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TDEP | TDEPS03 | The `/signup` page on the shared test address says that self-signup is off in test hosting (today it shows its generic problem for `signup:self_signup_off`). | `signup.start`, `signup.status` (answer `VALIDATION` with `self_signup_off`) |
### Track TINB (unified inbox), added by TINBS16

The rows of "Screens for later" in `autobuild/SPEC.md` of track TINB, as they stand there (owner rule of 9 December 2026, builder rule 16). The procedures they call are built and tested.

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TINB | TINBS11 | Inbox settings: show whether the inbox is bound, the issues by key, a "Bind" button | `inbox.settings.get`, `inbox.settings.bind` |
| TINB | TINBS11 | Channels page: list channels with kind, status, last error; add, edit, pause, remove a mailbox (IMAP and SMTP host, port, user, password write-only) or a test channel; "Test connection" with the result code | `inbox.channels.list`, `.create`, `.update`, `.remove`, `.test` |
| TINB | TINBS11 | (Built on 24 December 2026 by TUI17: `inboxLeads` on the page `inbox`: channel, assignee and unread filters, "Load more".) Inbox page (owner, 10 December 2026): leads, not conversations, newest message first; each lead with the icons of every platform it used, the latest message, the unread count; filters by channel, assignee, unread; paging | `inbox.leads.list` |
| TINB | TINBS11 | (Built on 24 December 2026 by TUI17: `inboxConversation` on the page `conversation`: timeline, reply, mark read, state, assignee of the lead and of a conversation that has one of its own, "Retry".) Lead view: the lead's conversations on all platforms as one timeline (each message with its platform icon, direction, author, delivery state); a reply box that answers on the latest platform or a chosen one; mark read; status and assignee of each conversation; "Retry" on a failed message | `inbox.leads.timeline`, `inbox.leads.markRead`, `inbox.messages.send`, `.retry`, `inbox.conversations.setStatus`, `.assign` |
| TINB | TINBS11 | Test channel console: send a message as a customer and see the answer | `inbox.test.receive`, `inbox.messages.list` |

### Track T05 (every sign-in method), added at planning

Parts of design sections 4.7, 4.8 and 9.2 of `docs/design/part-05.md` that the rows T05S14 to T05S16 above do not name one by one. The procedures and routes they call are built and tested by the track.

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| T05 | T05S09 | `apps/client/src/passkey.ts`, the only importer of `@simplewebauthn/browser` (in the catalog, no package uses it yet), loaded by a static split path only from the platform's login and account views so the shell does not grow (K6) | `/api/auth/passkey/*` routes |
| T05 | T05S08a, T05S08b | **Built** (branch `claude/chain-f-second-factor`, 25 December 2026). `login-second-factor.tsx`: the authenticator or backup code step after an emailed code or password, and the enrolment of an enrolment-only session (QR code and secret, first code, then the ten backup codes shown once) | `/api/auth/two-factor/enable`, `/verify-totp`, `/verify-backup-code`; `GET /api/signin/options` (`session: 'pending'`) |
| T05 | T05S07 | `login-password.tsx`: address, emailed code, new password (12 to 128 characters, not the address), "setting a password signs you out everywhere" | `/api/auth/email-otp/request-password-reset`, `/email-otp/reset-password`, `/sign-in/email` |
| T05 | T05S13 | The platform login page shows a refused Google or Microsoft sign-in from the library's error redirect (`onAPIError.errorURL` = `/login`): R-A names the other methods; an unverified address says so | `GET /api/auth/callback/google`, `/callback/microsoft`; `GET /api/signin/options` |
| T05 | T05S04 | The client shell answers `SIGNIN_REQUIRED`: reason `second-factor` leads to the enrolment (**built** for the start of the app, the workspace picker and an invitation, 25 December 2026), `fresh` to `/login?next=<path>`, `policy` shows what the workspace accepts (`methods`, `secondFactor`) | every procedure (`SIGNIN_REQUIRED`), `tenants.handoff` |
| T05 | T05S16 | Catalog texts `auth:*` and `settings:*` in `packages/i18n/locales/en.json` for the screens above, logical `start`/`end` layout, and the literal-text and logical-CSS scans of them (Q5.25) | none |
| T05 | T05S16 | Browser specs of design 9.2: `e2e/signin-password.spec.ts`, `signin-second-factor.spec.ts` (**built** as `e2e/second-factor/`, `pnpm test:second-factor`, 25 December 2026), `signin-passkey.spec.ts` (Chromium virtual authenticator), `signin-social.spec.ts` (stand-in on port 12112, which `tools/dev/stack.mjs` then also starts for `e2e`), `signin-policy.spec.ts`, `signin-account.spec.ts`, `e2e/admin/passkey.spec.ts`, and `e2e/a11y` scans of the new screens, within the browser suite's time cap | as in rows T05S14 and T05S15 |
| T05 | T05S08b | Renew the backup codes: a person signed in sees that they run out, asks for ten new ones and keeps them. Until it exists no customer may be required to use a second factor (`docs/HUMAN_TODO.md` 12.T05-1) | `/api/auth/two-factor/generate-backup-codes`, on the platform address only |
| T05 | T05S07, T05S08b | A forgotten password during the enrolment: who has a password is asked for it before the QR code, and no page resets it; a workspace whose policy leaves `password` out closes the reset routes on its own address, so the page belongs on the platform address. Until it exists no customer may be required to use a second factor | `/api/auth/email-otp/request-password-reset`, `/email-otp/reset-password` |
| T05 | T05S04 | A page already open that starts to get `SIGNIN_REQUIRED` (the workspace begins to require a second factor) is sent on only at the next navigation that asks the server who is signed in; until then its own calls fail with their usual message | every procedure (`SIGNIN_REQUIRED`) |

### Track TINB3 (AI replies and takeover), added by TINB3S12

The rows of "Screens for later" in `autobuild/SPEC.md` of track TINB3, as they stand there (owner rule of 9 December 2026, builder rule 16), and the `UI_DEFERRED:` lines of the step reports (TINB3S08's two lines are the two spec rows; TINB3S04 adds one). The procedures they call are built and tested.

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TINB3 | TINB3S08 | AI settings: on or off, persona, hours, prices, topics to avoid, handoff rules; mode per channel | `inbox.ai.settings.get`, `.set`, `inbox.channels.update` |
| TINB3 | TINB3S08 | (Built on 24 December 2026 by TUI17: `inboxConversation` on the page `conversation`: AI state, "Take over", "Give back", drafts with send, edit and discard.) In the conversation view: AI state, "Take over", "Give back", drafts with approve, edit and discard | `inbox.conversations.takeOver`, `.release`, `inbox.messages.approveDraft`, `.discardDraft` |
| TINB3 | TINB3S04 | In the same AI settings screen: the trade of the playbook (`playbook.trade`: roofing, hvac, plumbing, electrical, remodeling or other) and the switch `playbook.usePriceNorms` ("let the AI quote the trade's typical price ranges") | `inbox.ai.settings.get`, `inbox.ai.settings.set` |
### Track TOAU (OAuth connections), added by TOAUS12

The row of "Screens for later" in `autobuild/SPEC.md` of track TOAU (owner rule of 9 December 2026, builder rule 16). The procedures it calls are built and tested.

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TOAU | TOAUS04 | (Built on 25 December 2026 by TUI06, TUI06S14a; not tried with a real vendor.) On a connection: "Connect with <vendor>", status, expiry, reconnect after a failure | connections.oauth.start, connections.oauth.status |

### Track TSET (module settings registry), added by TSETS07

The rows of "Screens for later" in `autobuild/SPEC.md` of track TSET, as they stand there (owner rule of 9 December 2026, builder rule 16). The procedures they call are built and tested.

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TSET | TSETS07 | A generic settings form per module drawn from the declarations (kind, limits, options, units), showing which layer each value comes from (default, preset, workspace), the inherited value, with save (version check) and reset | `settings.module.get`, `settings.module.set`, `settings.module.reset` |
| TSET | TSETS07 | Staff: presets per plan and named presets, per module, with the values validated against the declarations; give one workspace a named preset | `staff.settingPresets.list`, `.set`, `.remove`, `.assign` |

### T08D: the logic each deferred screen draws (chain B, 18 December 2026)

Track T08D built in chain B the pure logic under its deferred screens (`docs/ARCHITECTURE.md`,
"The workflow editor's logic (track T08D)"). The screens of the rows above, written here as old
step ids, will draw these modules. `@erp/workflow/editor` is `packages/workflow/src/editor/`; the
builder's modules are `packages/builder/src/workflow-editor/`.

| Screen (old id) | Module(s) | Exported functions it calls |
| --- | --- | --- |
| old T08DS01 (section "Workflows": list, new, duplicate, remove) | builder `list.ts`, `ops.ts`, `issues.ts`; `@erp/workflow/editor` `starters.ts`, `offers.ts`, `duplicate.ts` | `workflowListRows`, `workflowObjectsOf`, `workflowDraftIssuesById`, `workflowStarterKindsOffered`, `workflowStarterBody`, `workflowAddOps`, `workflowTakenKeys`, `workflowKey`, `workflowDuplicateOps` (through `workflowDuplicateBody`), `workflowRemoveOps`, sent with `DraftStore.applyOps` (`builder.draftApply` with the draft's `rev`) |
| old T08DS02 (trigger forms, next five run times, run-as picker) | `@erp/workflow/editor` `schedule.ts`; builder `ops.ts`, `issues.ts` | `workflowScheduleNextRuns`, `workflowUpdateOps`, `workflowIssuePlaces` (trigger issues); the forms themselves have no pure model of this run |
| old T08DS03 (step tree) | `@erp/workflow/editor` `tree.ts`, `offers.ts`, `starters.ts`; builder `ops.ts` | `workflowTreeLanes`, `workflowTreeInsert`, `workflowTreeMove`, `workflowTreeRemoval`, `workflowTreeRemove`, `workflowStepTypesOffered`, `workflowStarterStep`, `workflowUpdateOps` |
| old T08DS04 (`FormulaInput`, `TemplateInput`, `AuthorTextInput`) | what exists: `@erp/workflow` (`parseTemplate`), the procedure `workflows.check`; builder `issues.ts` | `parseTemplate`, `workflows.check`, `workflowIssuePlaces`; no pure model was built for these inputs in this run |
| old T08DS05 to old T08DS07 (step forms, `RecipientsPicker`, `ConnectionPicker`) | what exists: `@erp/workflow/editor` `starters.ts` (step starters), `@erp/workflow` (`parseTemplate`), the procedure `workflows.check`; builder `issues.ts`, `ops.ts` | `workflowStarterStep`, `parseTemplate`, `workflows.check`, `workflowIssuePlaces`, `workflowUpdateOps`; no pure model was built for the step forms in this run |
| old T08DS08 ("Run a workflow" action, draft issues, refused publish) | builder `button.ts`, `issues.ts` | `workflowButtonChoices`, `workflowRunAction`, `workflowDraftIssuesById`, `workflowIssuePlaces`, `workflowValidationIssues`, `workflowPublishRefusals` (after `source.publish` refuses) |
| old T08DS09 (browser and accessibility suites) | all of the above | the functions of old T08DS01 to old T08DS08; the unit tests of `packages/workflow/test/editor/` and `packages/builder/test/workflow-editor/` already prove the logic |
### Track TSCH (scheduling), added by TSCHS10

The rows of "Screens for later" in `autobuild/SPEC.md` of track TSCH (owner rule of 9 December 2026, builder rule 16). The procedures they call are built and tested.

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TSCH | TSCHS10 | (Built on 24 December 2026 by TUI17: `/settings/scheduling`: hours, zone, length, buffers, limits, "Set up meetings" and Calendly; one meeting length, no menu entry yet.) Scheduling settings: meeting hours by weekday, zone, lengths, buffers, limits; Calendly connection | `schedule.settings.get`, `schedule.settings.set`, `schedule.settings.bind`, `schedule.calendly.connect`, `schedule.calendly.disconnect`, `connections.*` |
| TSCH | TSCHS10 | (Built on 24 December 2026 by TUI17: the block `meetings` on the page `meetings`, and "Book a meeting" in a conversation.) Book a meeting: free slots by day, pick one, customer details | `schedule.slots`, `schedule.book` |
| TSCH | TSCHS10 | (Built on 24 December 2026 by TUI17: the block `meetings` (list and "Cancel") with the calendar on the page `meetings`; a Calendly meeting must also be cancelled in Calendly.) Upcoming bookings with cancel | `schedule.bookings.upcoming`, `schedule.cancel` |

Design packs (track TDSN, 11 December 2026):

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TDSN | TDSNS09 | (Built on 19 December 2026 from the owner's mockup 27: `/design`.) Admin app: a Design page for staff holding design.manage that lists the built-in packs by their catalog names with a preview of their colours, shows and sets the platform default, and applies it live. | design.platformGet, design.platformSet |
| TDSN | TDSNS08 | (Built on 19 December 2026 from the owner's mockup 28: `/settings/design`, with the mode.) Client app: Settings, Design, for members with customize in a workspace with design.packs: choose a pack or "the platform default", optionally its light or dark mode; the app switches live by refetching `['branding']`. | design.settingsGet, design.settingsSet |

### Track TKNW (knowledge base), added by TKNWS13b

The rows of "Screens for later" in `autobuild/SPEC.md` of track TKNW (owner rule of 9 December 2026, builder rule 16). The procedures they call are built and tested.

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TKNW | TKNWS13b | Knowledge page: the facts by category, edit, archive, pin, reorder, add by hand; each website fact with its quote and page | `knowledge.items.list`, `knowledge.items.create`, `knowledge.items.update`, `knowledge.items.archive`, `knowledge.items.pin` (`knowledge.items.*`) |
| TKNW | TKNWS13b | Website source: address, "Read the site now", status, last run, pages found, error | `knowledge.sources.list`, `knowledge.sources.add`, `knowledge.sources.crawl`, `knowledge.sources.remove` (`knowledge.sources.*`) |
| TKNW | TKNWS13b | A search box to try what the AI would find for a question | `knowledge.search` |

### Track TS9A (reporting copy), added at its closing

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TS9A | TS9AS03 | (Built on 25 December 2026 by TUI06, TUI06S08.) The CSV export dialog may show "Data as of <asOf>": the moment the exported data reaches when it was read on the reporting copy | `records.exportCsv` (`asOf` in its answer) |

### Track TS6A (several databases), added at closing

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TS6A | TS6AS07a | A notice when any call answers `TENANT_MOVING`: "the workspace is being moved, try again in a minute", retried after `Retry-After` | any procedure |

### Track TINB2 (Meta, WhatsApp and website chat), added by TINB2S14

The rows of "Screens for later" in `autobuild/archive/TINB2/SPEC.md`, with the step that built their procedures, the mailbox verification screen and the lines of the step reports (owner rule of 9 December 2026, builder rule 16). The procedures and routes are built and tested.

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TINB2 | TINB2S10 | Connect WhatsApp: phone number id, business account id, access token (write-only), the webhook URL and verify token to copy into Meta; status and last error | `connections.create` (`whatsapp_cloud`), `.update`, `inbox.channels.create` (kind `whatsapp`, `connectionId`), `.update`, `.test`, `.list` |
| TINB2 | TINB2S10 | Connect Messenger or Instagram: Page id or Instagram account id, Page token (write-only); status | `connections.create` (`meta_messaging`), `.update`, `inbox.channels.create` (kinds `messenger`, `instagram`, `connectionId`), `.update`, `.test`, `.list` |
| TINB2 | TINB2S10 | WhatsApp templates: list with status and language, "Sync now" | `inbox.whatsapp.templates.list`, `inbox.whatsapp.templates.sync` |
| TINB2 | TINB2S07 | (Built on 24 December 2026 by TUI17: the template picker of `inboxConversation` on the page `conversation`; templates that need a value outside their body are not offered.) Reply box of a WhatsApp conversation: a template picker when the 24-hour window is closed (the catalog hint `inbox_window_closed`), one input per parameter, preview, send; Messenger and Instagram show `inbox_window_closed_chat` | `inbox.messages.send` (`template`), `inbox.whatsapp.templates.list` |
| TINB2 | TINB2S10 | Website chat channel: allowed origins, greeting, key rotation, the snippet with the channel's public key (`externalId`) | `inbox.channels.create` (kind `widget`), `.update`, `inbox.widget.rotateKey` |
| TINB2 | TINB2S16 | Verify mailbox: an `unverified` email channel with its last error, "Check now / Send again", the `state` answered or `rate_limited` | `inbox.channels.list`, `inbox.channels.verify`, `inbox.channels.update` |
| TINB2 | TINB2S08b | (Built on 24 December 2026 by TUI17: `inboxConversation` on the page `conversation` shows a message's files; sending files is not in the API.) Attachments in the conversation view: images inline, other files to download, the not-stored note in the body | `inbox.leads.timeline`, `inbox.messages.list`, `files.info`, `files.download` |
| TINB2 | TINB2S18 | The website chat on a tenant's site (embed script and bubble, TINB2S09's service): start or resume with the start form, greeting, poll the conversation, send text, send a file (upload start, `PUT` to the signed link, send `fileId`), show `429` with `retry-after` | `POST /api/inbox/widget/session`, `POST` and `GET /api/inbox/widget/messages?after=` |
| TINB2 | TINB2S14 | (Built on 24 December 2026 by TUI17: "Answer on" of `inboxConversation` on the page `conversation`.) Replying to a lead with a website chat: the server does not pick the chat by itself (`inbox_no_channel`), so the view lets the member choose the conversation | `inbox.messages.send` (`conversationId`), `inbox.leads.timeline` |

### Track TWEM (website chat client), added by TWEMS08

The row of "Screens for later" in `autobuild/SPEC.md` of track TWEM (owner rule of 9 December 2026, builder rule 16). The client is built and tested without a real browser.

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TWEM | the screen's own step | The widget on the customer's website: bubble, panel, start form (before `start`), messages with retry and discard of a failed one, input, upload (`uploadStart` and `fileId` are still missing in the client), greeting, built on `@erp/inbox-widget-client`; the route that serves the script (`dist/widget.js` of `pnpm build:widget`), with its embed snippet and a version in its address. First check of that step, because no real browser ran in TWEM: the built script on a second origin in a real browser (start, send, reply, expired token, `429`) | widget routes of TINB2 |

### Part 47 (each user's own app), added by its design

No editor is built before the mock-ups (`docs/design/part-47.md`, section 13). Until then a user changes their app by asking the assistant (TAS6). `@dnd-kit/sortable` 10 (MIT) fits the `@dnd-kit/core` the board already uses; every move must also work by keyboard.

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TUP1 | the screen's own step | "Arrange" on the menu and on a page: move among neighbours, hide, show what is hidden, undo, back to the company's; what must stay is shown as fixed | `config.resolved` (`personal`), `personal.layout.change`, `.undo`, `.reset` |
| TUP1 | the screen's own step | On a member's page, for an admin: put back this person's arrangement, without showing whether there is one | `personal.admin.reset` |
| TUP2 | the screen's own step | "Add a field only I see": label, type, options, the plain line that the company's full export contains it; own fields: order, rename, remove, put back within 30 days; entering a value on a record | `personal.fields.*`, `personal.values.set` |
| TUP6 | the screen's own step | Choosing own columns in a list | `personal.layout.change` |
| TUP3 | the screen's own step | Own pages: build by hand from the eight blocks, rename, order, remove | `personal.pages.*` |
| TUP4 | the screen's own step | (Only after C47-6 is answered.) "Show to…" with people, groups and teams, who sees it, take back; "shown to me", with "keep a copy" and the line that a copy stays when the page is taken back | `personal.pages.share`, `.unshare`, `.shares`, `personal.shared.*` |
| TUP5 | TUP5S10 | (Built on 25 December 2026 by TUP5S10: the staff's page `/personal-switch`, the stop for all with its reason, and the company's own page `/settings/personal`, the switches, the menu entries everyone keeps and the members it is off for; there is no generic settings page; the rest stays deferred.) Choosing blocks of `keepVisible` by pointing at them, which belongs to the builder; the control for `share`, which waits for C47-6 (TUP4) | `personalSwitch.get`, `.set`; `settings.module.get`, `.set`; `members.list` |

### Track TAB1 (the test engine), added by TAB1S13

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TAB1 | TAB1S13 | Tests: the list and one test (versions, stages, goals, events); create, start, new shares, stop with a reason | `experiments.list`, `experiments.get`, `experiments.events`, `experiments.create`, `experiments.start`, `experiments.setShares`, `experiments.stop` |
| TAB1 | TAB1S13 | Off switch: testing off for all, one kind or one tenant, with a reason | `experiments.switch` |

### Track TKNW2 (knowledge in AI answers, playbooks), added by TKNW2S10

The rows of "Screens for later" in `autobuild/SPEC.md` of track TKNW2 (owner rule of 9 December 2026, builder rule 16), with the lines of the step reports. The procedures they call are built and tested.

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TKNW2 | TKNW2S10 | Staff, playbooks by segment: list the segments with their published version; start a generation and see it run or fail with its code; compare the versions of a segment (issues, completeness, difference to the published one, research pages); edit a document into a new draft; publish a draft. Source titles come from web pages and are shown as plain text. A list of versions without their documents may be needed first (TKNW2-06-1) | `staff.playbooks.list`, `staff.playbooks.generate`, `staff.playbooks.edit`, `staff.playbooks.publish` (`staff.playbooks.*`) |
| TKNW2 | TKNW2S10 | Tenant, the playbook of its segment by section (published or built-in placeholder, own sections marked, a stored section that is no longer valid shown as such); replace or reset a section; the segment chosen through the AI settings' trade (`inbox.ai.settings.*` needs the feature `inbox.ai.reply`; without it a workspace stays on the general placeholder). Needs catalog texts for the refusal codes `schema`, `money_outside_price_norms`, `instruction_text`, `duplicate`, `playbook_not_storable` | `knowledge.playbook.get`, `knowledge.playbook.override`, `knowledge.playbook.reset` (`knowledge.playbook.*`), `inbox.ai.settings.get`, `inbox.ai.settings.set` |

### Track TAS9 (files given to the assistant), added by TAS9S09

The procedures are built and tested; `loadAssistantFiles()` of `@erp/runtime` prepares and sends a file (owner rule of 9 December 2026, builder rule 16). Track TAS7 builds the plain form.

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TAS9 | TAS9S09 | Attach a file in the assistant: drop it, take a photo or choose it; show "checking" while it waits, then ready or why it cannot be read and what was left out (texts for these codes are still to be written); remove it | `files.*`, `assistantFiles.*` |

### Track TAS10 (screens made of blocks), added at its closing merge

`AnswerScreen` (`packages/runtime/src/render/AnswerScreen.tsx`) draws a screen; nothing in the app shows it yet.

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TAS10 | TAS10S05 | The look of a made screen, its title and its actions (keep, share) | `screens.check` |
| TAS10 | TAS10S06 | The place where the app shows a made screen: it asks `screens.check` first and draws the answer with `<AnswerScreen>` inside a `Suspense`; it also says when something was removed (`removed`) or nothing is left (`screen: null`) | `screens.check` |
| TAS10 | TAS10S06 | The actions "Keep" and "Share" beside a screen; their procedures do not exist yet | none yet |

### Track TSCH2 (booking from the inbox AI, calendars), added by TSCH2S10

The rows of "Screens for later" in `autobuild/SPEC.md` of track TSCH2 (owner rule of 9 December 2026, builder rule 16). The procedures they call are built and tested.

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TSCH2 | TSCH2S06 | Connect a Google or Microsoft calendar, choose the calendar, disconnect | `schedule.calendars.list`, `schedule.calendars.connect`, `schedule.calendars.choose`, `schedule.calendars.disconnect`, `connections.*` |
| TSCH2 | TSCH2S06 | In the lead view: meetings the AI booked, with cancel | `schedule.bookings.upcoming`, `schedule.cancel` |

The calendar screen also shows the calendars that may only be read, not selectable (`canWrite`), the last sync and the error (report of TSCH2S06).

### Track TIMPV1 (reading from a connected platform), added by TIMPV1S10a

The "Screens for later" of `autobuild/SPEC.md` of track TIMPV1 (design section 8). No procedure of these exists yet.

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TIMPV1 | TIMPV1S10a | Platform picker: the platforms whose feature is on, and which way each is connected | TIMPS's and TIMPVW's, not built yet |
| TIMPV1 | TIMPV1S10a | Token field with a help text per vendor: where to find the token, that it can write and that the app only reads; test the connection, "sign in again" when it is refused | TIMPS's and TIMPVW's, not built yet |
| TIMPV1 | TIMPV1S10a | The objects of the platform with counts where the vendor tells them (Pipedrive tells none) and a choice of what to import, under catalog names | TIMPS's and TIMPVW's, not built yet |
| TIMPV1 | TIMPV1S10a | Progress of a read per object: rows so far, waiting with the reason (rate limit, daily quota, vendor unavailable), stopped with the reason and what was left out, resume | TIMPS's and TIMPVW's, not built yet |
| J-3 | J3 | Sign-in settings of a workspace without the key: the saved policy read-only (`editable` false) with a "make it looser" action per part (second factor, company sign-on, emailed code, limits) and what each does, said before the click: without the key, dropping company sign-on ends it for everybody, the caller's own session too, and brings the emailed code instead; the same action for staff in a support session, with the required reason | `signin.policyGet`, `signin.policyLoosen` |
| J-3 | J3 | Network settings: a saved list read-only without the key or in a read-only workspace, with "remove the list" only; the reason field in a support session (`editing_locked`, `reason` `required` and `too_long`) | `signin.networkGet`, `signin.networkSet` |
| J-3 | J3 | Company sign-on settings without the key: list, check and remove, no add or edit (`editable` false) | `signin.ssoList`, `signin.ssoRemove`, `signin.domainCheck`, `signin.domainRemove` |
| F repairs 17 | sign-on proof | `company-sign-on`, an OpenID Connect connection: the text "Who may come in" of `docs/HOWTO.md`, "Connect a company identity provider", and, only where `oidc.issuerKind` is `unknown`, the box `oidc.companyOnly`: "Only people of our company can sign in through this application." with "Tick this only if strangers cannot create an account there."; it is empty again after a change of the issuer or client id. Issue `oidc_issuer_shared`: "Anyone can have an account with this provider, so this cannot be confirmed for it." | `signin.ssoList`, `signin.ssoSave` |
| F repairs 17 | sign-on proof | Two texts for `/login?error=`: `sso_account_not_company` "This account does not belong to your company. Sign in with your work account."; `sso_email_unproven` "Your company's sign-in service did not confirm your email address. Ask your administrator." | `GET /api/sso/oidc/callback/<connection id>` |
| J-3 | J3 | Sign-in page of a workspace whose rule accepts no method this deployment has (`methods` empty): a plain line that nobody can sign in here now and whom to ask | `GET /api/signin/options` |

### Track TWS5 (one way to read the knowledge base), added by TWS5S16

The procedures they call are built and tested.

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TWS5 | TWS5S16 | On the knowledge page, beside each fact: its audience (public, or internal for members only), to see and to change, also when a fact is added | `knowledge.items.list`, `knowledge.items.create`, `knowledge.items.update` |
| TWS5 | TWS5S16 | Business profile, field by field (names, legal name, register number, VAT number, address, phone, e-mail, opening hours, languages, colours, logo, social addresses): the value, where it came from (a person, an answer, the website, a public page), its address and time; change and clear (a person's value replaces any other; a cleared field stays empty until a person fills it). The logo is the id of a picture, and no procedure lists or takes a picture yet | `knowledge.profile.get`, `knowledge.profile.update` |
| TWS5 | TWS5S16 | What goes to the AI, in plain words: facts for everyone (default), internal facts too, or nothing. With nothing: no fact, profile or website text is sent, a website is still read but not turned into facts, automations that need a model get no facts; customers' messages and playbook sections still go. Show the issue when the stored value is not valid | `settings.module.get`, `settings.module.set` (module `knowledge`, key `ai.sends`; `.reset` for the default) |

### Track TAB2 (figures of tests and revenue), added by TAB2S12

The procedures are built and tested; no screen was built.

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TAB2 | TAB2S12 | Figures inside *One test*: what the test says now (verdict, winner, leads with their range, units, missing results, what it waits for, up to which day it is settled) and the totals per goal, stage and version, amounts in their currency, with the number of sources | `experiments.report` |
| TAB2 | TAB2S12 | Forecast inside *One test*: how many days it needs for a lead of 20 and of 50 percent, with a note when there is little history; for a draft worked out now, for a started test as stored at its start | `experiments.forecast` |

### Sign-in pages no track names (order 603 of the board, chain F; noted by TUI01 on 25 December 2026)

Read by chain F, not by TUI01. Until both exist no customer may be REQUIRED to use a second factor. Not built by TUI01 by the chain session's ruling of 25 December.

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| none yet | order 603 | A person signed in renews lost or used backup codes of the second factor and sees the new ones once | sign-in's own |
| none yet | order 603 | The forgotten password of a person with a second factor: the step that asks for it before the new password counts | sign-in's own |

### Track TWS9 (tenant payments), added by TWS9S10b

The `UI deferred:` lines of the track's reports. No procedure lists payments or refunds yet: the screens for them need one.

| --- | --- | --- | --- |
| TWS9 | TWS9S03 | Settings, payments: the state in words; "Connect" (asks for the country, then opens the answered address); "Continue at Stripe" (state `open` or `limited`: `connect` again); "Disconnect"; a sentence when the deployment has no key (`configured` false); a note for test mode; the landing after Stripe's page (`/?payments=returned`, `/?payments=again`) | `payments.account.get`, `payments.account.connect`, `payments.account.disconnect` |
| TWS9 | TWS9S07 | A payment's page with "Refund": the whole or a part, a confirmation, a new sign-in on `SIGNIN_REQUIRED` reason `fresh`; one `commandId` for one confirmation, also when the call is repeated; say "being made" while the answer does not count it yet | `payments.refund` |
| TWS9 | TWS9S13 | A list of the payments that need the tenant (state `differs`, `dispute` `open`) with the last day to answer and the way to Stripe; the three notices link to it | none lists payments yet; `payments.refund` |
| TWS9 | TWS9S14 | At a payment: our refunds with their state (`asked`, `done`, `failed`, and `account_closed` as "look in Stripe") and the total given back; accepting a sum that differs; the notice `payments.refund_failed` links to it | `payments.refund`; accepting is `acceptPayment`, to be offered by `sites.orders.accept` (TWS10) |

### Track TAS8 (the assistant acts), added at its merge of main

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TAS8 | TAS8S09r | Staff: show and change the mode with a reason | assistantSwitch.get, assistantSwitch.set |
