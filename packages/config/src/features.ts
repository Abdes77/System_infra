// The feature keys of docs/ARCHITECTURE.md section 10 with what each gives. `pnpm seed:platform`
// copies them into `platform.features`; a key is on for a tenant only through its plan or an override. Every block
// and API procedure names one (`pnpm check` runs `feature-keys`). A key added later starts off:
// no plan has it until one is given it. Browser-safe; `@erp/api-contract` re-exports it.
// The keys alone are in `./feature-keys.ts`. The client reads only those: `pnpm bundle:report`
// refuses a first load that holds a text of this file (`featureTextsInShell`).
import type { FeatureKey } from './feature-keys.ts';

export interface FeatureInfo {
  /** Matches `FEATURE_PATTERN`; a key that is not in `./feature-keys.ts` does not compile. */
  key: FeatureKey;
  /** What the feature gives, for staff (platform data, not shown to tenants). */
  description: string;
}

export const FEATURES = [
  {
    key: 'core',
    description: 'Records, pages, navigation, members, billing: what every workspace has',
  },
  {
    key: 'builder',
    description: 'Changing the configuration in the workspace: drafts, publishing, rollback',
  },
  {
    key: 'admin.core',
    description: 'The staff API of the admin app: tenants, templates, upgrades, overrides, support',
  },
  {
    key: 'editor.visual',
    description: 'The drag-and-drop page editor next to the tree editor (R57); off unless granted',
  },
  {
    key: 'records.csv',
    description: 'Export the records a user sees as CSV and import a CSV file into a record type',
  },
  {
    key: 'records.pdf',
    description:
      'Download one record as a PDF laid out from the page that shows it, through the block print renderer',
  },
  {
    key: 'ai.chat',
    description:
      'Chat block that answers read-only questions about the records a user may read (R60); off unless granted',
  },
  {
    key: 'domains.custom',
    description:
      'The workspace answers on its own domain after the DNS record is verified (R61); off unless granted',
  },
  {
    key: 'records.search',
    description:
      'Search across all record types from the app shell; shows only the records and fields a user may see; off unless granted',
  },
  {
    key: 'builder.role_preview',
    description: "Look at the app as a role in the builder's preview; off unless granted",
  },
  {
    key: 'builder.role_apps',
    description: 'A home page, an order and blocks per role in the builder; off unless granted',
  },
  {
    key: 'builder.theme',
    description:
      'A theme the workspace edits: name, colours, logo and app icon; off unless granted',
  },
  {
    key: 'calendar.view',
    description:
      'Calendar block: records of up to three record types by a date field in a month, week or agenda view; off unless granted',
  },
  {
    key: 'records.history',
    description:
      'The history of a record: who changed which field when, only for the records and fields a user may see now; off unless granted',
  },
  {
    key: 'files.attachments',
    description:
      'Files attached to records: upload to object storage, checked by their first bytes and scanned for malware before anyone downloads them; off unless granted',
  },
  {
    key: 'device.copy',
    description:
      'Keep a sealed copy of what a user has seen on their device, so the next start shows the last screen at once; off unless granted',
  },
  {
    key: 'staff',
    description:
      "Tenant entitlement for the platform owner's own workspace; no plan has it, it is switched on by an override only",
  },
  {
    key: 'connectors.core',
    description: 'Settings, Connections: accounts of outside systems for workflows',
  },
  {
    key: 'connectors.http',
    description:
      'The http connector: calls to one HTTPS host the tenant names, with no, bearer, basic or header authentication; off unless granted',
  },
  {
    key: 'connectors.slack',
    description:
      'The slack connector: posts messages through a Slack incoming webhook; off unless granted',
  },
  {
    key: 'org.units',
    description:
      'Org units (branches, departments, teams) and groups of members, with their settings pages; off unless granted',
  },
  {
    key: 'access.rules',
    description:
      'Rules by unit, colleague or link: scopes by org unit and group, link rules and the org unit field type in the builder; what is published applies whatever the key; off unless granted',
  },
  {
    key: 'workflows.core',
    description:
      'Workflows in the builder: record and button triggers, every step but approvals and connectors, run history; off unless granted',
  },
  {
    key: 'workflows.schedule',
    description: 'Workflows started on a schedule; off unless granted',
  },
  {
    key: 'workflows.incoming',
    description: 'Workflows started by an incoming call to their own address; off unless granted',
  },
  {
    key: 'workflows.approvals',
    description: 'The approval step of a workflow and the Approvals page; off unless granted',
  },
  {
    key: 'workflows.connectors',
    description:
      'The workflow step that calls a connection (with connectors.core and the connector key); off unless granted',
  },
  {
    key: 'notifications.inbox',
    description:
      'The bell, the inbox and the notification settings; without it no notification is created for the workspace; off unless granted',
  },
  {
    key: 'notifications.email',
    description:
      'The email channel of notifications: one email per notification or a daily digest, as each person chooses; off unless granted',
  },
  {
    key: 'notifications.push',
    description:
      'The push channel of notifications: a short neutral alert on the devices a person switched on; off unless granted',
  },
  {
    key: 'records.comments',
    description:
      'Comments on a record with replies and @mentions, and the timeline of comments and entries; off unless granted',
  },
  {
    key: 'records.formulas',
    description:
      'Computed fields, default values, show-when conditions, validation rules and number patterns: editing them and the formula procedures; off unless granted',
  },
  {
    key: 'email.domains',
    description:
      "Email from the workspace's own domain: sending domains, senders, email settings, the email log and suppressions; off unless granted",
  },
  {
    key: 'design.packs',
    description:
      'A workspace chooses its own design pack instead of the platform default; off unless granted',
  },
  {
    key: 'print.templates',
    description:
      "Print templates, their preview, PDFs made on the server and the person's files; off unless granted",
  },
  {
    key: 'print.emails',
    description: 'E-mail templates and their preview; off unless granted',
  },
  {
    key: 'inbox.core',
    description:
      'The unified inbox (conversations): its channels, conversations and messages, procedures and jobs; off unless granted',
  },
  {
    key: 'inbox.email',
    description:
      'The email channel of the inbox: a mailbox read and answered by the workspace; off unless granted',
  },
  {
    key: 'inbox.test',
    description:
      'The test channel of the inbox: messages staged without a provider, to try the inbox; off unless granted',
  },
  {
    key: 'inbox.whatsapp',
    description:
      'The WhatsApp channel of the inbox: a WhatsApp Business number through the Cloud API, its templates and media; off unless granted',
  },
  {
    key: 'inbox.meta',
    description:
      'The Messenger and Instagram channels of the inbox: a Facebook Page and its linked Instagram account; off unless granted',
  },
  {
    key: 'inbox.widget',
    description:
      'The website chat channel of the inbox: the chat widget a workspace puts on its own site; off unless granted',
  },
  {
    key: 'tenant_restore',
    description:
      'Staff may restore this one tenant to a past moment (preview, start, the staff job, the command); off unless staff switch it on for the tenant',
  },
  {
    key: 'billing.self_service',
    description:
      "The billing user changes the workspace's plan and seats in the app: the public plans with their prices, a preview of the amount, the change; off unless granted",
  },
  {
    key: 'signin.methods',
    description:
      "The workspace's own sign-in page offers and accepts the sign-in methods the deployment has switched on (password, passkey, Google, Microsoft, authenticator) and offers 'Stay signed in'; a saved sign-in policy keeps its own methods without it; off unless granted",
  },
  {
    key: 'signin.policy',
    description:
      'Admins of the workspace set its sign-in policy: accepted methods, second factor, session limits; a saved policy stays in force without it; off unless granted',
  },
  {
    key: 'signin.sso',
    description:
      'Single sign-on of the workspace: verified domains, OIDC and SAML connections and the SSO routes; a saved policy that relies on it keeps it; off unless granted',
  },
  {
    key: 'signin.scim',
    description: 'Directory provisioning: SCIM tokens and /api/scim/v2; off unless granted',
  },
  {
    key: 'offline.use',
    description:
      "Use the app without a connection: an enrolled device keeps the tenant's working sets and the user's changes for a set number of days and sends the changes when the connection returns; off unless granted",
  },
  {
    key: 'views.core',
    description: 'Saved views over one record type, used by blocks; off unless granted',
  },
  {
    key: 'settings.module',
    description:
      'Module settings: read and change the typed settings modules declare, per workspace; off unless granted',
  },
  {
    key: 'connectors.oauth',
    description:
      'OAuth 2 sign-in of connections to outside systems (authorization code with PKCE, client credentials, refresh); off unless granted',
  },
  {
    key: 'schedule.core',
    description:
      'Meeting scheduling: the booking binding, meeting rules, free slots and bookings; off unless granted',
  },
  {
    key: 'schedule.calendly',
    description:
      'Calendly for meeting scheduling: the connection and its invitee events as bookings; off unless granted',
  },
  {
    key: 'schedule.calendars',
    description:
      'Google or Microsoft calendar for meeting scheduling: busy times and booked meetings in the calendar; off unless granted',
  },
  {
    key: 'reports.pages',
    description:
      'Report pages: parameters, tables, pivot tables, charts, comparisons and lists of totals; off unless granted',
  },
  {
    key: 'reports.export',
    description:
      'Exports of a report page to a PDF or a spreadsheet, made in a job and kept in "My files"; off unless granted',
  },
  {
    key: 'knowledge.core',
    description:
      'The knowledge base: facts about the business kept by administrators and read by AI features; off unless granted',
  },
  {
    key: 'knowledge.crawl',
    description: "Reading the workspace's own website into knowledge facts; off unless granted",
  },
  {
    key: 'inbox.ai.reply',
    description:
      'AI replies in the inbox: the AI answers or drafts replies on the channels set to it, within the AI settings; off unless granted',
  },
  {
    key: 'api.keys',
    description:
      'The API reference page and, with T09A, API keys, the public API under /api/v1 and the apiKeys.* procedures; off unless granted',
  },
  {
    key: 'changes.feed',
    description:
      'The change feed: a signed-in member asks what changed since their cursor and learns only what their own rights let them see, instead of re-reading every list; off unless granted',
  },
  {
    key: 'portal',
    description:
      "The portal of the tenant: its settings and portal users, for the tenant's own customers; off unless granted",
  },
  {
    key: 'portal.links',
    description:
      'Public links of the portal: a member shares one record through a portal role, read-only, until the link ends; off unless granted',
  },
  {
    key: 'portal.domains',
    description: "The portal on the tenant's own domain names; off unless granted",
  },
  {
    key: 'ai.route_eu',
    description:
      'AI requests of this workspace are processed in the EU (Amazon Bedrock, Frankfurt); off unless granted',
  },
  {
    key: 'advertising.funds',
    description:
      'Advertising money: a monthly advertising budget paid in advance, its renewal and its ledger; off unless granted',
  },
  { key: 'workflows.ai', description: 'The AI step in workflows; off unless granted' },
  {
    key: 'money.entities',
    description:
      'Several legal entities in one workspace: the settings page of the legal entities and the legal-entity field type; off unless granted',
  },
  {
    key: 'money.currencies',
    description:
      'Currencies and exchange rates: the Currencies page, manual rates, totals converted to one currency and converted amounts beside money values; off unless granted',
  },
  {
    key: 'money.numbering',
    description:
      'Number patterns per legal entity and fiscal year, and the Numbering page to see and raise counters; off unless granted',
  },
  {
    key: 'ai.builder',
    description:
      'Describe a page, fields or a workflow and get proposed changes to the draft; off unless granted',
  },
  {
    key: 'intake.core',
    description:
      'Bringing data in from files: collect, plan, preview, load and undo an import; off unless granted',
  },
  {
    key: 'payments.tenant',
    description:
      'The workspace takes payments from its own customers through its own Stripe account; off unless granted',
  },
  {
    key: 'access.explain',
    description:
      'An admin asks why a member can or cannot see a record: per role and in total the actions, conditions, link rules and hidden fields; off unless granted',
  },
  {
    key: 'audit.log',
    description: "Tenants' admins read and export the audit log; off unless granted",
  },
  {
    key: 'signin.network',
    description:
      'Members of the workspace sign in and work, and its API keys are used, only from its allowed networks, once a list of ranges is saved; a saved list stays in force without it; off unless granted',
  },
  {
    key: 'ai.history',
    description:
      "The chat keeps each user's conversations for 90 days and shows records, tables and charts in answers; needs ai.chat; off unless granted",
  },
  {
    key: 'datasources.core',
    description:
      'Data sources: rows of an outside system through a connection, for blocks; off unless granted',
  },
  {
    key: 'imports.scheduled',
    description:
      'Scheduled imports: rows of an outside system written as records on a schedule; off unless granted',
  },
  {
    key: 'money.packs',
    description: 'Country packs of the legal entities; off unless granted',
  },
  {
    key: 'experiments.core',
    description:
      "Things of this workspace may be tested, and it takes part in tests of the platform's texts; off unless granted",
  },
  {
    key: 'knowledge.playbooks',
    description:
      'The industry playbook of the workspace: the published one of its trade, with its own sections, in the AI replies; off unless granted',
  },
  {
    key: 'assistant.files',
    description:
      'Files given to the assistant, which reads them for one day; works only with files.attachments; off unless granted',
  },
  {
    key: 'assistant.screens',
    description:
      "Screens made of blocks for the assistant: figures, charts and lists put together on request, shown with the viewer's own rights; off unless granted",
  },
  {
    key: 'webhooks.core',
    description:
      "Outgoing webhooks: the workspace's events, sent signed to its own addresses with the rights of one role; off unless granted",
  },
  {
    key: 'totals.rollups',
    description:
      'Totals of large record types answered from stored totals kept up to date in the background',
  },
  {
    key: 'intake.pipedrive',
    description:
      "Reading a customer's lists from Pipedrive for an import, with a pasted token and never writing; off unless granted",
  },
  {
    key: 'intake.airtable',
    description:
      "Reading a customer's tables from Airtable for an import, by signing in and never writing; off unless granted",
  },
  {
    key: 'intake.airtable_token',
    description:
      'Connecting to Airtable with a pasted token too, only beside intake.airtable and with the permission of Airtable, never writing; off unless granted',
  },
  {
    key: 'intake.notion',
    description:
      "Reading a customer's tables from Notion for an import, with a pasted token and never writing; off unless granted",
  },
  {
    key: 'intake.jobber',
    description:
      "Reading a customer's lists from Jobber for an import, signed in at Jobber and never writing; off unless granted",
  },
  {
    key: 'ai.actions',
    description:
      'The assistant proposes creating and updating records and starting workflows, which the user confirms; needs ai.history; off unless granted',
  },
  {
    key: 'intake.ai',
    description:
      'Let AI propose what the rules leave open when a file is mapped; off unless granted',
  },
  {
    key: 'advertising.core',
    description:
      "Advertising: the automation behind a workspace's advertisements; needs connectors.core and connectors.oauth; off unless granted",
  },
  {
    key: 'advertising.google',
    description:
      'Advertising on Google Ads, with its sign-in; needs connectors.core and connectors.oauth; off unless granted',
  },
  {
    key: 'advertising.meta',
    description:
      'Advertising on Meta (Facebook, Instagram), with its sign-in; needs connectors.core and connectors.oauth; off unless granted',
  },
  {
    key: 'advertising.microsoft',
    description:
      'Advertising on Microsoft Advertising, with its sign-in; needs connectors.core and connectors.oauth; off unless granted',
  },
  {
    key: 'advertising.tiktok',
    description:
      'Advertising on TikTok, with its sign-in; needs connectors.core and connectors.oauth; off unless granted',
  },
  {
    key: 'advertising.linkedin',
    description:
      'Advertising on LinkedIn, with its sign-in; needs connectors.core and connectors.oauth; off unless granted',
  },
  {
    key: 'advertising.managed',
    description:
      "Advertising through the platform's own manager accounts, for a workspace without an account of its own; needs advertising.core; off unless granted",
  },
  {
    key: 'advertising.text',
    description:
      "Ad texts written by the AI and checked against the advertising platforms' rules before they are used; off unless granted",
  },
  {
    key: 'finance.tax',
    description: 'Tax setup from the country pack and VAT number checks; off unless granted',
  },
  {
    key: 'assistant.core',
    description:
      'The assistant: it runs the actions of the app as the signed-in user, and asks before it saves; works with ai.chat, ai.history and ai.actions; off unless granted',
  },
  {
    key: 'assistant.autosave',
    description:
      "Lets a user switch off the assistant's question before saving; works only with assistant.core; off unless granted",
  },
  {
    key: 'lifecycle.auto_delete',
    description:
      'A closed workspace is deleted by itself after its retention and a notice; staff only, never shown to customers; off unless granted',
  },
  {
    key: 'finance.periods',
    description:
      'Period locks: the settings page where the months of a legal entity are locked and reopened; off unless granted',
  },
  {
    key: 'invoicing.core',
    description:
      'Invoices: drafts, posting with VAT and a gap-free number, credit notes and payments; off unless granted',
  },
  { key: 'assistant.voice', description: 'Speaking to the assistant; off unless granted' },
  {
    key: 'intake.monday',
    description:
      "Reading a customer's boards from monday.com for an import, with a pasted token and never writing; off unless granted",
  },
  {
    key: 'intake.documents',
    description:
      'Read the tables out of a document (PDF, Word, email or text) with AI, to import them; off unless granted',
  },
  {
    key: 'assistant.share',
    description:
      'Sharing a screen of blocks as a link that shows what the viewer may see, or as a PDF copy by e-mail; works only with assistant.screens; off unless granted',
  },
  {
    key: 'intake.google_sheets',
    description:
      'Reading the sheets a person links from Google Sheets for an import, after a sign-in and never writing; off unless granted',
  },
  {
    key: 'intake.google_contacts',
    description:
      "Reading a person's address book from Google Contacts for an import, after a sign-in and never writing; off unless granted",
  },
  {
    key: 'intake.microsoft_contacts',
    description:
      "Reading a person's Outlook contacts for an import, signed in at Microsoft and never writing; off unless granted",
  },
  {
    key: 'automations.trials',
    description:
      'New versions of an automation are tried on a share of the real cases of this workspace, and what became of its cases is counted; off unless granted',
  },
  {
    key: 'automations.replay',
    description:
      'A new version of an automation is tried on past cases of this workspace before it is used, without any effect; off unless granted',
  },
  {
    key: 'personal.layout',
    description:
      "A user's own order of the menu and the blocks, and what they hide, over the app of their role; off unless granted",
  },
  {
    key: 'personal.fields',
    description:
      'Own fields: notes, dates and marks a user adds to records and alone sees; off unless granted',
  },
  {
    key: 'personal.pages',
    description:
      "Own pages: screens a user makes from blocks, shown with the user's own rights; off unless granted",
  },
  {
    key: 'personal.share',
    description:
      'Showing own pages to colleagues and teams, each of whom sees them with their own rights; needs personal.pages; off unless granted',
  },
  {
    key: 'blocks.general',
    description:
      "Building pages from the modules' own lists, operations and settings, with the blocks layout, lines, summary and settings; off unless granted",
  },
  {
    key: 'inbox.ai.leads',
    description:
      'Lead qualification in the inbox: the AI collects the facts of a lead from its conversations and scores it by the qualification settings; off unless granted',
  },
  {
    key: 'access.tags',
    description:
      'Tags and tag rules: tags on fields, and the rules of roles that name a tag, in the builder; what is published applies whatever the key; off unless granted',
  },
  {
    key: 'sites.core',
    description: 'Websites: a public website of the workspace; off unless granted',
  },
  {
    key: 'sites.domains',
    description:
      'Own domains of a website, besides its free address; needs sites.core; off unless granted',
  },
  {
    key: 'sites.edit',
    description: 'Saving a version of a website by hand; needs sites.core; off unless granted',
  },
  {
    key: 'sites.tracking',
    description:
      'The consent question, visits and their figures on websites; needs sites.core; off unless granted',
  },
  {
    key: 'billing.offers',
    description:
      'The billing user goes on with the offer named as the next one, while the present offer runs, in the read-only time after it, and once a plan has ended; off unless granted',
  },
  {
    key: 'sites.plans',
    description:
      'The plans and offers of the platform on a website, with the link to signup; only for the site of the platform itself (staff); needs sites.core; off unless granted',
  },
] as const satisfies readonly FeatureInfo[];

/** Does not compile while a key of `./feature-keys.ts` has no entry above; the error names it. */
export type EveryKeyHasText<
  K extends never = Exclude<FeatureKey, (typeof FEATURES)[number]['key']>,
> = K;
