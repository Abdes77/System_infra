// The registries of the isolation suite (packages/server/test/isolation): what the generator
// cannot derive from the contract and the catalog. One file per procedure group of the tenant
// contract (`records.ts` for `records.*`, ...) exports `procedures`, `platform-api.ts`
// exports `functions`, and `portal.ts` exports `portalProcedures` (the portal contract). The suite loads every file of this folder, so a later step adds a file
// or an entry here without touching the suite; a procedure or function without an entry fails it.

/** The ids of one tenant of the isolation world, as the suite seeded it. */
export interface TenantIds {
  tenantId: string;
  /** `<subdomain>.<APP_DOMAIN>`. */
  host: string;
  subdomain: string;
  /** The active custom name of `siteId` (`platform.site_domains`); it holds the sentinel. */
  siteHost: string;
  /** A website of this tenant alone (TWS1S09), live, with a version before the live one. */
  siteId: string;
  /** A version of `siteId` that is neither live nor the one before, approved for a test; it holds the sentinel. */
  siteVersionId: string;
  /** The SHA-256 of the content of `siteVersionId`. */
  siteVersionSha: string;
  /** Read again before every call: the `rev` of `siteId`. */
  siteRev: number;
  /** A `clean` PNG of the owner (kind `attachment`, bytes stored) that no record holds; its name carries the sentinel. */
  siteFileId: string;
  /** What a stranger sent to `siteId`, suspect and without a lead (TWS8S04n); it holds the sentinel. */
  siteEntryId: string;
  /** The owner: holds every grant and every right on both record types. */
  ownerId: string;
  /** A member (user id) besides the owner. */
  memberId: string;
  /** A member (user id) a call may remove. */
  spareId: string;
  /** The `auth.member` row of `memberId`. */
  memberRowId: string;
  /** An open invitation of the tenant. */
  invitationId: string;
  /** An `auth.subscription` row of the tenant. */
  subscriptionId: string;
  /** The owner's email address (`auth.user.email`). */
  ownerEmail: string;
  /** The token of a session of the owner on the tenant's host (`auth.session.token`). */
  sessionToken: string;
  /** An `auth.verification` row of the tenant's owner, valid for a day. */
  verificationId: string;
  /** The identifier of `verificationId`: `k1-code:<tenantId>`. */
  verificationIdentifier: string;
  /** A signup (`platform.signups`) of the owner, status `started`. */
  signupId: string;
  /** A record type with the same id in every tenant, as two tenants on one template have. */
  sharedTypeId: string;
  /** The text field of `sharedTypeId` that labels its records (same id in every tenant). */
  nameFieldId: string;
  /** A text field of `sharedTypeId` marked `unique` (same id in every tenant). */
  uniqueFieldId: string;
  /** A text field of `sharedTypeId` with `autoNumber` (same id in every tenant). */
  numberFieldId: string;
  /** An `attachment` field of `sharedTypeId` (same id in every tenant); `recordId` holds `attachmentFileId` in it. */
  attachmentFieldId: string;
  /** A record type of this tenant alone. */
  typeId: string;
  /** A field of this tenant alone (on `typeId`). */
  fieldId: string;
  /** A page of this tenant alone. */
  pageId: string;
  /** A role of this tenant alone. */
  roleId: string;
  /** A record of `sharedTypeId`. */
  recordId: string;
  /** A second record of `sharedTypeId`, which a call may remove. */
  spareRecordId: string;
  /** A stored file (the logo). */
  fileId: string;
  /**
   * A completed attachment file (`tenant.file_objects`, kind `attachment`, status `clean`: the
   * world writes the scanner's verdict) of the owner, held by `recordId` in its field
   * `attachmentFieldId` (part 03).
   */
  attachmentFileId: string;
  /** An upload of the owner whose bytes are stored and which is not completed (`uploading`). */
  uploadingFileId: string;
  /** A completed upload of the owner (`scanning`, bytes stored) whose scan was never queued; no record holds it. */
  unscannedFileId: string;
  /** A `clean` attachment of the owner created two days ago that no record holds: the sweep removes it. */
  staleFileId: string;
  /**
   * A `clean` file of kind `intake_file` of the owner, bytes stored, that no record holds (part 40).
   * No swapped K1 input: `files.pending` lists kind `attachment` only, so a swap would prove nothing;
   * its cases are in `isolation/kept-files.test.ts`.
   */
  keptFileId: string;
  /** A `clean` upload of the owner that no record holds, handed to the assistant and read (`tenant.assistant_files`); its name and line carry the sentinel. */
  assistantFileId: string;
  /** The file id of a row of `tenant.assistant_files` past its expiry: `assistant.files.sweep` deletes it. */
  expiredAssistantFileId: string;
  /** A row of `tenant.staff_access` (a support sign-in into the tenant), its staff name the sentinel. */
  staffAccessId: string;
  /** An `http` connection of this tenant alone, with a secret (`connections.*`). */
  connectionId: string;
  /**
   * A connection of this tenant alone of the fake code-flow connector `oauth_probe`
   * (`defineFakeOAuthConnector`, host `oauth-probe.example.test`; `connections.oauth.*`).
   */
  oauthConnectionId: string;
  /**
   * A published data source of this tenant alone, for every member; it names the key of
   * `connectionId` (`x_<subdomain>`), and its name and path carry the sentinel (`dataSources.rows`).
   */
  dataSourceId: string;
  /**
   * A paused scheduled import of the owner (`importSchedules.*`), over `connectionId` into
   * `sharedTypeId`; its name carries the sentinel.
   */
  importScheduleId: string;
  /** Read again before every call: the `version` of `importScheduleId`. */
  importScheduleVersion: number;
  /** A test channel of this tenant alone (`inbox.channels.*`), its route claimed, its secret sealed. */
  inboxChannelId: string;
  /** Read again before every call: the `version` of `inboxChannelId`. */
  inboxChannelVersion: number;
  /** A WhatsApp channel of this tenant alone, made through its own connection (TINB2S10). */
  inboxWaChannelId: string;
  /** A `whatsapp_cloud` connection of this tenant whose number no channel uses yet. */
  inboxWaSpareConnectionId: string;
  /** The number (`phoneNumberId`) of `inboxWaSpareConnectionId`. */
  inboxWaSpareNumber: string;
  /** A widget channel of this tenant alone (its key and signing secret made by the server). */
  inboxWidgetChannelId: string;
  /** Read again before every call: the `version` of `inboxWidgetChannelId`. */
  inboxWidgetChannelVersion: number;
  /** The lead record the ingest made for the customer of the tenant's first inbound message. */
  inboxLeadId: string;
  /** The lead of a second customer who wrote on the test channel. */
  inboxOtherLeadId: string;
  /** The open suggestion (`conversation_key`) that `inboxLeadId` and `inboxOtherLeadId` are one. */
  inboxSuggestionId: string;
  /** The conversation record of that message (the lead's, on the test channel). */
  inboxConversationId: string;
  /** Read again before every call: the `version` of `inboxConversationId`. */
  inboxConversationVersion: number;
  /** The message record of that inbound message (`stored`). */
  inboxMessageId: string;
  /** An outbound message of the conversation whose send failed (`failed`). */
  inboxFailedMessageId: string;
  /**
   * The website source of this tenant alone (`knowledge.sources.*`), seeded `ready` with plain SQL
   * (no crawl queued); its host is `www.<subdomain>.example.com`.
   */
  knowledgeSourceId: string;
  /** Read again before every call: the `version` of `knowledgeSourceId`. */
  knowledgeSourceVersion: number;
  /** A fact of this tenant alone (`knowledge.items.*`), written by a person; it names the tenant. */
  knowledgeItemId: string;
  /** Read again before every call: the `version` of `knowledgeItemId`. */
  knowledgeItemVersion: number;
  /** A published configuration version; tenant B has versions tenant A does not have. */
  version: number;
  /** Read again before every call: the open draft's `rev`. */
  draftRev: number;
  /** Read again before every call: the newest published version. */
  latestVersion: number;
  /** Read again before every call: the `version` of `recordId`. */
  recordVersion: number;
  /** An org unit of this tenant alone; `memberId` belongs to it. */
  orgUnitId: string;
  /** Read again before every call: the `version` of `orgUnitId`. */
  orgUnitVersion: number;
  /** A group of this tenant alone, key `k1_group` in every tenant; `memberId` is in it. */
  groupId: string;
  /** Read again before every call: the `version` of `groupId`. */
  groupVersion: number;
  /** A `system.test` notification of the owner about `recordId` (its label carries the sentinel). */
  notificationId: string;
  /** The endpoint of the owner's push subscription (a listed host; it carries the sentinel). */
  pushEndpoint: string;
  /** The id of that push subscription. */
  pushSubscriptionId: string;
  /** A published workflow of this tenant alone: a button on `sharedTypeId`, one `notify` step. */
  workflowId: string;
  /** A run of `workflowId` (the owner's click on `recordId`), status `running`. */
  runId: string;
  /** The one step run of `runId`, status `queued` until the job `workflows.step` runs it. */
  stepRunId: string;
  /** An open approval of `runId` (step run `stepRunId`); the owner is its one assignee. */
  approvalId: string;
  /** An incoming-call hook of `workflowId`. */
  hookId: string;
  /**
   * A comment of the owner on `recordId` (`comments.create`); its body holds the sentinel and a
   * mention token of `memberId`.
   */
  commentId: string;
  /**
   * A print template of this tenant alone (part 10): a page whose root is `print.document` over
   * `sharedTypeId` with a `print.field` of `nameFieldId`; its title carries the sentinel.
   */
  printPageId: string;
  /** An e-mail template of this tenant alone: a page whose root is `email.document` over `sharedTypeId`; its title carries the sentinel. */
  printEmailPageId: string;
  /** The `version` of the tenant's `portal_settings` row (an enabled row whose title carries the sentinel; version 1 as seeded; the `portalSettings.set` entry reads it again before its call). */
  portalSettingsVersion: number;
  /** An `invited` portal user of the tenant (`tenant.portal_users`); its name and address carry the sentinel. */
  portalUserId: string;
  /** Read again before every `portalUsers.update` (its entry's `prepare`): the `version` of `portalUserId`, 1 as seeded. */
  portalUserVersion: number;
  /** The tenant's default portal host, `portalHostFor(subdomain)`: `<subdomain>.<portal domain>` (T20AS14). */
  portalHost: string;
  /**
   * An `active` portal user of the tenant, signed in on `portalHost` as the world was built (its
   * session is the tenant's `portal`); its name and address carry the sentinel (T20AS14).
   */
  portalActiveUserId: string;
  /**
   * The portal role `portalActiveUserId` holds, of this tenant alone (its name carries the sentinel):
   * of `sharedTypeId` it reads and changes `portalRecordId` and what the portal user made, removes
   * what they made, and creates.
   */
  portalRoleId: string;
  /** The record of `sharedTypeId` the portal user `portalActiveUserId` stands for: `recordId`. */
  portalRecordId: string;
  /** A page of this tenant alone, kept for `portalRoleId`, with a required `id` parameter `item` (T20DS03a). */
  portalLinkPageId: string;
  /** An active public link (`tenant.portal_links`) of the owner to `portalRecordId`, through `portalRoleId` and `portalLinkPageId`; its note carries the sentinel (T20DS03a). */
  portalLinkId: string;
  /** A `queued` print output of the owner for `recordId` from `printPageId` (`tenant.print_outputs`). */
  printOutputId: string;
  /**
   * A kept voice recording of the owner (`tenant.voice_recordings`, TAS3S05) with its file row and
   * its sound. Each tenant has a second one past its day, which the sweep would remove.
   */
  voiceRecordingId: string;
  /** A `running` CSV import of the owner into `sharedTypeId`, with one chunk (`tenant.imports`). */
  importId: string;
  /**
   * An open intake project of the owner (`tenant.intake_projects`, part 40), its name holding the
   * sentinel. `seedIntake` of isolation/world.ts, called with these ids, puts it and everything in
   * it back as it was seeded.
   */
  intakeProjectId: string;
  /** The `collect` run of `intakeProjectId`, finished (`done`). */
  intakeRunId: string;
  /** The uploaded file of `intakeProjectId` (`tenant.intake_sources`, state `uploaded`). */
  intakeSourceId: string;
  /**
   * The `tenant.file_objects` row of `intakeSourceId`: kind `intake_source`, status `scanning`,
   * uploaded by the owner, its bytes (a small CSV with the sentinel) in the store.
   */
  intakeFileId: string;
  /**
   * The key of the one table staged in `intakeProjectId` (`object` of the procedures, `source` of
   * a plan): `<subdomain> contacts`, with one row that holds the sentinel.
   */
  intakeObjectKey: string;
  /**
   * A report page of this tenant alone (part 10, T10B): variables `from` and `to` (dates), a
   * `report.params` period, a `report.table` of `sharedTypeId` grouped by `nameFieldId` and ranged
   * on `createdAt`, and a `report.export`; its title carries the sentinel.
   */
  reportPageId: string;
  /** A `queued` report output of the owner from `reportPageId`, format `pdf`. */
  reportPdfOutputId: string;
  /** A `queued` report output of the owner from `reportPageId`, format `xlsx`. */
  reportXlsxOutputId: string;
  /** A link the owner shared (`tenant.shared_screens`), nobody mailed; its title, note and screen carry the sentinel. */
  sharedScreenId: string;
  /** A second such link of the owner, which `screens.sharedRevoke` takes back. */
  spareSharedScreenId: string;
  /**
   * A link of the owner to be mailed to `link.<sentinel>@example.test`, `queued` without the event
   * of its job; its address, title, note and a text carry the sentinel.
   */
  sharedScreenMailId: string;
  /** Such a copy, to `copy.<sentinel>@example.test`, with the owner's rights of the seeding. */
  sharedScreenCopyId: string;
  /** A page the owner made for themselves (`tenant.personal_pages`, part 47); its title and screen carry the sentinel. */
  personalPageId: string;
  /** A second such page of the owner, which a call may remove. */
  sparePersonalPageId: string;
  /**
   * An active offline device of the owner (`tenant.offline_devices`, part 21); its label carries
   * the sentinel. The tenant allows offline use (`tenant.offline_settings`).
   */
  offlineDeviceId: string;
  /**
   * A booking of the tenant's schedule (TSCHS09): the owner booked it through `schedule.book` when
   * the world was built (a record of the CRM booking type and its `confirmed` hold).
   */
  scheduleBookingId: string;
  /** A slot id `schedule.book` takes: one `schedule.slots` offered; `prepare` takes a fresh one. */
  scheduleSlotId: string;
  /** Read again before every call: the `version` of the tenant's schedule settings. */
  scheduleSettingsVersion: number;
  /** A `calendly` connection of this tenant alone, its token sealed; no link made with it. */
  scheduleCalendlyConnectionId: string;
  /**
   * The payment account of the tenant (`platform.payment_accounts`, TWS9S02), state `ready`:
   * `k1acct_<the tenant id without dashes>`.
   */
  paymentAccountId: string;
  /**
   * A payment of the tenant that was paid ten days ago (`tenant.payments`, TWS9S07), on
   * `paymentAccountId`, its reference holding the sentinel; the stand-in for Stripe does not know it.
   */
  paymentId: string;
  /** A `google_calendar` connection of this tenant alone, not signed in and not linked. */
  scheduleCalendarConnectionId: string;
  /** The id of a calendar of the tenant's Google account; it carries the sentinel. */
  scheduleCalendarId: string;
  /** The tenant's default legal entity (`tenant.legal_entities`), its name holding the sentinel. */
  entityId: string;
  /** Read again before every call: the `version` of `entityId`. */
  entityVersion: number;
  /**
   * A Swedish `vat` registration of `entityId` (`tenant.tax_registrations`), version 1, seeded with
   * plain SQL (the entity has no country pack yet); its VAT number is the sentinel.
   */
  taxRegistrationId: string;
  /**
   * A draft invoice of `entityId` with one line, to a person (T15IS04); the buyer's name and the
   * line's text carry the sentinel. It is calculated once the entity has its country pack.
   */
  invoiceId: string;
  /**
   * A posted invoice of `entityId` with one line (T15IS09), brought there with plain SQL as the
   * entity has no country pack; the buyer's name and the line's text carry the sentinel.
   */
  postedInvoiceId: string;
  /** A payment of `postedInvoiceId` (T15IS10); its reference and its note carry the sentinel. */
  invoicePaymentId: string;
  /**
   * The day of the tenant's manual USD to SEK `spot` rate (`tenant.exchange_rates`), the key the
   * tenant's rate has and the other tenant's has not: A's and B's days differ. B's rate is 99.
   */
  manualRateDay: string;
  /**
   * A stored chat conversation of the owner (T13DS03a): the owner asked through `ai.converse` when
   * the world was built; its title (the question) carries the sentinel.
   */
  aiConversationId: string;
  /** The message id of the owner's question in `aiConversationId` (a retry answers it again). */
  aiMessageId: string;
  /**
   * A second stored conversation of the owner (T13DS03b), so `ai.conversationRemove` has one to
   * name in each tenant without removing the one the other procedures use.
   */
  aiSpareConversationId: string;
  /**
   * A change the assistant proposed to the owner in `aiConversationId` (T13BS03B): a new record of
   * the shared type, for `ai.actionConfirm`.
   */
  aiProposalId: string;
  /** A second one of the same answer, for `ai.actionDismiss`. */
  aiSpareProposalId: string;
  /**
   * A turn of the assistant (TAS1S04) of the owner that is done; its answer is the one to
   * `aiMessageId` in `aiConversationId`, whose id it has, as every ended turn.
   */
  assistantTurnId: string;
  /** A turn of the owner that is `working` and held by no call; its text carries the sentinel. */
  assistantWorkingTurnId: string;
  /** An active API key of this tenant alone (`tenant.api_keys`) that acts as `roleId`; its name carries the sentinel. */
  apiKeyId: string;
  /** A single sign-on connection of this tenant alone (`signin.sso*`): OIDC, `draft`, its secret sealed. */
  ssoConnectionId: string;
  /** A directory token of this tenant alone (`signin.scimToken*`), not revoked when the world is built. */
  scimTokenId: string;
  /** A directory group of this tenant alone (`signin.directory*`), without members or an entry in the map. */
  directoryGroupId: string;
  /**
   * An active webhook endpoint of this tenant alone (T09ES04), acting as the owner's role; its
   * name and address carry the sentinel, its secret is sealed.
   */
  webhookEndpointId: string;
  /** A `failed` delivery of `webhookEndpointId` about `recordId`. */
  webhookDeliveryId: string;
  /** A second endpoint of the tenant, `paused`, with one `held` delivery about `recordId`. */
  webhookPausedEndpointId: string;
  /** An open offer of the tenant to the shelf of learned import profiles; its text is the sentinel. */
  intakeOfferId: string;
}
export type IdKind = keyof TenantIds;

/**
 * One procedure of the tenant contract; in `portal.ts`, which exports `portalProcedures`, one
 * procedure of the portal contract, called as the tenant's signed-in portal user on its portal host.
 */
export interface ProcedureEntry {
  /** A valid call as the tenant whose ids are given (undefined for a procedure without input). */
  input: (ids: TenantIds) => unknown;
  /**
   * The ids the input carries, swapped for tenant B's: key = the id of tenant A that `input`
   * reads, value = the id of tenant B that replaces it. One case per entry.
   */
  swap: Partial<Record<IdKind, IdKind>>;
  /** HTTP statuses the valid call as tenant A may answer; default `[200]`. */
  valid?: number[];
  /**
   * Brings tenant A into the state the valid call needs (an open draft, say), through calls of
   * A's owner (in `portal.ts`: of the portal API, as A's portal user); the ids are read again
   * after it.
   */
  prepare?: (call: PrepareCall, ids: TenantIds) => Promise<void>;
}
/** A call of a procedure as tenant A's owner, on A's host; in `portal.ts` as A's portal user. */
export type PrepareCall = (path: string, input?: unknown) => Promise<{ status: number }>;
export type ProcedureInputs = Record<string, ProcedureEntry>;

/** One argument of a `platform_api` function, in SQL order. */
export interface PlatformArg {
  /** The SQL type the parameter is cast to. */
  type:
    | 'uuid'
    | 'uuid[]'
    | 'text'
    | 'text[]'
    | 'int'
    | 'bigint'
    | 'jsonb'
    | 'timestamptz'
    | 'timestamptz[]'
    | 'float8'
    | 'boolean'
    | 'date';
  /** The value of a valid call as the tenant whose ids are given. */
  value: (ids: TenantIds) => unknown;
  /** The id of tenant A that `value` reads; swapped for each id of tenant B in `swap`. */
  id?: IdKind;
  /** The ids of tenant B that replace `id`, one case each. */
  swap?: IdKind[];
}

/** One function of schema `platform_api` that `erp_client` may execute. */
export interface PlatformEntry {
  args: PlatformArg[];
  /**
   * Ids of tenant B the function serves by contract when given one (tenancy.md §3: the functions
   * trust the caller with tenant, signup and host ids). Their answer may carry B's platform row;
   * every other swapped call must answer nothing of B. Nothing of B may change either way.
   */
  trusted?: IdKind[];
}
export type PlatformInputs = Record<string, PlatformEntry>;

/**
 * One `SECURITY DEFINER` function that `erp_client` may not execute (an admin-only one, or one
 * of a tenant database), keyed `<schema>.<function>`: the arguments the attack case of
 * definer-temp-types.test.ts calls it with. Client functions of `platform_api` stay in
 * `functions` (platform-api.ts).
 */
export interface DefinerEntry {
  args: PlatformArg[];
  /** Runs before the calls of the function in the same session, so that the valid one ends well. */
  first?: { sql: string; params: string[] };
}
export type DefinerInputs = Record<string, DefinerEntry>;
