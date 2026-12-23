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

| Track | Step (old id) | What the screen must do | API procedures |
| --- | --- | --- | --- |
| T05 | T05S14 | Client sign-in pages: the tenant's sign-in page offering the methods its policy accepts, with the "Stay signed in" box (unticked, remembered on the device); password, second-factor (authenticator, backup code) and passkey screens; the platform login page taking `workspace`, `method` and `next`; Passkey, Google and Microsoft buttons leading to the platform address; tenant logo and colours with the line `auth:securedBy` | `GET /api/signin/options`; the Better Auth routes of design section 4.4 (email code, password, two-factor, passkey, social); `tenants.handoff` |
| T05 | T05S15 | Account page on the platform address (password, authenticator, backup codes, passkeys, linked accounts, devices with end and end-all-others); tenant settings page for the sign-in policy with the dry-run count; the member action "sign out of the workspace"; the user-menu link to the account page; admin app: staff passkey button and list, "Remove authenticator" action | `signin.account`, `signin.devices`, `signin.deviceEnd`, `signin.devicesEndOthers`, `me.get` (`signIn.accountUrl`), `signin.policyGet`, `signin.policySet` (`dryRun`), `signin.sessionsEnd`; admin `signin.authenticatorRemove`; the staff passkey routes |
| T05 | T05S16 | Accessibility scans and browser suites for the screens of T05S14 and T05S15 | those of old T05S14 and T05S15 |
| T06B | T06BS05 | (Built on 19 December 2026 at the owner's request: `/plans` and `/plans/$planKey` with `plans.list`, `plans.get`, `plans.setFeature`; the rest of this row stays deferred.) Staff routes `plans`, `billing-policies` and `trials` (list and edit plans, billing policies and trial offers for the three scopes, extend a trial with a reason) and the new fields in the tenant's plan and billing views | admin `plans.list`, `plans.get`, `plans.save`, `plans.setFeature`, `plans.setLimit`, `billingPolicies.list`, `billingPolicies.save`, `trials.offers.list`, `trials.offers.save`, `trials.offers.end`, `trials.extend`, `overrides.setStage` |
| T06B | T06BS10 | Client billing page with `billing.self_service`: public plans, seat field, change preview, confirm step; days left of a trial for `manageMembers` holders and "add payment" for the billing user; signup pages showing the offer's terms and the six-digit code step of a card-less trial | `billing.status`, `billing.plans`, `billing.preview`, `billing.change`, `billing.checkout`, `billing.portal`, `signup.start` (`offer`), `signup.verify` |
| T06C | T06CS07 | Client view `/settings/usage`: mode, used and limit for each quota and rate | `limits.status` |
| T06C | T06CS08 | Import dialog: starts an import, shows progress every 2 seconds and the errors, can cancel (browser test with 1,000 rows) | `records.importStart`, `records.importStatus`, `records.importCancel` |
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
| T09F | T09FS04 (part) | Block `datasource.table` (design 4.6): settings, refresh, typed formatting, page size, registered in the standard blocks, accessible table markup | `useDataSourceRows` → `dataSources.rows` |
| T09F | T09FS05 | Builder `datasource-editor` (design 4.6): connection by key, operation, input with params, rows and columns, "Try it" under the preview; namespace `datasources` | `builder.draftApply` (data source operations), `dataSources.rows` (preview) |
| T09F | T09FS11 | Client `/settings/imports` (design 4.6): schedules, last runs linking to the import status, the editor with the preview, settings menu item, namespace `imports`; staff usage view shows `datasource_calls`; `e2e/data-sources.spec.ts`, `e2e/import-schedules.spec.ts` and their accessibility files | `importSchedules.list`, `create`, `update`, `pause`, `resume`, `remove`, `runNow`, `preview`; `records.importStatus`; admin `usage.daily` |
| T09F | T09FS11 | Admin plan tab: offers the limits `datasources.calls_month` and `imports.schedules` | admin `overrides.setLimit`, `usage.daily` |
| T09F | T09FS11 | Schedule page: shows `lastCode` in words and offers "take over" (resume, which makes the caller the owner); the client has the texts of `402 QUOTA_EXCEEDED` for `datasources.calls_month` | `importSchedules.list`, `resume` |
| T09F | T09FS11 | A limit of the builder's editor to decide with the mockups: "Try it" shows a **draft's** rows only to a holder of both `config.edit.workflows` and `config.publish`, since every other preview gives the published data sources, a holder of `config.publish` alone included (configuration.md §8.2, §8.3); giving it to editors alone is a change of that contract | `dataSources.rows` |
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
| T12F | T12FS04 | Client `settings/network`: the allowed address list, the address the admin is using now, the warning before saving, linked from the sign-in settings; accessibility scan; `e2e/network.spec.ts` (`would_lock_out` refusal) | `signin.networkGet`, `signin.networkSet` |
| T12G | T12GS10 | Client `settings/audit-log` with filters, paging and export; `e2e/audit-log.spec.ts` | `audit.list`, `audit.export` |
| T12G | T12GS13 | Accessibility scan and whole browser suite with the screens above | as above |
| T12H | T12HS09 (part) | Admin: waiting states of the one-off upgrade screens (a link to the rollout), the Operations warning while `OPS_*` URLs are set on the admin web project (design 2.29); `e2e/admin/reach.spec.ts`. (The two grant links of Q12.95 stay in T12H, because removing `tenantConfig.*` and `audit.list` would otherwise break the existing tabs.) | rollouts procedures of T11E, admin health of the deployment settings |
| T12I | T12IS12 | Client `settings/privacy` (requests, export of a person, erasing a member) and the two record menu entries (erase record, export person); `settings/retention` (values, lengthen with fresh sign-in, note that shortening is asked of staff); admin "Verify audit chain" button on the tenant page; `e2e/privacy.spec.ts` | `privacy.requests`, `privacy.exportPerson`, `privacy.download`, `privacy.eraseRecord`, `privacy.eraseMember`, `retention.get`, `retention.lengthen`; admin `audit.verify` |
| T12I | T12IS13 | Accessibility scan and whole browser suite with the screens above | as above |
| T13B | T13BS05 (part) | Chat block `parts/ProposalCard.tsx`: action, record type, record chip, each field's label and proposed value (current value beside it for an update, via `useRecord`), workflow name, state, "Confirm" and "Dismiss", failed and expired states; `e2e/ai-actions.spec.ts` (create a contact, update with old and new values, dismissed stays dismissed after reload, workflow start shows its run); the card in the `e2e/a11y` scans | `ai.converse`, `ai.actions`, `ai.actionConfirm`, `ai.actionDismiss`, `useRecord` |
| T13D | T13DS08 (part) | Chat block: conversation list (a select on narrow screens), "New conversation", delete with confirmation, closed and withheld states (`records:chat.history.*`), the parts `RecordChip` (`useLabels`), `PartTable` (`useRecord`, "not available"), `PartChart` (`useTotals`, chart renderer) rendered through `markup.ts`; `e2e/ai-history.spec.ts`, `e2e/ai-rendering.spec.ts` (cases 5, 6); the block in the `e2e/a11y` scans | `ai.converse`, `ai.conversationList`, `ai.conversationGet`, `ai.conversationRemove` |
| T13E | T13ES04 (part), T13ES05 (part), T13ES07 (part) | Builder `assist/AssistPanel.tsx` and `validate.ts`: description box, focus choice (page, data, workflow, any; open page as `pageId`), summary, issues, the proposed document read-only in the preview, "Apply" (only when every proposed block's settings pass) and "Discard"; the same panel for staff templates; `e2e/ai-builder.spec.ts`, `e2e/admin/template-assist.spec.ts`, both panels in the `e2e/a11y` scans | `aiBuilder.propose` through `DraftSource.propose`; admin `templates.aiPropose`; `builder.draftGet` |
| T13F | T13FS03 | The AI step's form in the workflow editor: instruction (template editor with formula help), output kind, options or maximum length, `saveAs`; only with `workflows.ai`; catalog keys `workflowEditor:steps.ai.*`; browser test that builds and publishes a workflow with the step and sees its run's output; the form in the `e2e/a11y` scans | builder draft source, `workflows.check`, `workflows.runGet` |
| T14E | old T14ES10 | Money input: currency rule and currency select; the converted amount beside a foreign value in the input and the detail block (`money:converted`, `money:staleRate`) | `useMoney` → `money.context`, `money.rates.table` |
| T14E | old T14ES11 | `convertMoney` setting in `figure`, `chart`, `board` and `list` (where it totals money); `docs/BLOCKS.md` | `useTotals` with `convert`, `money.rates.table` |
| T14E | old T14ES12 | Client `/settings/company` (legal entities, the default entity), lazy, menu entry with the feature and `customize`; `e2e/money-company.spec.ts`; accessibility scan | `money.context`, `money.entities.*` |
| T14E | old T14ES13 | Client `/settings/currencies` (enable currencies, enter manual rates), lazy, menu entry; `e2e/money-currencies.spec.ts` (enable a currency, enter a rate, a figure with `convertMoney`, a converted amount in a form); accessibility scan | `money.currencies.*`, `money.rates.list`, `money.rates.*` (manual rates), `money.rates.table` |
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
| T20C | T20CS03 | Portal app answers limits: retries of a refused read after `retryAfterSeconds` (twice at most) in `apps/portal/src/api.ts`, `portal:limits.rateWrite` on a write, `portal:limits.rateSignIn` on the sign-in page; `limits:quota.portal.users` on the client's portal settings page on `QUOTA_EXCEEDED`; a case in `e2e/portal/signin.spec.ts` with a stubbed `429` | every `portal.*` procedure (answers `RATE_LIMITED`, `TENANT_BUSY`), `portalUsers.invite` (`QUOTA_EXCEEDED`) |
| T20D | T20DS05 | Portal link page `/l/$token` → `/l` (token in `sessionStorage`, header `x-portal-link`), draws the link's page for the record through `AppRuntime` without navigation and person menu; "This link has ended" | `portal.linkOpen`, `portal.records.*` with `x-portal-link` |
| T20D | T20DS06 | Client `/settings/portal/links` (feature `portal.links`, design 4.8): list, new link, address shown once with a copy button, revoke; a link from the portal settings page | `portalLinks.list`, `portalLinks.create`, `portalLinks.revoke` |
| T20D | T20DS07 | `e2e/portal/links.spec.ts` and the two pages in `e2e/a11y/portal.spec.ts` | as above |
| T20E | T20ES04, T20ES05 | Client `settings/portal-domain` (counterpart of `settings/domain`: the DNS record to create, state, failing since, expiry), linked from the portal settings page; `e2e/portal/domain.spec.ts` with the hosting mock; the page in `e2e/a11y/portal.spec.ts` | `portalDomains.list`, `portalDomains.request`, `portalDomains.verify`, `portalDomains.remove` |
| T21A | T21AS08 | `ChangesView` (two groups "Needs attention" and "Waiting to be sent"; per item type, record label, time, changed fields; conflicts with both values and "Keep mine" / "Take theirs", then "Send"; refused and old items with reason, "Send again", "Discard") and `OfflineStatus` (four states, `aria-live`); namespace `offlineQueue` | the offline queue of `@erp/runtime` (`pending()`, resolve, send, discard); `records.create`, `records.update`, `records.remove` on replay |
| T21B | T21BS05 | Client `/settings/offline` (settings-menu line for `customize`): consent text before the switch, the window, the roles, the working sets (type, scope, max rows), the devices with revoke; `e2e/offline-settings.spec.ts`; the page in `e2e/a11y` | `offline.settingsGet`, `offline.settingsSet`, `offline.workingSetSet`, `offline.workingSetRemove`, `offline.devicesAll`, `offline.deviceRevoke` |
| T21C | T21CS09 (part) | Offline banner ("Offline, data as of <checkedAt>") on an offline start; the no-connection page `views/offline/no-connection.tsx` | `device.open`, `offline.check` |
| T21C | T21CS12 | `OfflineStatus` and the banner in `views/shell.tsx`; route `/offline` mounting `ChangesView` with the configuration's types and the device's labels, one notice on start linking there; device page `settings/offline-device` (what is kept and how long, turn on, turn off with wipe, "Update now", size, persisted storage, the user's devices with revoke) with a user-menu line; namespace `offline`; the three pages in `e2e/a11y`; the conflict resolved on the changes page in `e2e/pwa/offline-work.spec.ts` | `offline.policy`, `offline.enroll`, `offline.devices`, `offline.deviceRevoke`, `offline.check`; the runtime queue |
| TS9B | TS9BS13 (part) | `TotalsNote.tsx` ("As of {time}" when `computedAt` is more than 60 seconds old; the advice with `role="note"`) used by `figure` and `chart`; the eight catalog texts `blocks:totals.*` | `useTotals` (`computedAt`, `advice`) → `records.totals` |
| TS9B | TS9BS14 (part) | Admin: section "Pre-computed totals" on the tenant page with its actions and a create form | admin `totalsRollups.tenant`, `.create`, `.rebuild`, `.setEnabled` |
| TS9B | TS9BS16 (part) | `e2e/totals/stored-totals.spec.ts` (design section 9) | as above |
| TS9C | TS9CS03 (part) | `TotalsNote` in the four report screen blocks (`report.table`, `report.pivot`, `report.chart`, `report.compare`; themselves deferred with T10B) | `records.totals` (`computedAt`, `advice`) |
| TS9C | TS9CS05 (part) | Admin: section "Reporting copy" on the Operations page | admin `reporting.status` |
| TS9C | TS9CS06 (part) | `e2e/totals/report-stored.spec.ts`: a report page from stored totals equals the live one; preview as a role with a non-reducible rule shows the note; an export says "Data as of" | `records.totals`, `reports.export` |
| TS10S | TS10SS04 | Admin route `/record-type-moves` with menu item "Large record types": list with a state filter, progress, live count and its age, last error in plain words, "Move now" confirmation, cancel, settings form; rows on the tenant page; `e2e/admin/record-type-moves.spec.ts`, `e2e/a11y/record-type-moves.spec.ts` | admin `recordTypeMoves.list`, `prepare`, `confirm`, `cancel`, `retry`, `recordTypeMoves.settings`, `recordTypeMoves.settingsSet` |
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
| T14K | (new) | Settings, Company: each company's pack (name, version, status), "Apply" with what it installs, the notice for a country without a pack; the company form pre-filled with the pack's currency, time zone and fiscal-year default; once a pack is applied the country is fixed (`locked`) and only the pack's start months are allowed (`not_in_pack`) | `money.packs.list`, `money.packs.status`, `money.packs.defaults`, `money.packs.apply` |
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
| TINB (and TINB2-4) | (new) | Inbox page lists leads, not conversations, ordered by latest message; each row: lead name, latest message preview and time, unread count, one icon per platform the person has used (email, WhatsApp, Messenger, Instagram, website chat, test). Clicking a lead opens one timeline of all that lead's conversations across platforms, each message marked with its platform; reply picks the platform. | the lead-centred inbox procedures of TINB (lead list with channels, lead timeline) |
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
| TINB | TINBS11 | Inbox page (owner, 10 December 2026): leads, not conversations, newest message first; each lead with the icons of every platform it used, the latest message, the unread count; filters by channel, assignee, unread; paging | `inbox.leads.list` |
| TINB | TINBS11 | Lead view: the lead's conversations on all platforms as one timeline (each message with its platform icon, direction, author, delivery state); a reply box that answers on the latest platform or a chosen one; mark read; status and assignee of each conversation; "Retry" on a failed message | `inbox.leads.timeline`, `inbox.leads.markRead`, `inbox.messages.send`, `.retry`, `inbox.conversations.setStatus`, `.assign` |
| TINB | TINBS11 | Test channel console: send a message as a customer and see the answer | `inbox.test.receive`, `inbox.messages.list` |

### Track T05 (every sign-in method), added at planning

Parts of design sections 4.7, 4.8 and 9.2 of `docs/design/part-05.md` that the rows T05S14 to T05S16 above do not name one by one. The procedures and routes they call are built and tested by the track.

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| T05 | T05S09 | `apps/client/src/passkey.ts`, the only importer of `@simplewebauthn/browser` (in the catalog, no package uses it yet), loaded by a static split path only from the platform's login and account views so the shell does not grow (K6) | `/api/auth/passkey/*` routes |
| T05 | T05S08a, T05S08b | `login-second-factor.tsx`: the authenticator or backup code step after an emailed code or password, and the enrolment of an enrolment-only session (QR code and secret, first code, then the ten backup codes shown once) | `/api/auth/two-factor/enable`, `/verify-totp`, `/verify-backup-code`; `GET /api/signin/options` (`session: 'pending'`) |
| T05 | T05S07 | `login-password.tsx`: address, emailed code, new password (12 to 128 characters, not the address), "setting a password signs you out everywhere" | `/api/auth/email-otp/request-password-reset`, `/email-otp/reset-password`, `/sign-in/email` |
| T05 | T05S13 | The platform login page shows a refused Google or Microsoft sign-in from the library's error redirect (`onAPIError.errorURL` = `/login`): R-A names the other methods; an unverified address says so | `GET /api/auth/callback/google`, `/callback/microsoft`; `GET /api/signin/options` |
| T05 | T05S04 | The client shell answers `SIGNIN_REQUIRED`: reason `second-factor` leads to the enrolment, `fresh` to `/login?next=<path>`, `policy` shows what the workspace accepts (`methods`, `secondFactor`) | every procedure (`SIGNIN_REQUIRED`), `tenants.handoff` |
| T05 | T05S16 | Catalog texts `auth:*` and `settings:*` in `packages/i18n/locales/en.json` for the screens above, logical `start`/`end` layout, and the literal-text and logical-CSS scans of them (Q5.25) | none |
| T05 | T05S16 | Browser specs of design 9.2: `e2e/signin-password.spec.ts`, `signin-second-factor.spec.ts`, `signin-passkey.spec.ts` (Chromium virtual authenticator), `signin-social.spec.ts` (stand-in on port 12112, which `tools/dev/stack.mjs` then also starts for `e2e`), `signin-policy.spec.ts`, `signin-account.spec.ts`, `e2e/admin/passkey.spec.ts`, and `e2e/a11y` scans of the new screens, within the browser suite's time cap | as in rows T05S14 and T05S15 |

### Track TINB3 (AI replies and takeover), added by TINB3S12

The rows of "Screens for later" in `autobuild/SPEC.md` of track TINB3, as they stand there (owner rule of 9 December 2026, builder rule 16), and the `UI_DEFERRED:` lines of the step reports (TINB3S08's two lines are the two spec rows; TINB3S04 adds one). The procedures they call are built and tested.

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TINB3 | TINB3S08 | AI settings: on or off, persona, hours, prices, topics to avoid, handoff rules; mode per channel | `inbox.ai.settings.get`, `.set`, `inbox.channels.update` |
| TINB3 | TINB3S08 | In the conversation view: AI state, "Take over", "Give back", drafts with approve, edit and discard | `inbox.conversations.takeOver`, `.release`, `inbox.messages.approveDraft`, `.discardDraft` |
| TINB3 | TINB3S04 | In the same AI settings screen: the trade of the playbook (`playbook.trade`: roofing, hvac, plumbing, electrical, remodeling or other) and the switch `playbook.usePriceNorms` ("let the AI quote the trade's typical price ranges") | `inbox.ai.settings.get`, `inbox.ai.settings.set` |
### Track TOAU (OAuth connections), added by TOAUS12

The row of "Screens for later" in `autobuild/SPEC.md` of track TOAU (owner rule of 9 December 2026, builder rule 16). The procedures it calls are built and tested.

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TOAU | TOAUS04 | On a connection: "Connect with <vendor>", status, expiry, reconnect after a failure | connections.oauth.start, connections.oauth.status |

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
| TSCH | TSCHS10 | Scheduling settings: meeting hours by weekday, zone, lengths, buffers, limits; Calendly connection | `schedule.settings.get`, `schedule.settings.set`, `schedule.settings.bind`, `schedule.calendly.connect`, `schedule.calendly.disconnect`, `connections.*` |
| TSCH | TSCHS10 | Book a meeting: free slots by day, pick one, customer details | `schedule.slots`, `schedule.book` |
| TSCH | TSCHS10 | Upcoming bookings with cancel | `schedule.bookings.upcoming`, `schedule.cancel` |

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
| TS9A | TS9AS03 | The CSV export dialog may show "Data as of <asOf>": the moment the exported data reaches when it was read on the reporting copy | `records.exportCsv` (`asOf` in its answer) |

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
| TINB2 | TINB2S07 | Reply box of a WhatsApp conversation: a template picker when the 24-hour window is closed (the catalog hint `inbox_window_closed`), one input per parameter, preview, send; Messenger and Instagram show `inbox_window_closed_chat` | `inbox.messages.send` (`template`), `inbox.whatsapp.templates.list` |
| TINB2 | TINB2S10 | Website chat channel: allowed origins, greeting, key rotation, the snippet with the channel's public key (`externalId`) | `inbox.channels.create` (kind `widget`), `.update`, `inbox.widget.rotateKey` |
| TINB2 | TINB2S16 | Verify mailbox: an `unverified` email channel with its last error, "Check now / Send again", the `state` answered or `rate_limited` | `inbox.channels.list`, `inbox.channels.verify`, `inbox.channels.update` |
| TINB2 | TINB2S08b | Attachments in the conversation view: images inline, other files to download, the not-stored note in the body | `inbox.leads.timeline`, `inbox.messages.list`, `files.info`, `files.download` |
| TINB2 | TINB2S18 | The website chat on a tenant's site (embed script and bubble, TINB2S09's service): start or resume with the start form, greeting, poll the conversation, send text, send a file (upload start, `PUT` to the signed link, send `fileId`), show `429` with `retry-after` | `POST /api/inbox/widget/session`, `POST` and `GET /api/inbox/widget/messages?after=` |
| TINB2 | TINB2S14 | Replying to a lead with a website chat: the server does not pick the chat by itself (`inbox_no_channel`), so the view lets the member choose the conversation | `inbox.messages.send` (`conversationId`), `inbox.leads.timeline` |

### Track TWEM (website chat client), added by TWEMS08

The row of "Screens for later" in `autobuild/SPEC.md` of track TWEM (owner rule of 9 December 2026, builder rule 16). The client is built and tested without a real browser.

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TWEM | the screen's own step | The widget on the customer's website: bubble, panel, start form (before `start`), messages with retry and discard of a failed one, input, upload (`uploadStart` and `fileId` are still missing in the client), greeting, built on `@erp/inbox-widget-client`; the route that serves the script (`dist/widget.js` of `pnpm build:widget`), with its embed snippet and a version in its address. First check of that step, because no real browser ran in TWEM: the built script on a second origin in a real browser (start, send, reply, expired token, `429`) | widget routes of TINB2 |

### Part 49 (buying and intake), added by its design of 23 December 2026

| Track | Step | Screen | Procedures |
| --- | --- | --- | --- |
| TBUY1 | S04 | List of purchase cases by state and person; take, hand over, note a contact | `records.list`, `buying.cases.take`, `.handOver`, `.contacted` |
| TBUY1 | S06, S07 | Calculation while typing, save, send for approval, reasons | `buying.calculations.preview`, `.save`, `.submit` |
| TBUY1 | S08, S09 | Offer, agree, refuse, reopen, take in | `buying.cases.offer`, `.agree`, `.decide`, `.reopen`, `.takeIn`, `.undoIntake` |
| TBUY1 | S10 | Wishes and fitting offers | `buying.matches.list`, `.mark` |
| TBUY1 | S11 | Refusals against the period before | `buying.cases.refusals` |
| TBUY1 | S05 | Staff: stop a module for all tenants | `moduleStops.list`, `.set` |
| TBUY2 | S05 | Value with range, confidence, warning; typed value | `buying.values.estimate`, `.save` |
| TBUY2 | S06, S09 | Comparable units with filters, size, curve, links; bought data | `buying.comparables.list`, `buying.examples.exclude`, `buying.market.fetch` |
| TBUY2 | S07, S08 | Demand, outlook, accuracy of forecasts | `buying.demand.measure`, `buying.outlook.prices`, `buying.forecasts.accuracy` |
| TBUY3 | S06 | Part payment on a case and in an offer | `records.update`, `buying.partPayment.terms` |
| TBUY3 | S07 to S09 | Settlement: documents, lines, approve, record, reverse | `buying.settlements.*` |
| TBUY3 | S05 | Payees: add, confirm, block | `buying.payees.*` |
| TBUY4 | S04, S05 | Consignment agreement, what ends soon, notice, renewal | `buying.consignments.activate`, `.amend`, `.giveNotice`, `.renew`, `.end` |
| TBUY4 | S06 to S09 | Sold, settlement, statement | `buying.consignments.sold`, `.settle`, `.statement` |
| TBUY5 | S03 | Split a supplier bill over units | `buying.bills.preview`, `.allocate`, `.get` |
| TBUY5 | S05 | Units from the lines of a bill | `buying.bills.createUnits` |

### Part 53 (financing and money around a sale), added by its design of 23 December 2026

| Track | Step | Screen | Procedures |
| --- | --- | --- | --- |
| TFIN1 | S05 | Financing plans with versions and rules | `financing.plans.*` |
| TFIN1 | S08 | Calculator and comparison of plans | `financing.offers`, `financing.calculate` |
| TFIN2 | S05 | Application: send, follow, withdraw | `financing.applications.*` |
| TFIN2 | S07 | Income per sale and lender, income rules | `financing.income.*` |
| TFIN3 | S03 | Insurance and guarantee products | `cover.products.*` |
| TFIN3 | S05 | Compare, accept, register, certificate | `cover.compare`, `cover.accept`, `cover.register`, `cover.cancel` |
| TFIN4 | S05 | Load and publish a price list | `configurator.lists.*` |
| TFIN4 | S06 | Configurator | `configurator.check`, `configurator.save`, `configurator.reprice` |
| TFIN8 | S02 | Orders to makers by milestone; the customer's view in the portal | `incoming.create`, `incoming.link`, record pages, `portal.records.*` |
| TFIN5 | S06 | Does the unit qualify; purchase facts; unit and code on a line | `margin.preview`, `margin.facts.*`, `margin.line.setUnit` |
| TFIN6 | S04 | Ask for, receive, use and pay back advances and deposits; unplaced money | `advances.*` |
| TFIN9 | S04 | Jobs to one invoice, combine drafts, credit one job | `invoicing.sources.*` |
| TFIN9 | S06 | Invoice runs | `invoicing.runs.*` |
| TFIN10 | S10 | Payment links, states, refunds, payouts, daily limit | `invoicePayments.*` |
| TFIN7 | S06 | Outside accounting: connect, map, test, blocked entries, comparison | `accounting.*` |
| TFIN11 | S07 | Bank file, proposals, confirm, undo, agreement with the books | `bank.*` |
| TFIN12 | S05 | Margin and ledger per unit; start | `unitStock.*` |

### Part 55 (rental and storage), added by its design of 23 December 2026

| Track | Step (old id) | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TRNT2 | none (never planned as a step) | Billing of a record: rule, lines, coming periods with amounts, pause, end | `recurring.agreements.*`, `recurring.agreements.preview` |
| TRNT2 | none | Periods and their invoices, the list "to decide", tying an old invoice, charges that wait | `recurring.periods.*`, `recurring.bill.make`, `recurring.charges.*` |
| TRNT2 | none | Staff: stop a module for all, with a reason | `moduleStops.list`, `moduleStops.set` |
| TRNT1 | none | Rental with persons, terms, price, clashes, state and coming bills; price lists | `rental.agreements.*`, `rental.terms.*`, `rental.price`, `rental.check`, `rental.offer` |
| TRNT1 | none | Start, extend, exchange the unit, return, on a phone | `rental.start`, `rental.extend`, `rental.exchangeUnit`, `rental.return` |
| TRNT6 | none | On a supplier's bill: per line billable or not, customer, markup, tax, account | `recurring.recharge.candidates`, `recurring.recharge.decide` |
| TRNT3 | none | Handover and return with photos side by side; the customer's link as a code to scan | `rental.condition.*`, `rental.evidence.*` |
| TRNT3 | none | Damage with cost and decision; final bill: preview, make, undo, due or to pay back | `rental.damage.decide`, `rental.finalBill.*`, `rental.close` |
| TRNT4 | none | Take in a set, pieces and measurements, place, labels, photos; tree of places; move with the question for the set there | `storage.intake`, `storage.pieces.set`, `storage.photos.add`, `storage.places.*`, `storage.move` |
| TRNT4 | none | Scan opens the set and its place; count with differences and decisions | `storage.codes.resolve`, `storage.counts.*`, `storage.stockScan` |
| TRNT5 | none | Storage agreement, seasons billed, drafts for a season, renewal | `storage.agreements.*`, `recurring.run` |
| TRNT5 | none | Exchange at the job by scanning; sets that fit a unit and adding one to an offer | `storage.exchange.*`, `storage.fit.*` |

### Part 57 (figures and advice), added by its design of 23 December 2026

| Track | Step | Screen | Procedures |
| --- | --- | --- | --- |
| TFIG1 | S04, S05 | Set up, change, pause and remove a scheduled report, with the next times and periods | `reportSchedules.*` |
| TFIG1 | S07 | What was sent to whom, and why something was not | `reportSchedules.deliveries` |
| TFIG1 | S11 | Staff: stop scheduled mails or summaries for all, with a reason (the shared screen of the stop) | `moduleStops.list`, `moduleStops.set` |
| TFIG6 | S03 | Say what a sale is, with a check | `figures.source.get`, `figures.source.set` |
| TFIG6 | S05 | Edit a plan as a grid of months, copy, spread, make active | `figures.plans.*` |
| TFIG6 | S06 | Plan against result, opening the sales behind a number | `figures.plans.compare`, `records.list` |
| TFIG6 | S07 | What-if values beside the real result | `figures.scenarios.evaluate` |
| TFIG6 | S06 | Block `report.figures`: a named figure on a report page and in the scheduled PDF | the `figures.*` reads |
| TFIG2 | S03, S04 | Results by channel, branch and month; sellers with rank or one's own row | `figures.sales.summary`, `figures.sales.sellers` |
| TFIG2 | S06 | Plan against outcome of a unit, folding out to the entries | `figures.units.outcome` |
| TFIG7 | S04, S05, S06 | Stock by age with value and cost a day, its lists, kinds that stand still | `figures.stock.*` |
| TFIG7 | S02 | The two calculators with their steps | `figures.calculators.turnover`, `figures.calculators.work` |
| TFIG3 | S02 to S05 | Hours and shares with their entries, open and unbilled work, parts against target | `figures.work.*` |
| TFIG8 | S02 | Confirm which customers and suppliers are own companies | `figures.group.ownParties.*` |
| TFIG8 | S05 | Group statement with each company, what was taken out, and what does not match | `figures.group.incomeStatement`, `figures.group.internalEntries` |
| TFIG4 | S02, S06 | Advice by rule with evidence; dismiss, remind later, done; set the limits | `figures.advice.list`, `figures.advice.decide`, `settings.module.*` |
| TFIG9 | S05 | Own sales against the statistic, with period, market number and source | `figures.statistic.*` |
| TFIG9 | S04 | Staff: state of each series, fetch now | `tradeStatistics.status`, `tradeStatistics.fetchNow` |
| TFIG5 | S02 | Search help, read an article, help for this page or error | `help.search`, `help.get`, `help.forPlace` |
| TFIG5 | S06 | List of first steps | `help.steps.list`, `help.steps.mark` |
