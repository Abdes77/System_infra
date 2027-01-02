// The staff API (docs/ARCHITECTURE.md section 13), under `/api/rpc` of the admin app. Every
// procedure names the feature `admin.core` and one staff permission (`adminProcedure`). Handlers
// live in packages/server-admin; a procedure without one answers 501. No procedure returns record
// data; the ways to it are the download links of `lifecycle.exportLink` (the archive of
// `tenants.export`) and `lifecycle.archiveLink` (a retained file: the audit log, or books kept by law), both audited.
import {
  AI_BUILDER_DESCRIPTION_MAX,
  aiBuilderProposalSchema,
  conflictDataSchema,
  schemas,
} from '@erp/api-contract';
import { BUILDER_FOCUSES } from '@erp/config';
import { z } from 'zod';
import { advertisingFunds } from './advertising/funds.ts';
import { advertisingManagers } from './advertising/managers.ts';
import { automations } from './automations.ts';
import { finder } from './finder.ts';
import { intakeProfiles } from './intake-profiles.ts';
import { ADMIN_ERRORS, adminProcedure } from './meta.ts';
import { recordTypeMovesContract } from './record-type-moves.ts';
import { STAFF_PERMISSIONS } from './roles.ts';
import { sites } from './sites.ts';
import { views } from './views.ts';

const tenantId = z.object({ tenantId: z.string() });
const opaque = z.record(z.string(), z.unknown());

// The health of a tenant (the fleet section at the end of this file explains the figures).
export const healthStateSchema = z.enum(['ok', 'watch', 'bad']);
export type HealthStateValue = z.infer<typeof healthStateSchema>;

/** Why a tenant is not `ok`; `near_limit` names its metric, its value and its limit. */
export const healthReasonSchema = z.object({
  code: z.enum(['errors_high', 'jobs_failing', 'near_limit', 'inactive', 'unreadable']),
  metric: z.string().optional(),
  value: z.number().optional(),
  limit: z.number().optional(),
});

export const tenantSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  subdomain: z.string(),
  status: z.enum(['active', 'closed']),
  planKey: z.string(),
  /** ISO time the tenant was created (the list sets it). */
  createdAt: z.string().optional(),
  region: z.string().optional(),
  databaseId: z.string().optional(),
  /** `YYYY-MM-DD`: the latest day with `api_calls`; absent when there is none. */
  lastActiveDay: z.string().optional(),
  /**
   * The tenant's health snapshot (`tenants.list` sets it; codes and numbers only); `null` when it
   * has none yet.
   */
  health: z
    .object({ state: healthStateSchema, reasons: z.array(healthReasonSchema) })
    .nullable()
    .optional(),
});

/**
 * A workspace's subscription that is over or set to end, as the database says it (`workspace_end`,
 * migration 5990). Absent in an answer: it goes on, or there never was one. The billing state says `active` until access ends, then `shut`.
 */
export const subscriptionEndSchema = z.object({
  /** It is over. False while a debt decides, also when every subscription is over by then. */
  ended: z.boolean(),
  /**
   * `ended`: the last paid day, null when none is known (the workspace stays open). Else the planned last
   * day; null when every subscription is over but a debt decides.
   */
  at: z.string().nullable(),
  /** Somebody asked for the end of the subscription that was over last. Absent: an older server. */
  cancelled: z.boolean().optional(),
  /** The day access ends or ended; absent while it has none (`held`, a debt, an unknown day, closed). */
  openUntil: z.string().optional(),
  /** The same without the dates staff gave. */
  ownUntil: z.string().optional(),
  /** True: it stays open until the customer was told of the end. Absent otherwise. */
  held: z.boolean().optional(),
  /**
   * Of an open workspace whose subscription is set to end (`at`). True: staff closed it, and what that closing set
   * is not taken back yet, so this end may be no cancellation. False: it is none of a closing. Absent: over, closed,
   * or an older server.
   */
  closing: z.boolean().optional(),
});
export type SubscriptionEnd = z.infer<typeof subscriptionEndSchema>;

/**
 * How long the data of a workspace is kept that is closed (a trial too) or whose subscription ended. Absent
 * for every other one, from an older server, and while a running deletion has removed some of it.
 */
export const keptDataSchema = z.object({
  /** The days that count: 90, 30 for a trial that never paid, or more when somebody chose more. */
  days: z.number().int(),
  /**
   * The day the data is kept until, of a closed one never before `days` after its last paid day; null while it
   * is not known, access has no end yet, or a deletion failed that had removed some of it.
   */
  until: z.string().nullable(),
  /**
   * The day of a deletion that waits for it; null without one, while it is paused or waits for something
   * else (open refunds, prepaid advertising money), and while its email, which has to go out 7 days before,
   * did not.
   */
  pending: z.string().nullable(),
  /** The key `lifecycle.auto_delete` is on for the workspace itself; without it nothing is deleted by itself. */
  autoDelete: z.boolean(),
});
export type KeptData = z.infer<typeof keptDataSchema>;

/** What the tenant page shows: the summary plus plan, hostnames, billing state, members and template. */
export const tenantDetailSchema = tenantSummarySchema.extend({
  planName: z.string(),
  createdAt: z.string(),
  closedAt: z.string().nullable(),
  /** What `tenants.reopen` needs of a closed workspace; `null` for one that is open. */
  reopen: z
    .object({
      /** A trial without a card: its new end must be given. */
      needsUntil: z.boolean(),
      /** A deletion has begun to remove its data: it can only be deleted. */
      deletionStarted: z.boolean(),
    })
    .nullable(),
  /** The workspace address of each hostname, with its scheme and (locally) its port. */
  hostnames: z.array(
    z.object({ hostname: z.string(), kind: z.string(), status: z.string(), url: z.string() }),
  ),
  billing: z.object({
    pastDueSince: z.string().nullable(),
    graceDays: z.number().int(),
    graceUntil: z.string().nullable(),
    locked: z.boolean(),
    billingUserId: z.string().nullable(),
    subscription: subscriptionEndSchema.optional(),
    keep: keptDataSchema.optional(),
  }),
  features: z.array(z.string()),
  limits: z.record(z.string(), z.number()),
  members: z.array(
    z.object({ userId: z.string(), name: z.string(), email: z.string(), joinedAt: z.string() }),
  ),
  /** The published configuration version and the template versions it is pinned to. */
  config: z
    .object({
      version: z.number().int(),
      pins: z.array(
        z.object({ templateId: z.string(), key: z.string(), version: z.number().int() }),
      ),
    })
    .nullable(),
});

export type TenantDetail = z.infer<typeof tenantDetailSchema>;

export const staffMeSchema = z.object({
  staffId: z.string(),
  roleKey: z.string(),
  permissions: z.array(z.string()),
});

/** One value of a module setting in a preset (`platform.module_setting_presets`). */
export const settingPresetRowSchema = z.object({
  preset: z.string(),
  module: z.string(),
  key: z.string(),
  value: z.unknown(),
  updatedAt: z.string(),
  /** The staff id that wrote the value; null for a row written outside the staff API. */
  updatedBy: z.string().nullable(),
});
export type SettingPresetRow = z.infer<typeof settingPresetRowSchema>;

/** One declared setting as staff see it: what a form for a preset's value is drawn from. */
export const settingDeclarationSchema = z.object({
  key: z.string(),
  /** Catalog keys. */
  labelKey: z.string(),
  helpKey: z.string().nullable(),
  /** The field's description (kind, limits, options with their label keys), as JSON. */
  field: schemas.jsonObjectSchema,
  default: z.unknown(),
  /** Where a value may be stored; `settingPresets.set` refuses a setting without `preset`. */
  scopes: z.array(z.enum(['preset', 'tenant'])),
});
export type SettingDeclarationInfo = z.infer<typeof settingDeclarationSchema>;

const settingPresetKey = z.object({ preset: z.string(), module: z.string(), key: z.string() });

/**
 * Presets of module settings (autobuild/SPEC.md Q37.121, Q37.123): a plan's preset
 * (`plan:<plan key>`, for every tenant on that plan) or a named one (`[a-z][a-z0-9_-]{0,39}`) that
 * `assign` gives one tenant instead of its plan's. Tenants only read the result.
 */
const settingPresets = {
  /**
   * Every module that declares settings, in the order of the registry (by name), each with its
   * settings in declaration order. Declarations only: no preset and no tenant's value is read.
   */
  modules: adminProcedure('tenants.read').output(
    z.object({
      modules: z.array(
        z.object({ module: z.string(), settings: z.array(settingDeclarationSchema) }),
      ),
    }),
  ),
  /** The rows of one preset by module and key, one page at a time, and every preset name in use. */
  list: adminProcedure('tenants.read')
    .input(
      z.object({
        preset: z.string().min(1),
        cursor: z.string().optional(),
        limit: z.number().int().min(1).max(200).default(100),
      }),
    )
    .output(
      z.object({
        rows: z.array(settingPresetRowSchema),
        nextCursor: z.string().nullable(),
        /** Every preset name that has a row, at most 500. */
        presets: z.array(z.string()),
      }),
    ),
  /** Sets one value of a preset, validated against the setting's declaration. */
  set: adminProcedure('plans.write')
    .input(settingPresetKey.extend({ value: z.unknown() }))
    .output(settingPresetKey),
  /** Removes one value of a preset; `removed` is false when there was none. */
  remove: adminProcedure('plans.write')
    .input(settingPresetKey)
    .output(z.object({ removed: z.boolean() })),
  /** Gives one tenant a named preset instead of its plan's; null returns it to its plan's. */
  assign: adminProcedure('plans.write')
    .input(z.object({ tenantId: z.string(), preset: z.string().nullable() }))
    .output(z.object({ tenantId: z.string(), preset: z.string().nullable() })),
};

/** One problem of a playbook document: where it is in the document, and its code. */
const playbookIssueSchema = z.object({ path: z.string(), code: z.string() });

export const playbookSegmentSchema = z.object({
  segment: z.string(),
  published: z.object({ version: z.number().int(), publishedAt: z.string() }).nullable(),
  generating: z.boolean(),
  /** How many versions it has, of any status. */
  versions: z.number().int(),
});
export type PlaybookSegmentEntry = z.infer<typeof playbookSegmentSchema>;

export const playbookVersionSchema = z.object({
  version: z.number().int(),
  status: z.enum(['generating', 'draft', 'published', 'retired', 'failed']),
  origin: z.enum(['generated', 'edited']),
  /** Why a generation failed; null for every other version. */
  errorCode: z.string().nullable(),
  createdAt: z.string(),
  createdBy: z.string().nullable(),
  publishedAt: z.string().nullable(),
  /** The playbook as stored; null while it is generated and when that failed. */
  document: z.unknown().nullable(),
  /** The web pages its research used; the titles are text of those pages. */
  sources: z.array(
    z.object({ url: z.string(), title: z.string(), pageAge: z.string().nullable() }),
  ),
  /** What keeps the document from being published (schema and rules). */
  issues: z.array(playbookIssueSchema),
  /** What a complete playbook would still need; never a refusal. */
  completeness: z.array(playbookIssueSchema),
  /** Against the published version; null for that one, and when there is nothing to compare. */
  diff: z.object({ changedSections: z.array(z.string()), summary: z.string() }).nullable(),
});
export type PlaybookVersionEntry = z.infer<typeof playbookVersionSchema>;

/** The check of migration 3711 on `platform.knowledge_playbooks.segment`. */
const playbookSegment = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/);
/** A version number the table can hold. */
const playbookVersion = z.number().int().min(1).max(2_147_483_647);

/**
 * The industry playbooks (autobuild/SPEC.md Q37.23, docs/design/part-37.md M9): the trade
 * knowledge of a segment, written by a researched generation or by hand, in versions. A tenant
 * reads the published version only. Never an answer with what a generation was asked.
 */
const playbooks = {
  /** The segments (at most 500), or with `segment` its newest versions (at most 50). */
  list: adminProcedure('templates.read')
    .input(z.object({ segment: playbookSegment.optional() }))
    .output(
      z.union([
        z.object({ segments: z.array(playbookSegmentSchema) }),
        z.object({ segment: z.string(), versions: z.array(playbookVersionSchema) }),
      ]),
    ),
  /** Opens a generation, which the staff worker runs; its version ends `draft` or `failed`. */
  generate: adminProcedure('templates.write')
    .input(
      z.object({
        segment: playbookSegment,
        name: z.string().trim().min(1).max(120),
        description: z.string().trim().max(600).optional(),
        /** Where the businesses of the trade work, for the price norms. */
        regions: z.array(z.string().trim().min(1).max(60)).max(12).optional(),
      }),
    )
    .output(
      z.object({
        segment: z.string(),
        version: z.number().int(),
        status: z.literal('generating'),
      }),
    ),
  /** Makes a draft the published version; the one published before becomes `retired`. */
  publish: adminProcedure('templates.write')
    .input(z.object({ segment: playbookSegment, version: playbookVersion }))
    .output(
      z.object({ segment: z.string(), version: z.number().int(), status: z.literal('published') }),
    ),
  /** Saves an edited document as a new draft; `basedOn` is the version that was edited. */
  edit: adminProcedure('templates.write')
    .input(
      z.object({
        segment: playbookSegment,
        document: z.unknown(),
        basedOn: playbookVersion.optional(),
      }),
    )
    .output(
      z.object({
        segment: z.string(),
        version: z.number().int(),
        status: z.literal('draft'),
        completeness: z.array(playbookIssueSchema),
      }),
    ),
};

const staff = {
  /** Who the staff session is; both roles hold its permission. */
  me: adminProcedure('tenants.read').output(staffMeSchema),
  settingPresets,
  playbooks,
  intakeProfiles,
  sites,
};

/** One approved kind of outside system, read from the code registry (no tenant data). */
export const connectorTypeSchema = z.object({
  key: z.string(),
  feature: z.string(),
  nameKey: z.string(),
  hosts: z.union([
    z.object({ fixed: z.array(z.string()) }),
    z.object({ fromSetting: z.literal('baseUrl') }),
  ]),
  operations: z.array(z.object({ key: z.string(), labelKey: z.string() })),
});

const connectorTypes = {
  /** The connector types the platform has approved. */
  list: adminProcedure('tenants.read').output(z.object({ types: z.array(connectorTypeSchema) })),
};

// The price of one company (TOF3S06, Q42.304): what it holds, and another price of its plan given by staff
// (`platform.tenant_prices`, migration 4245).

/** A price per user as the page of a customer says it. */
export const tenantPriceLineSchema = z.object({
  /** The line of `plans.prices`; null: a price at Stripe that is no line of ours. */
  id: z.string().nullable(),
  /** Per user and interval, in the minor units of `@erp/money`. */
  amountMinor: z.number().int(),
  /** Three capital letters. */
  currency: z.string(),
  interval: z.enum(['month', 'year']),
  /** `unspecified`: only of a price that is no line. */
  tax: z.enum(['exclusive', 'inclusive', 'unspecified']),
  /** New customers of the plan get it too. */
  inUse: z.boolean(),
  /** `amountMinor` is rounded up: only of a price that is no line. */
  rounded: z.literal(true).optional(),
});
export type TenantPriceLine = z.infer<typeof tenantPriceLineSchema>;

/** A price staff gave the company. */
export const tenantPriceGivenSchema = z.object({
  id: z.string(),
  line: tenantPriceLineSchema,
  /** The plan of the line. One that is open is over (`plan_changed`) as soon as the company is on another. */
  planKey: z.string(),
  /**
   * True: given for the subscription it has, whose price stays what it is until this one is put on it.
   * False: the company had none, and is shown this price and pays it since `at`.
   */
  forSubscription: z.boolean(),
  reason: z.string(),
  /** The staff id, and the name when it is known. */
  by: z.string(),
  byName: z.string().nullable(),
  /** ISO times, UTC. */
  at: z.string(),
  /** From when it may be put on the subscription; null: with its next bill, or `forSubscription` is false. */
  notBefore: z.string().nullable(),
  /** When the company was told by mail. */
  toldAt: z.string().nullable(),
  /** When the company was seen to pay it. */
  appliedAt: z.string().nullable(),
  /** Null beside `endedWhy` `subscription_over`: the subscription is over and nobody noted it yet. */
  endedAt: z.string().nullable(),
  endedWhy: z.enum(['replaced', 'taken_back', 'plan_changed', 'subscription_over']).nullable(),
});
export type TenantPriceGiven = z.infer<typeof tenantPriceGivenSchema>;

/** The answer of `tenants.price.get` and `tenants.price.give`. */
export const tenantPriceSchema = z.object({
  /** Changes when the company holds another price, or what staff gave it changes. */
  version: z.string(),
  /** The mode of this server's key; null: none is set, and nothing is sold or given. */
  mode: z.object({ livemode: z.boolean(), source: z.enum(['stripe', 'standin']) }).nullable(),
  /** The plan the company is on. */
  plan: z.string(),
  /** What it pays, or would pay if it bought its plan now. Null: no price, or `unread`. */
  held: tenantPriceLineSchema.nullable(),
  /**
   * Where `held` comes from: the price on its subscription; given by staff; that of its offer; that of its
   * signup; the plan's price for new customers.
   */
  heldBy: z.enum(['subscription', 'given', 'offer', 'signup', 'in_use']),
  /** True: what it pays cannot be read at Stripe at this moment, so `held` is null and nothing can be given. */
  unread: z.boolean(),
  /** The price given that is not in effect on its subscription yet, or that it holds without one. */
  open: tenantPriceGivenSchema.nullable(),
  /** Those that are over, the newest first. */
  past: z.array(tenantPriceGivenSchema),
  /**
   * What `give` can take: finished prices of the plan in this mode, for a subscription of its currency and
   * interval. The price it holds is one of them only while one is open: to give it takes that one back. One
   * that is no line of ours is not among them: `give` takes null for it.
   */
  choices: z.array(tenantPriceLineSchema),
  /**
   * The day (ISO, midnight UTC) a mail sent now would name for a higher price: it counts from the first billing
   * period that begins on or after it. The mail goes later than now, so this is the earliest.
   */
  higherFrom: z.string(),
});
export type TenantPrice = z.infer<typeof tenantPriceSchema>;

const tenants = {
  list: adminProcedure('tenants.read')
    .input(
      z.object({
        /** Name, subdomain, any hostname or the exact id; `%`, `_` and `\` match literally. */
        search: z.string().optional(),
        limit: z.number().int().min(1).max(200).optional(),
        /** Ignored when `cursor` is given. */
        offset: z.number().int().min(0).optional(),
        /** The `nextCursor` of the page before, for the same `sort`. */
        cursor: z.string().optional(),
        status: z.enum(['active', 'closed']).optional(),
        planKey: z.string().optional(),
        region: z.string().optional(),
        databaseId: z.string().optional(),
        /** Active tenants whose health snapshot has this state (a closed tenant's never counts). */
        health: healthStateSchema.optional(),
        sort: z.enum(['created_desc', 'name_asc']).optional(),
      }),
    )
    .output(
      z.object({
        tenants: z.array(tenantSummarySchema),
        /** The rows of the filter and search, without the cursor. */
        total: z.number().int(),
        /** `null` when no row follows the page. */
        nextCursor: z.string().nullable(),
      }),
    ),
  get: adminProcedure('tenants.read').input(tenantId).output(tenantDetailSchema),
  /** Every plan by its name; a new tenant can be given those that are not `retired`. */
  plans: adminProcedure('tenants.read').output(
    z.object({
      plans: z.array(
        z.object({ key: z.string(), name: z.string(), retired: z.literal(true).optional() }),
      ),
    }),
  ),
  /**
   * The names of objects of a tenant's configuration (its draft over the template layers) by id, as texts by
   * language. `name` is the object's title or label where it has no name; an id that names nothing in this
   * tenant is left out.
   */
  objectNames: adminProcedure('config.edit')
    .input(z.object({ tenantId: z.string(), ids: z.array(z.string()).min(1).max(500) }))
    .output(
      z.object({
        names: z.record(
          z.string(),
          z.object({
            name: z.record(z.string(), z.string()),
            pluralName: z.record(z.string(), z.string()).optional(),
          }),
        ),
      }),
    ),
  create: adminProcedure('tenants.write')
    .input(
      z.object({
        name: z.string(),
        subdomain: z.string(),
        ownerEmail: z.string(),
        planKey: z.string(),
        /** The region of the workspace's data, one of the open ones; `eu` when absent. */
        region: z.string().optional(),
      }),
    )
    .output(tenantSummarySchema),
  /**
   * Closes a workspace. Its subscriptions are first set at Stripe to end with their paid period, so that
   * nothing is charged any more; nothing is paid back. `CONFLICT`, and nothing is closed: `stripe_no_answer`,
   * `stripe_refused` (Stripe will not end the subscription that `fields` names), `stripe_not_found` (it knows
   * neither that subscription nor its customer), `subscription_changed`
   * (it changed again and again meanwhile: try again).
   */
  close: adminProcedure('tenants.write').input(tenantId).output(tenantSummarySchema),
  /**
   * Opens a closed workspace again, with a reason (1 to 500 characters). `expectedClosedAt`: the
   * `closedAt` of `tenants.get` the person saw. `until` (ISO, in the future, at most 365 days from now or
   * `too_far`, as `trials.extend`): the new end of a trial
   * without a card, `required` when `reopen.needsUntil` says so and `not_allowed` otherwise; a call
   * with it needs `billing.override` as well (`FORBIDDEN`), as `trials.extend` does.
   * `CONFLICT`: `stale` (open, or closed anew since), `deletion_started`, `restore_open`. A deletion
   * that has removed nothing yet, waiting or under way, ends with it (`cancelled` `not_closed`).
   * `shut: true` in the answer: open again, but its subscription ended and access with it, so nobody can
   * use it until it buys again or gets a later day (`overrides.setStage`). Absent otherwise.
   * The end that the closing set on its subscription is taken back; `subscription` says what came of it:
   * `goes_on` (charged again from the next period), `ends` (the customer had cancelled before, or it was
   * given a day), `ended` (its period ran out: a new plan must be bought), `pending` (Stripe gave no answer;
   * it is tried again every hour). Absent: it never had one, or an older server.
   */
  reopen: adminProcedure('tenants.write')
    .input(
      z.object({
        tenantId: z.string(),
        reason: z.string(),
        expectedClosedAt: z.string().nullable(),
        until: z.string().optional(),
      }),
    )
    .output(
      tenantSummarySchema.extend({
        shut: z.literal(true).optional(),
        subscription: z.enum(['goes_on', 'ends', 'ended', 'pending']).optional(),
      }),
    ),
  /**
   * Starts the export of a tenant as an operation of kind `export` (T11FS07; `CONFLICT`
   * `operation_open` while one is open) and runs it for up to 8 s in the request; the file is
   * downloaded through `lifecycle.exportLink` once the operation is `done`.
   */
  export: adminProcedure('tenants.write')
    .input(tenantId)
    .output(z.object({ operationId: z.string() })),
  delete: adminProcedure('tenants.write')
    .input(
      z.object({
        tenantId: z.string(),
        confirmSubdomain: z.string(),
        /**
         * The number of posted financial documents staff read before they delete the tenant. Without it, or
         * with another number than there are, a tenant that has any answers `CONFLICT`
         * `posted_documents` with the number in `fields`; one whose database gives no answer
         * `posted_unreadable`, whatever stands here.
         */
        confirmPostedDocuments: z.number().int().min(0).optional(),
        /**
         * Only when stored files of posted documents are lost for good: why, 10 to 500 characters, and how
         * many, missing and altered together. Without it such a file ends the deletion with `CONFLICT`
         * (`document_file_missing`, `document_file_altered`) and nothing is removed; `fields` then has the
         * operation, how many are missing, how many altered, and of how many (the operation's progress has
         * them too). More than `files` end it in the same way, with the new numbers; fewer do not. It is a number, not a list: it
         * covers whichever files are lost when the deletion runs. A look that outlasts the request leaves the
         * numbers in the progress alone. With it
         * this one deletion goes on: a missing file is noted as missing, an altered one kept as
         * it is with a note beside it, the certificate counts them (`lost`), and the reason stands in the staff
         * audit row and in the notes. It covers no file storage that does not answer or is not set up
         * (`no_file_store`) and no `documents_incomplete`, and no later request.
         */
        acceptLostFiles: z
          .object({
            reason: z.string().trim().min(10).max(500),
            files: z.number().int().min(1),
          })
          .optional(),
      }),
    )
    // T11FS05: the deletion is an operation; `deleted` is true when it finished in the request.
    .output(z.object({ deleted: z.boolean(), operationId: z.string() })),
  price: {
    /** The price of the company, and those staff gave it. Of one with a subscription it asks Stripe. */
    get: adminProcedure('tenants.read').input(tenantId).output(tenantPriceSchema),
    /**
     * Gives the company another price of its plan, with a reason (1 to 500 characters, in the staff's log).
     * It needs `plans.write` as well (`FORBIDDEN`), so the role `support` reads a price and gives none.
     * Without a subscription it is shown this price and would pay it from now on. With one nothing is
     * charged differently yet: it is kept as `open`, with the day from which it may count. An open one
     * before it ends as `replaced`. The price the company holds already (`held.id`, which is null for one that
     * is no line of ours): the open one ends as `taken_back`, also when that price is archived at Stripe.
     * `VALIDATION`, `priceId`: as `trials.offers.save` refuses a price (`invalid_id` to `not_answered`), and
     * `other_currency`, `other_interval` (than its subscription), `same_price` (it holds it, and none is
     * open); null while it holds a line of ours is `unknown_price`. `reason`: `required`, `too_long`.
     * `CONFLICT`, `stale`: another `version` by now. `NOT_FOUND`: also a closed company.
     */
    give: adminProcedure('billing.override')
      .input(
        z.object({
          tenantId: z.string(),
          /** Null: the price it holds, which is no line of ours; so the open one is taken back. */
          priceId: z.string().nullable(),
          reason: z.string(),
          /** The `version` of the answer the decision was made on. */
          expectedVersion: z.string(),
        }),
      )
      .output(tenantPriceSchema),
  },
};

const templateRef = z.object({ templateId: z.string() });
const issue = z.object({ path: z.string(), code: z.string(), message: z.string().optional() });
export const templateSummarySchema = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  /** The newest published version; null for a template without one. */
  latestVersion: z.number().int().nullable(),
  /** Whether a draft row is open. */
  draftOpen: z.boolean(),
});
export const templateVersionSchema = z.object({
  version: z.number().int(),
  /** ISO, UTC. */
  publishedAt: z.string().nullable(),
  publishedBy: z.string().nullable(),
  /** The name of the staff member who published it, when known. */
  author: z.string().nullable(),
  /** How many tenants have this version pinned in their published configuration. */
  pinnedBy: z.number().int(),
});
/** `TemplateDraft` of the template store (configuration.md §9.3). */
export const templateDraftSchema = z.object({
  templateId: z.string(),
  version: z.number().int(),
  baseVersion: z.number().int().nullable(),
  open: z.boolean(),
  doc: opaque,
  issues: z.array(issue),
});
const templates = {
  list: adminProcedure('templates.read').output(
    z.object({ templates: z.array(templateSummarySchema) }),
  ),
  get: adminProcedure('templates.read').input(templateRef).output(templateSummarySchema),
  create: adminProcedure('templates.write')
    .input(z.object({ key: z.string(), name: z.string() }))
    .output(z.object({ id: z.string(), key: z.string(), name: z.string() })),
  draftGet: adminProcedure('templates.read').input(templateRef).output(templateDraftSchema),
  /** `draftRev` is accepted for the shape of the tenant call; templates have no revision. */
  draftApply: adminProcedure('templates.write')
    .input(z.object({ templateId: z.string(), ops: z.array(opaque), draftRev: z.number().int() }))
    .output(templateDraftSchema),
  publish: adminProcedure('templates.write')
    .input(templateRef)
    .output(z.object({ templateId: z.string(), version: z.number().int() })),
  /**
   * The builder help on a template draft (design part 13, 2.32): proposed operations in the shape
   * `draftApply` takes, of every kind but `role`, with every feature on; written nowhere. Reads
   * only the template, never a tenant. At most 200 calls per staff member per
   * UTC day (`VALIDATION` `aiRequests` `daily_limit`); the audit row holds the tokens.
   */
  aiPropose: adminProcedure('templates.write')
    .input(
      z.object({
        templateId: z.string(),
        description: z.string().min(1).max(AI_BUILDER_DESCRIPTION_MAX),
        focus: z.enum(BUILDER_FOCUSES),
        pageId: z.string().optional(),
      }),
    )
    .output(aiBuilderProposalSchema),
  versions: adminProcedure('templates.read')
    .input(templateRef)
    .output(z.object({ versions: z.array(templateVersionSchema) })),
};

export type TemplateSummary = z.infer<typeof templateSummarySchema>;
export type TemplateVersion = z.infer<typeof templateVersionSchema>;
export type TemplateDraft = z.infer<typeof templateDraftSchema>;

const pin = z.object({ templateId: z.string(), version: z.number().int() });
const upgradeTarget = pin;
const upgradeInput = z.object({ tenantIds: z.array(z.string()), target: upgradeTarget });
/**
 * Staff's choices (design part 4, 3.4): by tenant id, by object id of a `merged` item, by unit,
 * `template` (give the tenant's change up) or `drop` (let what the template removed go).
 */
export const upgradeChoicesSchema = z.record(
  z.string(),
  z.record(z.string(), z.record(z.string(), z.enum(['template', 'drop']))),
);
const upgradeApplyInput = upgradeInput.extend({ choices: upgradeChoicesSchema.optional() });
/** One unit of a merged patch override, with the three versions staff see (design part 4, 3.4). */
export const mergeUnitSchema = z.object({
  unit: z.string(),
  /** Who changed it: only the tenant, both, or the template removed what it sits on. */
  status: z.enum(['tenant', 'both', 'gone']),
  /** Whose value it takes: the tenant's (the default), the template's, or none (`drop`). */
  take: z.enum(['tenant', 'template', 'drop']),
  /** Staff chose otherwise, and the choice was set back to the tenant's (`/rules/<id>` answers it). */
  setBack: z.literal(true).optional(),
  /** Its value in the current template version, the target and the tenant's body, where it has one. */
  base: z.unknown().optional(),
  template: z.unknown().optional(),
  tenant: z.unknown().optional(),
});
/** One row of the change list (configuration.md §10.2): what the upgrade does to one object. */
export const changeItemSchema = z.object({
  id: z.string(),
  kind: z.string(),
  key: z.string(),
  change: z.enum(['added', 'changed', 'removed', 'kept', 'merged']),
  /** Only with `kept`: the tenant changed it (`overridden`), hid it (`hidden`) or relies on it (`extended`). */
  reason: z.enum(['overridden', 'hidden', 'extended']).optional(),
  fromRev: z.number().int().optional(),
  toRev: z.number().int().optional(),
  /** With an open draft: it keeps its own entry, or will show the template's. */
  draft: z.enum(['kept', 'restored']).optional(),
  /** Only with `merged`: every unit the tenant's patch touches. */
  units: z.array(mergeUnitSchema).optional(),
});
const upgradeFailure = z.object({
  tenantId: z.string(),
  ok: z.literal(false),
  code: z.string(),
  message: z.string(),
  issues: z.array(issue).optional(),
});
/**
 * What an upgrade or a rollback says and does not refuse (configuration.md §10.7, TUI04S01e):
 * `role_condition_hidden`, a role whose own condition for `action` on `typeId` names `fieldId`,
 * which the write makes hidden from that role, and what acts as the role: a workflow (`workflowId`),
 * or an API key or an outgoing webhook (`acting`, TUI04S01f: `kind` `api_key` or `webhook`, its id,
 * and its name, which the targets of a rollout leave out). Never both, and nothing else of a key or
 * a webhook. `reaches` are the hidden fields the condition's field reads. A result has `notices`
 * only when there are some.
 */
export const upgradeNoticeSchema = z.object({
  code: z.string(),
  workflowId: z.string().optional(),
  acting: z.object({ kind: z.string(), id: z.string(), name: z.string().optional() }).optional(),
  roleId: z.string(),
  typeId: z.string(),
  action: z.string(),
  fieldId: z.string(),
  reaches: z.array(z.object({ typeId: z.string(), fieldId: z.string() })),
});
const upgradeNotices = z.array(upgradeNoticeSchema).optional();
/** The change list of one tenant; `issues` are what would refuse the upgrade for it. */
export const upgradePlanResultSchema = z.union([
  z.object({
    tenantId: z.string(),
    ok: z.literal(true),
    from: pin,
    to: pin,
    items: z.array(changeItemSchema),
    issues: z.array(issue),
    hasDraft: z.boolean(),
    draftIssues: z.array(issue),
    notices: upgradeNotices,
  }),
  upgradeFailure,
]);
export const upgradeApplyResultSchema = z.union([
  z.object({
    tenantId: z.string(),
    ok: z.literal(true),
    version: z.number().int(),
    from: pin,
    to: pin,
    items: z.array(changeItemSchema),
    notices: upgradeNotices,
  }),
  upgradeFailure,
]);
/** An active tenant that has the template pinned. */
export const upgradeCandidateSchema = z.object({
  id: z.string(),
  name: z.string(),
  subdomain: z.string(),
  /** The template version the tenant runs. */
  version: z.number().int(),
});
export type ChangeItem = z.infer<typeof changeItemSchema>;
export type MergeUnit = z.infer<typeof mergeUnitSchema>;
export type UpgradeChoicesInput = z.infer<typeof upgradeChoicesSchema>;
export type UpgradeNotice = z.infer<typeof upgradeNoticeSchema>;
export type UpgradePlanResult = z.infer<typeof upgradePlanResultSchema>;
export type UpgradeApplyResult = z.infer<typeof upgradeApplyResultSchema>;
export type UpgradeCandidate = z.infer<typeof upgradeCandidateSchema>;

const upgrades = {
  /** The active tenants that run an older version than `version` of the template. */
  candidates: adminProcedure('upgrades.run')
    .input(z.object({ templateId: z.string(), version: z.number().int() }))
    .output(z.object({ tenants: z.array(upgradeCandidateSchema) })),
  plan: adminProcedure('upgrades.run')
    .input(upgradeInput)
    .output(z.object({ results: z.array(upgradePlanResultSchema) })),
  /**
   * `choices`: by tenant id; a key that is not one of `tenantIds` refuses the whole call. `rolloutId`
   * names the one-off rollout that upgraded them (`rollouts.get`, `rollouts.targets`,
   * `rollouts.rollback`); absent when no tenant of the call exists.
   */
  apply: adminProcedure('upgrades.run')
    .input(upgradeApplyInput)
    .output(
      z.object({
        rolloutId: z.string().optional(),
        results: z.array(upgradeApplyResultSchema),
      }),
    ),
  /** Undoes the newest upgrade of one tenant: a new version with the pins and document from before. */
  rollback: adminProcedure('upgrades.run')
    .input(tenantId)
    .output(
      z.object({
        tenantId: z.string(),
        version: z.number().int(),
        pins: z.array(pin),
        notices: upgradeNotices,
      }),
    ),
};

/**
 * The tenant `builder` procedures, for one chosen tenant with a staff actor: the inputs of the
 * tenant contract plus `tenantId` (the `expectedRev` and `baseVersion` of a write are the ones the
 * staff member's editor saw, as for a tenant's user). The answers are those of the tenant API, and
 * so is the refusal `feature_off` of `draftApply` and `rollback`: the feature keys of the tenant are
 * asked of staff too, and the issue's `message` is the key to switch on (`overrides.setFeature`).
 */
const tenantConfig = {
  draftGet: adminProcedure('config.edit').input(tenantId).output(opaque),
  draftApply: adminProcedure('config.edit')
    .input(
      z.object({
        tenantId: z.string(),
        expectedRev: z.number().int(),
        ops: z.array(schemas.draftOpSchema),
      }),
    )
    .output(opaque),
  draftDiscard: adminProcedure('config.edit')
    .input(z.object({ tenantId: z.string(), expectedRev: z.number().int() }))
    .output(opaque),
  publish: adminProcedure('config.edit')
    .input(
      z.object({
        tenantId: z.string(),
        baseVersion: z.number().int(),
        expectedRev: z.number().int(),
        note: z.string().optional(),
      }),
    )
    .output(opaque),
  versions: adminProcedure('config.edit').input(tenantId).output(opaque),
  /** `expectedVersion`: the published version the caller saw, as in the tenant's `builder.rollback`. */
  rollback: adminProcedure('config.edit')
    .input(
      z.object({
        tenantId: z.string(),
        toVersion: z.number().int(),
        expectedVersion: z.number().int().optional(),
        note: z.string().optional(),
      }),
    )
    .output(opaque),
};

/** Where a feature of a tenant comes from: its plan, or a staff override on or off. */
export const featureSourceSchema = z.enum(['plan', 'override_on', 'override_off']);
/**
 * The state of a tenant's payments: the five values the admin screen reads today, and the billing
 * states of `platform_api.billing_state` (docs/design/part-06.md 2.13).
 */
export const billingStateSchema = z.enum([
  'ok',
  'grace',
  'restricted',
  'shut',
  'locked',
  'trialing',
  'active',
  'past_due',
  'closed',
]);

/** What the plan and billing tabs show, computed on the admin server. */
export const overridesSchema = z.object({
  tenantId: z.string(),
  planKey: z.string(),
  planName: z.string(),
  /** The named settings preset of `staff.settingPresets.assign`; null: the plan's preset applies. */
  settingPreset: z.string().nullable().optional(),
  /** Every tenant feature (never `admin.core`) with whether it is on and why. */
  features: z.array(
    z.object({
      key: z.string(),
      description: z.string().nullable(),
      /** The plan has it. */
      inPlan: z.boolean(),
      /** The override: true on, false off, null none. */
      override: z.boolean().nullable(),
      /** The result for the tenant. */
      enabled: z.boolean(),
      source: featureSourceSchema,
    }),
  ),
  /** The plan's limits and the overrides, by key. */
  limits: z.array(
    z.object({
      key: z.string(),
      plan: z.number().nullable(),
      override: z.number().nullable(),
      effective: z.number(),
    }),
  ),
  billing: z.object({
    state: billingStateSchema,
    pastDueSince: z.string().nullable(),
    /** The `grace_days` override, else the default (14). */
    graceDays: z.number().int(),
    /** The `grace_until` override. */
    graceUntil: z.string().nullable(),
    /** When the workspace locks (`lockAtOf`); null while nothing is overdue. */
    lockAt: z.string().nullable(),
    /** Whole days left until `lockAt` (`daysLeft`), 0 once locked; null while nothing is overdue. */
    daysLeft: z.number().int().nullable(),
    /** True once the workspace is shut (`stage` is `shut`). */
    locked: z.boolean(),
    /** The `shut_days` override, else the default (30). */
    shutDays: z.number().int(),
    /** The `shut_until` override. */
    shutUntil: z.string().nullable(),
    /** The stage from `platform_api.billing_stage`: `ok`, `past_due`, `restricted` or `shut`. */
    stage: z.enum(['ok', 'past_due', 'restricted', 'shut']),
    /** When the workspace becomes read-only; null while nothing is overdue. */
    restrictedAt: z.string().nullable(),
    /** When the workspace shuts; null while nothing is overdue. */
    shutAt: z.string().nullable(),
    /** The state of `platform_api.billing_state` (docs/design/part-06.md 2.13); `state` above keeps its five values. */
    billingState: z.enum(['trialing', 'active', 'past_due', 'restricted', 'shut', 'closed']),
    /** The end of a trial (a card-less trial's, or a trialing subscription's); null otherwise. */
    trialEndsAt: z.string().nullable(),
    subscription: subscriptionEndSchema.optional(),
    keep: keptDataSchema.optional(),
    /**
     * Its plan had ended, and it went on by itself with the offer staff named for that plan, which has no end and is
     * not charged for; a debt of before can still restrict or shut it. Absent: it is on no such offer, or is closed.
     */
    offerAfterPlan: z
      .object({
        /** The family of the offer. */
        family: z.string(),
        code: z.string().nullable(),
        title: z.record(z.string(), z.string()).nullable(),
        since: z.string(),
      })
      .optional(),
    /** The billing policy named in the tenant's overrides; null: the plan's (else `default`). */
    policy: z.string().nullable(),
    /** The policy the tenant follows: its override, else its plan's, else `default`. */
    effectivePolicy: z.string(),
    /** Who set the overrides last, when and why (`overrides.setStage`, `trials.extend`); null: never. */
    override: z
      .object({ reason: z.string().nullable(), by: z.string().nullable(), at: z.string() })
      .nullable(),
  }),
});
export type Overrides = z.infer<typeof overridesSchema>;

/** The setters answer with what `get` answers after the change (`Overrides`). */
const overrides = {
  get: adminProcedure('tenants.read').input(tenantId).output(overridesSchema),
  /** A retired plan is refused (`plan_retired`), but for a workspace that is on it already. */
  setPlan: adminProcedure('plans.write')
    .input(z.object({ tenantId: z.string(), planKey: z.string() }))
    .output(opaque),
  /** `enabled` true or false overrides the plan, null removes the override. */
  setFeature: adminProcedure('plans.write')
    .input(z.object({ tenantId: z.string(), key: z.string(), enabled: z.boolean().nullable() }))
    .output(opaque),
  /** `value` null removes the override of the limit. */
  setLimit: adminProcedure('plans.write')
    .input(z.object({ tenantId: z.string(), key: z.string(), value: z.number().int().nullable() }))
    .output(opaque),
  /**
   * At least one of `graceDays`, `graceUntil`, `shutDays` and `shutUntil` (null removes a date);
   * the others stay as they are.
   */
  setGrace: adminProcedure('billing.override')
    .input(
      z.object({
        tenantId: z.string(),
        graceDays: z.number().int().min(0).optional(),
        graceUntil: z.string().nullable().optional(),
        shutDays: z.number().int().min(0).optional(),
        shutUntil: z.string().nullable().optional(),
      }),
    )
    .output(opaque),
  /**
   * The stage rules of a tenant with a reason (docs/design/part-06.md 4.3): `policy` a key of
   * `platform.billing_policy` or null (the plan's); `graceDays` and `shutDays` 0 to 3650 or null
   * (the policy's); `graceUntil` and `shutUntil` an ISO time in the future, or null to clear it.
   * `reason` (1 to 500 characters) is required with an `until`. An omitted field stays as it is.
   * Answers with what `get` answers after the change.
   */
  setStage: adminProcedure('billing.override')
    .input(
      z.object({
        tenantId: z.string(),
        policy: z.string().nullable().optional(),
        graceDays: z.number().int().nullable().optional(),
        shutDays: z.number().int().nullable().optional(),
        graceUntil: z.string().nullable().optional(),
        shutUntil: z.string().nullable().optional(),
        reason: z.string().optional(),
      }),
    )
    .output(overridesSchema),
};

const support = {
  /**
   * Opens a tenant's workspace as one of its users; the reason goes to the audit log. `staffId` is
   * the staff member who typed it: when the session is another's by now (two people, one browser),
   * the answer is `CONFLICT` `other_staff` and nothing is written. Optional in the shape only, so
   * that the contract stays additive: without it the answer is `VALIDATION` (`staffId`, `required`).
   */
  start: adminProcedure('support.signin')
    .input(
      z.object({
        tenantId: z.string(),
        userId: z.string(),
        reason: z.string(),
        staffId: z.string().optional(),
      }),
    )
    .output(z.object({ url: z.string() })),
};

const signin = {
  /**
   * Removes the authenticator of a member of the tenant who lost it and their backup codes
   * (docs/design/part-05.md 2.10, "Recovery"): ends the person's sessions, writes the staff audit
   * row and emails the person. `removed` is false when the person had no authenticator.
   */
  authenticatorRemove: adminProcedure('tenants.write')
    .input(z.object({ tenantId: z.string(), userId: z.string() }))
    .output(z.object({ removed: z.boolean(), sessionsEnded: z.number().int() })),
};

/** One row of a tenant's audit log, as staff see it: record values are removed from `detail`. */
export const auditEntrySchema = z.object({
  id: z.string(),
  at: z.string(),
  actorUserId: z.string().nullable(),
  /** Set when staff made the change (also in a support session, next to the user). */
  actorStaffId: z.string().nullable(),
  action: z.string(),
  objectKind: z.string(),
  objectId: z.string(),
  detail: z.unknown(),
  requestId: z.string().nullable(),
});
export type AuditEntry = z.infer<typeof auditEntrySchema>;

const audit = {
  /** Newest first, keyset paging: pass `nextCursor` as `cursor` for the next page. */
  list: adminProcedure('audit.read')
    .input(
      z.object({
        tenantId: z.string(),
        cursor: z.string().optional(),
        limit: z.number().int().min(1).max(200).optional(),
        filter: z
          .object({
            action: z.string().optional(),
            objectKind: z.string().optional(),
            /** A user id or a staff id. */
            actor: z.string().optional(),
            from: z.string().optional(),
            to: z.string().optional(),
          })
          .optional(),
      }),
    )
    .output(z.object({ items: z.array(auditEntrySchema), nextCursor: z.string().nullable() })),
};

export const usageDaySchema = z.object({
  day: z.string(),
  apiCalls: z.number(),
  seats: z.number(),
  records: z.number(),
  /** Every metric of the day (the three above included), by metric key; later meters appear by themselves. */
  metrics: z.record(z.string(), z.number()).optional(),
});
export type UsageDay = z.infer<typeof usageDaySchema>;

/** What was reported to Stripe of a tenant's use of one metric in one UTC month. */
export const usageMeterSchema = z.object({
  metric: z.string(),
  /** The first day of the month, `YYYY-MM-DD`. */
  month: z.string(),
  reported: z.number(),
});
export type UsageMeter = z.infer<typeof usageMeterSchema>;

const usage = {
  /**
   * One entry per day with usage between `from` and `to` (YYYY-MM-DD, both included), oldest first;
   * `meter`: what was reported to Stripe for each month the range touches, oldest first.
   */
  daily: adminProcedure('usage.read')
    .input(z.object({ tenantId: z.string(), from: z.string(), to: z.string() }))
    .output(z.object({ days: z.array(usageDaySchema), meter: z.array(usageMeterSchema) })),
};

export const limitsRowSchema = z.object({
  tenantId: z.string(),
  name: z.string(),
  planKey: z.string(),
  /** The limit key (the metric `over.<key>` without `over.`). */
  key: z.string(),
  /** The sum of the days in the range. */
  over: z.number(),
  /** `YYYY-MM-DD`: the newest day with a value. */
  lastDay: z.string(),
});

const limits = {
  /** Which tenants would have been limited, by key, over the last `days` days (1 to 30); most first. */
  report: adminProcedure('usage.read')
    .input(z.object({ days: z.number() }))
    .output(z.object({ rows: z.array(limitsRowSchema) })),
};

const emailDomainStatus = z.enum(['pending', 'verified', 'failed']);

export const emailDomainRowSchema = z.object({
  domain: z.string(),
  tenantId: z.string(),
  tenantName: z.string(),
  status: emailDomainStatus,
  dmarc: z.string().nullable(),
  createdAt: z.string(),
  verifiedAt: z.string().nullable(),
  checkedAt: z.string().nullable(),
  failedSince: z.string().nullable(),
});
export type EmailDomainRow = z.infer<typeof emailDomainRowSchema>;

export const pausedTenantSchema = z.object({
  tenantId: z.string(),
  tenantName: z.string(),
  pausedAt: z.string(),
  pausedReason: z.string(),
});
export type PausedTenant = z.infer<typeof pausedTenantSchema>;

/** Tenant mail across tenants (design part 9, 4.4): the sending domains, and who is paused. */
const emailOps = {
  /** Every sending domain by name; `total` counts the rows of the filter, `byStatus` all domains. */
  domains: adminProcedure('tenants.read')
    .input(z.object({ status: emailDomainStatus.optional(), cursor: z.string().optional() }))
    .output(
      z.object({
        items: z.array(emailDomainRowSchema),
        nextCursor: z.string().nullable(),
        total: z.number().int(),
        byStatus: z.object({
          pending: z.number().int(),
          verified: z.number().int(),
          failed: z.number().int(),
        }),
      }),
    ),
  /** The tenants whose external mail is paused, the longest paused first. */
  paused: adminProcedure('tenants.read').output(z.object({ items: z.array(pausedTenantSchema) })),
  /** Pauses a tenant's external mail with the reason `staff`; the text is kept in the audit row. */
  pause: adminProcedure('tenants.write')
    .input(z.object({ tenantId: z.string(), reason: z.string() }))
    .output(z.object({ ok: z.literal(true) })),
  /** `staffId`: who typed the reason; another one's session answers `CONFLICT` `other_staff`. */
  resume: adminProcedure('tenants.write')
    .input(z.object({ tenantId: z.string(), reason: z.string(), staffId: z.string().optional() }))
    .output(z.object({ ok: z.literal(true) })),
};

/**
 * One staff role as the role screens show it: `permissions` as the gate sees them (only names of
 * `STAFF_PERMISSIONS`, every name for `owner`), `version` for optimistic saves, and how many staff
 * users (banned ones included) hold it.
 */
export const staffRoleSchema = z.object({
  key: z.string(),
  name: z.string(),
  description: z.string(),
  permissions: z.array(z.string()),
  version: z.number().int(),
  userCount: z.number().int(),
});
export type StaffRole = z.infer<typeof staffRoleSchema>;

/** `staffRoles.save`: without `version` a new role is created, with it the role is updated. */
export const staffRoleSaveInputSchema = z.object({
  key: z.string(),
  name: z.string(),
  description: z.string().optional(),
  permissions: z.array(z.string()),
  version: z.number().int().optional(),
});
export type StaffRoleSaveInput = z.infer<typeof staffRoleSaveInputSchema>;

/** The staff roles (docs/design/part-12.md 2.3 and 4.2); refusals answer `VALIDATION` with issues. */
const staffRoles = {
  /** Every role, and every permission a role can hold (`STAFF_PERMISSIONS`). */
  list: adminProcedure('staff.manage').output(
    z.object({ roles: z.array(staffRoleSchema), permissions: z.array(z.enum(STAFF_PERMISSIONS)) }),
  ),
  save: adminProcedure('staff.manage').input(staffRoleSaveInputSchema).output(staffRoleSchema),
  remove: adminProcedure('staff.manage')
    .input(z.object({ key: z.string() }))
    .output(z.object({ key: z.string() })),
};

/**
 * One staff user as the user screens show it: `disabled` is the sign-in library's `banned`,
 * `twoFactor` whether an authenticator is enrolled, `createdAt` ISO in UTC. `roleKey` is null for a
 * user without a role (who cannot use the staff API). `enrolUntil`: until when a user without an
 * authenticator may set one up with the emailed code (ISO, UTC); null: closed.
 */
export const staffUserSchema = z.object({
  staffId: z.string(),
  name: z.string(),
  email: z.string(),
  roleKey: z.string().nullable(),
  disabled: z.boolean(),
  twoFactor: z.boolean(),
  createdAt: z.string(),
  enrolUntil: z.string().nullable(),
});
export type StaffUser = z.infer<typeof staffUserSchema>;

/** `staffUsers.add`: a new staff user without an authenticator (enrolled at first sign-in). */
export const staffUserAddInputSchema = z.object({
  email: z.string(),
  name: z.string(),
  roleKey: z.string(),
});
export type StaffUserAddInput = z.infer<typeof staffUserAddInputSchema>;

/** `staffUsers.setRole`: gives a staff user another role; ends that person's staff sessions. */
export const staffUserSetRoleInputSchema = z.object({ staffId: z.string(), roleKey: z.string() });
export type StaffUserSetRoleInput = z.infer<typeof staffUserSetRoleInputSchema>;

/** `staffUsers.setDisabled`: disables (ends sessions) or enables a staff user. */
export const staffUserSetDisabledInputSchema = z.object({
  staffId: z.string(),
  disabled: z.boolean(),
});
export type StaffUserSetDisabledInput = z.infer<typeof staffUserSetDisabledInputSchema>;

/**
 * `staffUsers.openEnrolment`: gives a staff user without an authenticator three days again to set
 * one up; `already_enrolled` for one who has it.
 */
export const staffUserOpenEnrolmentInputSchema = z.object({ staffId: z.string() });
export type StaffUserOpenEnrolmentInput = z.infer<typeof staffUserOpenEnrolmentInputSchema>;

/**
 * The staff users (docs/design/part-12.md 2.3 and 4.2): never on the editor's own account, only
 * with roles the editor covers, never leaving no active manager; refusals answer `VALIDATION`
 * with issues.
 */
const staffUsers = {
  /** Every staff user, disabled ones included. */
  list: adminProcedure('staff.manage').output(z.object({ users: z.array(staffUserSchema) })),
  add: adminProcedure('staff.manage')
    .input(staffUserAddInputSchema)
    .output(z.object({ staffId: z.string() })),
  setRole: adminProcedure('staff.manage')
    .input(staffUserSetRoleInputSchema)
    .output(z.object({ staffId: z.string(), roleKey: z.string() })),
  setDisabled: adminProcedure('staff.manage')
    .input(staffUserSetDisabledInputSchema)
    .output(z.object({ staffId: z.string(), disabled: z.boolean() })),
  openEnrolment: adminProcedure('staff.manage')
    .input(staffUserOpenEnrolmentInputSchema)
    .output(z.object({ staffId: z.string() })),
};

// ---- background jobs (docs/design/part-02.md section 4, "Staff API") ----

export const jobFailureStateSchema = z.enum(['open', 'retried', 'discarded']);
export type JobFailureState = z.infer<typeof jobFailureStateSchema>;

/** What `jobs.overview` reports, added up over every tenant database; times are ISO strings. */
export const jobsOverviewSchema = z.object({
  /** The workers seen in the last 24 hours, newest heartbeat first. */
  workers: z.array(
    z.object({
      id: z.string(),
      kind: z.string(),
      queues: z.array(z.string()),
      build: z.string().nullable(),
      seenAt: z.string(),
    }),
  ),
  /** The seven queues: waiting and running jobs, and how long the oldest ready job has waited. */
  queues: z.array(
    z.object({
      name: z.string(),
      queued: z.number().int(),
      active: z.number().int(),
      oldestQueuedSeconds: z.number().int(),
    }),
  ),
  /**
   * The pointers of `jobs.due`: all of them, those planned for later included, and how long the
   * one due longest has been due (0 when none is due).
   */
  due: z.object({ count: z.number().int(), oldestSeconds: z.number().int() }),
  openFailures: z.number().int(),
});
export type JobsOverview = z.infer<typeof jobsOverviewSchema>;

/** One job that failed for good (a row of `jobs.failures`). */
export const jobFailureSchema = z.object({
  id: z.string(),
  queue: z.string(),
  job: z.string(),
  tenantId: z.string().nullable(),
  /** The event it ran for; null for a scheduled job. */
  outboxId: z.string().nullable(),
  attempts: z.number().int(),
  code: z.string(),
  message: z.string(),
  failedAt: z.string(),
  state: jobFailureStateSchema,
});
export type JobFailureEntry = z.infer<typeof jobFailureSchema>;

const jobFailureRef = z.object({ id: z.string() });

const jobs = {
  overview: adminProcedure('jobs.read').output(jobsOverviewSchema),
  /** Newest first; pass `nextCursor` as `cursor` for the next page. `limit` 1 to 100, default 50. */
  failures: adminProcedure('jobs.read')
    .input(
      z.object({
        state: jobFailureStateSchema.optional(),
        tenantId: z.string().optional(),
        cursor: z.string().optional(),
        limit: z.number().int().min(1).max(100).optional(),
      }),
    )
    .output(z.object({ rows: z.array(jobFailureSchema), nextCursor: z.string().nullable() })),
  /** Runs the failed job of an event again; only an `open` failure with an event. */
  retry: adminProcedure('jobs.manage')
    .input(jobFailureRef)
    .output(z.object({ ok: z.literal(true) })),
  /** Gives the failed job up: its event counts as done for this job. Only an `open` failure. */
  discard: adminProcedure('jobs.manage')
    .input(jobFailureRef)
    .output(z.object({ ok: z.literal(true) })),
};

export const creditBandSchema = z.object({ belowPct: z.number(), creditPct: z.number() });
export type CreditBand = z.infer<typeof creditBandSchema>;

/** A month of the service credits: its availability and how far computing and applying went. */
export const creditMonthSchema = z.object({
  /** `YYYY-MM`. */
  month: z.string(),
  availabilityPct: z.number(),
  source: z.enum(['betterstack', 'file', 'manual']),
  held: z.boolean(),
  /** ISO time; null until a whole computation has run (and again after a changed figure). */
  computedAt: z.string().nullable(),
  /** ISO time; set once no computed credit is left to apply. */
  appliedAt: z.string().nullable(),
  /** The number of tenant rows of the month. */
  tenants: z.number(),
  /** The credits of rows computed or applied, by currency, in minor units. */
  totals: z.array(z.object({ currency: z.string(), creditMinor: z.number() })),
});
export type CreditMonth = z.infer<typeof creditMonthSchema>;

/** One tenant's credit of a month, in minor units of `currency`. */
export const creditRowSchema = z.object({
  tenantId: z.string(),
  /** The tenant's name; '' when the tenant is gone. */
  name: z.string(),
  feeMinor: z.number(),
  currency: z.string(),
  creditPct: z.number(),
  creditMinor: z.number(),
  state: z.enum(['none', 'computed', 'applied', 'waived']),
  appliedAt: z.string().nullable(),
  reason: z.string().nullable(),
});
export type CreditRow = z.infer<typeof creditRowSchema>;

/** A tenant a page could not compute or apply: its id and a code, never a message. */
const creditFailure = z.object({ tenantId: z.string(), code: z.string() });
/** A page of the work: `done` when nothing is left, else pass `next` as `after`. */
const creditPaging = { done: z.boolean(), next: z.string().nullable() };
const pageLimit = z.number().int().min(1).max(200).optional();

const credits = {
  /** The months with a figure, newest first; `limit` default 50. */
  months: adminProcedure('credits.read')
    .input(z.object({ cursor: z.string().optional(), limit: pageLimit }))
    .output(z.object({ items: z.array(creditMonthSchema), nextCursor: z.string().nullable() })),
  /** The tenants of a month (`YYYY-MM`) in tenant id order; `limit` default 50. */
  month: adminProcedure('credits.read')
    .input(z.object({ month: z.string(), cursor: z.string().optional(), limit: pageLimit }))
    .output(
      z.object({
        month: z.string(),
        availabilityPct: z.number(),
        items: z.array(creditRowSchema),
        nextCursor: z.string().nullable(),
      }),
    ),
  /** The bands, highest `belowPct` first. */
  schedule: adminProcedure('credits.read').output(z.object({ bands: z.array(creditBandSchema) })),
  /** Replaces the bands (1 to 10, distinct, credit ascending as availability falls). */
  setSchedule: adminProcedure('credits.manage')
    .input(z.object({ bands: z.array(creditBandSchema) }))
    .output(z.object({ bands: z.array(creditBandSchema) })),
  /**
   * Types the availability of a month that is over (0 to 100; note at most 500 characters).
   * `staffId`: who typed it; another one's session answers `CONFLICT` `other_staff`.
   */
  setUptime: adminProcedure('credits.manage')
    .input(
      z.object({
        month: z.string(),
        availabilityPct: z.number(),
        note: z.string().nullable().optional(),
        staffId: z.string().optional(),
      }),
    )
    .output(creditMonthSchema),
  /** Computes one page of the month's credits, after the tenant id `after`. */
  compute: adminProcedure('credits.manage')
    .input(z.object({ month: z.string(), after: z.string().optional() }))
    .output(creditMonthSchema.extend({ failed: z.array(creditFailure), ...creditPaging })),
  /** Applies one page of the month's computed credits, after the tenant id `after`. */
  apply: adminProcedure('credits.manage')
    .input(z.object({ month: z.string(), after: z.string().optional() }))
    .output(z.object({ applied: z.number(), failed: z.array(creditFailure), ...creditPaging })),
  /** Holds a month (no credit is applied) or releases it. */
  hold: adminProcedure('credits.manage')
    .input(z.object({ month: z.string(), held: z.boolean() }))
    .output(creditMonthSchema),
  /** Waives one tenant's computed credit of a month; the reason is 1 to 500 characters. */
  waive: adminProcedure('credits.manage')
    .input(z.object({ tenantId: z.string(), month: z.string(), reason: z.string() }))
    .output(creditRowSchema),
};

export const recordStorageTenantSchema = z.object({
  /** The layout the tenant's records use: the old table, being copied, or the new table. */
  records: z.enum(['legacy', 'copying', 'split']),
  /** The live records of each record type, as the counts job last wrote them (no record value). */
  types: z.array(
    z.object({
      typeId: z.string(),
      /** The type's key in the tenant's published configuration; null when it is not in it. */
      key: z.string().nullable(),
      count: z.number(),
      /** ISO time of the counting. */
      countedAt: z.string(),
    }),
  ),
  /** The indexed fields whose index is still being filled, oldest first. */
  filling: z.array(z.object({ typeId: z.string(), fieldId: z.string(), createdAt: z.string() })),
});
export type RecordStorageTenant = z.infer<typeof recordStorageTenantSchema>;

const recordStorage = {
  /** Which storage layout one tenant's records use, their counts per type and the fields being indexed. */
  tenant: adminProcedure('tenants.read').input(tenantId).output(recordStorageTenantSchema),
};

// The stored totals of one tenant (docs/design/part-32.md 4.3; track TS9B): which definitions it
// keeps and how they are doing, and adding, rebuilding and switching one off or on by hand. No
// answer holds a record value, a bucket, a dimension value or a sum.
export const totalsRollupSchema = z.object({
  id: z.string(),
  typeId: z.string(),
  /** The type's key in the tenant's published configuration; null when it is not in it. */
  typeKey: z.string().nullable(),
  /** Field refs: a custom field id or a system field name. */
  dateField: z.string().nullable(),
  grain: z.enum(['day', 'hour', 'none']),
  dims: z.array(z.string()),
  measures: z.array(z.string()),
  /** Who made it: the daily plan or staff. */
  source: z.enum(['plan', 'staff']),
  state: z.enum(['building', 'live', 'disabled', 'failed']),
  /** A fixed word saying why it is `disabled` or `failed`. */
  reason: z.string().nullable(),
  rowCount: z.number(),
  memberCount: z.number(),
  /** ISO times; null: not yet. */
  syncedAt: z.string().nullable(),
  checkedAt: z.string().nullable(),
  createdAt: z.string(),
});
export const totalsRollupsTenantSchema = z.object({
  /** Whether the tenant has the feature `totals.rollups`. */
  feature: z.boolean(),
  /** Oldest first. */
  rollups: z.array(totalsRollupSchema),
});
export type TotalsRollupsTenant = z.infer<typeof totalsRollupsTenantSchema>;

const totalsRollupId = z.object({ tenantId: z.string(), rollupId: z.string() });

const totalsRollups = {
  tenant: adminProcedure('tenants.read').input(tenantId).output(totalsRollupsTenantSchema),
  /**
   * Stores a definition (0 to 4 dimensions, 0 to 10 measured fields), which the background job
   * builds. A member the record type does not allow, or a limit, is `VALIDATION`; an active equal
   * definition is `CONFLICT`.
   */
  create: adminProcedure('totals.manage')
    .input(
      z.object({
        tenantId: z.string(),
        typeId: z.string(),
        dateField: z.string().nullable(),
        dims: z.array(z.string()),
        measures: z.array(z.string()),
      }),
    )
    .output(z.object({ id: z.string() })),
  /** Replaces a rollup by a new one, built again from the records; the answer is the new id. */
  rebuild: adminProcedure('totals.manage')
    .input(totalsRollupId)
    .output(z.object({ id: z.string() })),
  /** Off: `disabled`, and the daily plan does not undo it. On: rebuilt under a new id. */
  setEnabled: adminProcedure('totals.manage')
    .input(totalsRollupId.extend({ enabled: z.boolean() }))
    .output(z.object({ ok: z.literal(true) })),
};

// The reporting copies (docs/design/part-32.md 2.13 and 4, "Staff"; track TS9C): what this staff
// process sees of the copy of each tenant database. Database ids, numbers, times and a fixed word
// only: no URL, no host, no error text, nothing of a tenant.
export const reportingStatusSchema = z.object({
  /** One entry per tenant database of the platform, `main` first, then by id. */
  databases: z.array(
    z.object({
      id: z.string(),
      /** Whether this process has a reporting copy set for the database. */
      configured: z.boolean(),
      /** Whether reads of reports and exports may use the copy now. */
      usable: z.boolean(),
      /** Seconds the copy is behind the database itself; null when not known. */
      lagSeconds: z.number().nullable(),
      /** ISO time up to which the copy's data reaches; null when `lagSeconds` is null. */
      asOf: z.string().nullable(),
      /** Why the copy is not used; null when it is. */
      reason: z.enum(['not_configured', 'lag', 'error']).nullable(),
    }),
  ),
});
export type ReportingStatus = z.infer<typeof reportingStatusSchema>;

const reporting = {
  /** Whether each tenant database has a reporting copy, how far it is behind and why it is not used. */
  status: adminProcedure('jobs.read').output(reportingStatusSchema),
};

// The restore of one tenant to a past moment (docs/design/part-38.md 4.1; track TRST1): a dry run
// (`preview`) whose report staff read, then the real run of exactly that dry run (`start`). Both
// only write the run row and queue the staff job `staff.tenant_restore.run`; the tenant's feature
// `tenant_restore` must be on. No procedure returns record data or a URL: `get` returns the
// run's report (counts and ids).
const restoreState = z.enum([
  'requested',
  'snapshot',
  'checking',
  'counting',
  'staging',
  'swapping',
  'auth',
  'finishing',
  'needs_command',
  'done',
  'failed',
  'cancelled',
]);
const restoreRunId = z.object({ runId: z.string() });

export const restoreRunSchema = z.object({
  id: z.string(),
  tenantId: z.string(),
  /** The restore point, ISO in UTC. */
  at: z.string(),
  dryRun: z.boolean(),
  /** A real run's dry run; null for a dry run. */
  previewId: z.string().nullable(),
  state: restoreState,
  reason: z.string(),
  options: z.object({
    restoreRemovedAccess: z.boolean().optional(),
    confirmAccessChanges: z.boolean().optional(),
  }),
  /** The report of design 3.3: counts and ids only. */
  report: opaque,
  errorCode: z.string().nullable(),
  /** The staff user who asked. */
  requestedBy: z.string(),
  via: z.enum(['api', 'command']),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  swappedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
});
export type RestoreRunDetail = z.infer<typeof restoreRunSchema>;

export const restoreRunSummarySchema = restoreRunSchema.pick({
  id: true,
  tenantId: true,
  at: true,
  dryRun: true,
  state: true,
  createdAt: true,
  finishedAt: true,
});

const tenantRestore = {
  /** A dry run of the tenant to `at`: its report says what a real run would change. */
  preview: adminProcedure('tenants.restore')
    .input(
      z.object({
        tenantId: z.string(),
        /** ISO 8601 with `Z` or an offset, at least one minute ago. */
        at: z.string(),
        /** Why (3 to 500 characters); kept in the run row and the staff log. */
        reason: z.string(),
      }),
    )
    .output(restoreRunId),
  /** The real run of a dry run that finished within 24 hours, with its `at` and `reason`. */
  start: adminProcedure('tenants.restore')
    .input(
      z.object({
        previewRunId: z.string(),
        /** The tenant's subdomain, typed again. */
        confirmSubdomain: z.string(),
        restoreRemovedAccess: z.boolean().optional(),
        /** Required when the dry run found sign-in access that changes. */
        confirmAccessChanges: z.boolean().optional(),
        /**
         * Records and comments deleted since the restore point that stay deleted: ids of the dry
         * run's `deleted.ids` and `deleted.comments.ids`, or `all`. Those a person asked to have deleted belong here.
         * What was deleted because of one of them stays deleted with it.
         */
        keepDeleted: z.union([z.literal('all'), z.array(z.string()).max(10_000)]).optional(),
        /** Required when anything of `deleted` comes back (a file always does): the others may. */
        confirmDeleted: z.boolean().optional(),
      }),
    )
    .output(restoreRunId),
  /** Ends a run before its swap. */
  cancel: adminProcedure('tenants.restore')
    .input(restoreRunId)
    .output(z.object({ state: restoreState })),
  get: adminProcedure('tenants.read').input(restoreRunId).output(restoreRunSchema),
  /** Newest first; without `tenantId` the runs of every tenant whose `tenant_restore` is on. */
  list: adminProcedure('tenants.read')
    .input(
      z.object({
        tenantId: z.string().optional(),
        /** The `nextCursor` of the page before. */
        cursor: z.string().optional(),
        limit: z.number().int().min(1).max(100).optional(),
      }),
    )
    .output(
      z.object({
        rows: z.array(restoreRunSummarySchema),
        /** `null` when no row follows the page. */
        nextCursor: z.string().nullable(),
      }),
    ),
};

/** Whether a plan is offered: a `retired` plan stays with the tenants on it but is not sold. */
export const planStatusSchema = z.enum(['active', 'retired']);

/** A plan as staff manage it (`platform.plans`, docs/design/part-06.md 3.3). */
export const planSchema = z.object({
  /** The identity of the plan; never changes. */
  key: z.string(),
  name: z.string(),
  /** A language map: language tag to text. */
  description: z.record(z.string(), z.string()),
  status: planStatusSchema,
  /** Shown to tenants in the client's plan list (when also `active`). */
  public: z.boolean(),
  sort: z.number().int(),
  seatMin: z.number().int(),
  /** `null`: no upper bound. */
  seatMax: z.number().int().nullable(),
  /** The billing policy the plan's tenants follow; `null` is the policy `default`. */
  billingPolicy: z.string().nullable(),
  /** The feature keys of the plan, sorted. */
  features: z.array(z.string()),
  limits: z.record(z.string(), z.number()),
  /** The tenants on the plan, closed ones included. */
  tenantCount: z.number().int(),
  /** The family of the offer a company can go on with once this plan has ended; null or absent: none. */
  nextFamily: z.string().nullable().optional(),
  /**
   * Changes exactly when a field `plans.save` writes changes (not the features, limits or
   * `tenantCount`); `plans.save` takes it back as `expectedVersion`.
   */
  version: z.string(),
});
export type Plan = z.infer<typeof planSchema>;

export const planSaveInputSchema = z.object({
  key: z.string(),
  name: z.string(),
  description: z.record(z.string(), z.string()),
  public: z.boolean(),
  sort: z.number().int(),
  seatMin: z.number().int(),
  seatMax: z.number().int().nullable(),
  billingPolicy: z.string().nullable(),
  status: planStatusSchema,
  /**
   * The offer a company can go on with once this plan has ended, by its family: one whose offered version has no
   * end and needs no card. Null: none. Left out: as it is stored, which an older page does. Refused
   * (`VALIDATION` at `nextFamily`), when it is another one than stored: `unknown_offer`, `offer_not_offered`,
   * `offer_has_end`, `offer_needs_card`.
   */
  nextFamily: z.string().nullable().optional(),
  /**
   * `new` for a plan that must not exist yet (`CONFLICT`, reason `plan_exists`), else the `version`
   * the plan was read with (`CONFLICT`, reason `stale`, when it was changed since). Omitted: the
   * save overwrites whatever is there.
   */
  expectedVersion: z.string().optional(),
});
export type PlanSaveInput = z.infer<typeof planSaveInputSchema>;

const planKey = z.object({ key: z.string() });

// The prices of a plan as lines whose amount never changes (`platform.plan_prices`, TOF2S04, Q42.212).
// Amounts are per user and interval, in the minor units of `@erp/money`; currencies in capitals.
const priceInterval = z.enum(['month', 'year']);
const lineTax = z.enum(['exclusive', 'inclusive']);

export const planPriceLineSchema = z.object({
  id: z.string(),
  /** Who sells at this price. */
  seller: z.object({ key: z.string(), name: z.string() }),
  /** True: a price of Stripe's live mode. Lines of the mode that is not `mode` are only read. */
  livemode: z.boolean(),
  currency: z.string(),
  amountMinor: z.number().int(),
  interval: priceInterval,
  tax: lineTax,
  /**
   * `making`: its Stripe price is not there yet, `plans.priceMake` with the same id and content goes on.
   * `ready`: made, never in use, also when it was stopped. `stopped`: it was in use and is not now.
   */
  state: z.enum(['making', 'ready', 'in_use', 'stopped']),
  createdAt: z.string(),
  /** Since when it is, or last was, in use; null: it never was. */
  usedFrom: z.string().nullable(),
  usedUntil: z.string().nullable(),
  /**
   * The open companies on the plan that have this price: noted for their current subscription, or, without
   * one, held from their signup. See `unnoted` for those this cannot count.
   */
  tenantCount: z.number().int(),
  /** The published offers that name it in the version they offer now; they go on selling it when it is stopped. */
  offers: z.number().int(),
  /**
   * What Stripe says of its price now. `archived`, `differs`, `missing`: nothing is sold at it.
   * `not_answered`: nothing is known. Null: `making`, or a line of the other mode, which is not asked about.
   */
  check: z.enum(['ok', 'archived', 'differs', 'missing', 'not_answered']).nullable(),
});
export type PlanPriceLine = z.infer<typeof planPriceLineSchema>;

/** The prices of a plan, those of both modes; the answer of `plans.prices` and of every `plans.price*`. */
export const planPricesSchema = z.object({
  key: z.string(),
  /** The mode of this server's key; null: none is set, lines are listed and every write is refused. */
  mode: z.object({ livemode: z.boolean(), source: z.enum(['stripe', 'standin']) }).nullable(),
  /** The currency a visitor is shown when lines of several are in use. */
  saleCurrency: z.string().nullable(),
  /** Changes when the plan is saved, and when a line is made, finished, put in use or stopped. */
  version: z.string(),
  /**
   * While no line was ever in use in this mode: the price the plan is sold at by its lookup key, which
   * `plans.priceAdopt` takes over. `unspecified`: the tax has to be set at Stripe first.
   */
  today: z
    .object({
      amountMinor: z.number().int(),
      currency: z.string(),
      interval: priceInterval,
      tax: z.enum(['exclusive', 'inclusive', 'unspecified']),
    })
    .nullable(),
  /**
   * Why `today` is null though the plan may be sold at such a price: Stripe did not say (`not_answered`),
   * or there is one that cannot be shown (`not_readable`). Null: `today` is the whole answer.
   */
  todayProblem: z.enum(['not_answered', 'not_readable']).nullable(),
  /**
   * The open companies on the plan with a current subscription of which no line is noted yet: they paid
   * before there was one, and are noted at their next payment event. No line's `tenantCount` has them.
   */
  unnoted: z.number().int(),
  /** The newest first. */
  lines: z.array(planPriceLineSchema),
});
export type PlanPrices = z.infer<typeof planPricesSchema>;

const priceMove = z.object({ key: z.string(), id: z.string(), expectedVersion: z.string() });

/** Plans as data (Q6.33, Q6.46). Every write answers with the plan after the change. */
const plans = {
  list: adminProcedure('tenants.read').output(z.object({ plans: z.array(planSchema) })),
  get: adminProcedure('tenants.read').input(planKey).output(planSchema),
  /**
   * Creates the plan of `key`, or edits it; a plan with tenants cannot be retired (`CONFLICT`).
   * `expectedVersion` keeps two staff from overwriting each other.
   */
  save: adminProcedure('plans.write').input(planSaveInputSchema).output(planSchema),
  /** `on` true gives the plan the feature, false takes it away; never `admin.core`. */
  setFeature: adminProcedure('plans.write')
    .input(z.object({ key: z.string(), feature: z.string(), on: z.boolean() }))
    .output(planSchema),
  /** `value` null removes the limit from the plan. */
  setLimit: adminProcedure('plans.write')
    .input(z.object({ key: z.string(), limitKey: z.string(), value: z.number().int().nullable() }))
    .output(planSchema),
  /** The prices of a plan, with what is needed to judge them. It asks Stripe, and waits a few seconds at most. */
  prices: adminProcedure('tenants.read').input(planKey).output(planPricesSchema),
  /**
   * Makes a price; it is not in use by that. `expectedVersion` of every `price*`: the `version` the
   * decision was made on (`CONFLICT`, `stale`, when it is another by now). `id`: from `newId()`, one per
   * opened form. The same id and content again goes on with a line that was not finished, or answers the
   * finished one, whatever the version.
   */
  priceMake: adminProcedure('plans.write')
    .input(
      z.object({
        key: z.string(),
        id: z.string(),
        currency: z.string(),
        amountMinor: z.number().int(),
        interval: priceInterval,
        tax: lineTax,
        expectedVersion: z.string(),
      }),
    )
    .output(planPricesSchema),
  /**
   * Takes over the price the plan is sold at by its lookup key, as its first line in use; the signups and
   * trials that began at it keep it. `seen`: `today` as it was shown. Nothing changes at Stripe.
   */
  priceAdopt: adminProcedure('plans.write')
    .input(
      z.object({
        key: z.string(),
        seen: z.object({
          amountMinor: z.number().int(),
          currency: z.string(),
          interval: priceInterval,
        }),
        expectedVersion: z.string(),
      }),
    )
    .output(planPricesSchema),
  /**
   * Puts a price in use, in place of the one of its currency and interval, once Stripe said that it is
   * what the line says. `CONFLICT`, `take_over_first`: the plan is still sold by its lookup key.
   */
  priceUse: adminProcedure('plans.write').input(priceMove).output(planPricesSchema),
  /** Takes a price out of use and puts none in. Who has it keeps it. */
  priceStop: adminProcedure('plans.write').input(priceMove).output(planPricesSchema),
};

/** The stage rules of a plan or tenant (`platform.billing_policy`, docs/design/part-06.md 2.14). */
export const billingPolicySchema = z.object({
  key: z.string(),
  name: z.string(),
  graceDays: z.number().int(),
  shutDays: z.number().int(),
  trialReadonlyDays: z.number().int(),
  /** Days after the payment failed on which a reminder goes out, ascending. */
  reminderDays: z.array(z.number().int()),
  /** Days before a trial ends on which a reminder goes out, descending. */
  trialReminderDays: z.array(z.number().int()),
  /** The features that stay on while read-only; `null`: all of them. */
  readonlyFeatures: z.array(z.string()).nullable(),
  /** ISO time of the last change; `billingPolicies.save` takes it back as `expectedUpdatedAt`. */
  updatedAt: z.string(),
  updatedBy: z.string().nullable(),
  /** The plans that name the policy. */
  plans: z.array(z.string()),
});
export type BillingPolicy = z.infer<typeof billingPolicySchema>;

export const billingPolicySaveInputSchema = z.object({
  key: z.string(),
  name: z.string(),
  graceDays: z.number().int(),
  shutDays: z.number().int(),
  trialReadonlyDays: z.number().int(),
  reminderDays: z.array(z.number().int()),
  trialReminderDays: z.array(z.number().int()),
  readonlyFeatures: z.array(z.string()).nullable(),
  /**
   * `new` for a policy that does not exist yet, else the `updatedAt` the policy was read with: a
   * policy someone changed in between is refused (`CONFLICT`, reason `stale`).
   */
  expectedUpdatedAt: z.string(),
});
export type BillingPolicySaveInput = z.infer<typeof billingPolicySaveInputSchema>;

/** The billing policies; there is no delete, and `default` keeps its key. */
const billingPolicies = {
  list: adminProcedure('tenants.read').output(z.object({ policies: z.array(billingPolicySchema) })),
  save: adminProcedure('plans.write')
    .input(billingPolicySaveInputSchema)
    .output(billingPolicySchema),
};

/** Who a trial offer is for: a code, one address, or everyone who signs up for the plan. */
export const trialOfferScopeSchema = z.enum(['campaign', 'plan', 'prospect']);
/** `draft`: made and given to nobody until it is published (saved as `active`). */
export const trialOfferStatusSchema = z.enum(['draft', 'active', 'ended']);

/**
 * One version of an offer as staff manage it (`platform.trial_offers`, docs/design/part-06.md 3.3
 * and part-42.md 3.4). What a published version gives never changes: a save with other content makes
 * a new version, and whoever was shown or holds the older one keeps it. The versions of one offer
 * share `family`, and with it `uses`, `maxUses`, `validUntil` and the end.
 */
export const trialOfferSchema = z.object({
  id: z.string(),
  scope: trialOfferScopeSchema,
  /** Scope `campaign` only. */
  code: z.string().nullable(),
  planKey: z.string(),
  /** Scope `prospect` only, lower case. */
  email: z.string().nullable(),
  /** Absent: the offer has no end. */
  days: z.number().int().optional(),
  cardRequired: z.boolean(),
  /** Feature keys that are off during the trial. */
  featuresOff: z.array(z.string()),
  /** Limits that apply during the trial, by key. */
  limits: z.record(z.string(), z.number()),
  maxUses: z.number().int().nullable(),
  /** Written by signups only. */
  uses: z.number().int(),
  validUntil: z.string().nullable(),
  status: trialOfferStatusSchema,
  createdBy: z.string(),
  createdAt: z.string(),
  /** The offer this is a version of: the id of its first version. */
  family: z.string().optional(),
  /** True for the one version of the family that a new visitor gets. */
  offered: z.boolean().optional(),
  /** The keys of the record types the company may add to and change; null: all. */
  recordTypes: z.array(z.string()).nullable().optional(),
  /** The `family` of the offer a company may go on with after this one; null: none. */
  nextFamily: z.string().nullable().optional(),
  /** Of an offer without an end: how many open workspaces one address may have on it. */
  perPerson: z.number().int().optional(),
  /** Its name for a visitor, by language; null: none. */
  title: z.record(z.string(), z.string()).nullable().optional(),
  /** Its text for a visitor, by language; null: none. */
  description: z.record(z.string(), z.string()).nullable().optional(),
  /** The line of the plan's prices this version is sold at; null: the plan's price in use. */
  priceId: z.string().nullable().optional(),
  /** That line, as a page says it; `inUse`: new customers of the plan get it too. Null without `priceId`. */
  price: z
    .object({
      id: z.string(),
      /** Per user and interval, in the minor units of `@erp/money`. */
      amountMinor: z.number().int(),
      /** Three capital letters. */
      currency: z.string(),
      interval: z.enum(['month', 'year']),
      tax: z.enum(['exclusive', 'inclusive']),
      inUse: z.boolean(),
    })
    .nullable()
    .optional(),
  /**
   * Changes exactly when a field an edit writes changes (not `uses`); `trials.offers.save` takes
   * it back as `expectedVersion`.
   */
  version: z.string(),
});
export type TrialOffer = z.infer<typeof trialOfferSchema>;

export const trialOfferSaveInputSchema = z.object({
  /**
   * Absent: a new offer. Of a draft: the draft is changed. Of a published version: with the same
   * content `status`, `maxUses` and `validUntil` are written for the whole offer; with other content
   * (`days` to `featuresOff`, `limits`, and `recordTypes` to `priceId`) a new version is made, is
   * offered from now on and is the answer. `scope`, `code`, `email` and `planKey` are then fixed
   * (`VALIDATION`, `immutable`).
   */
  id: z.string().optional(),
  scope: trialOfferScopeSchema,
  code: z.string().nullable().optional(),
  planKey: z.string(),
  email: z.string().nullable().optional(),
  /** Null: no end, only without a card and on a plan whose records can be exported (`no_export`). */
  days: z.number().int().nullable(),
  cardRequired: z.boolean(),
  /** Omitted: `TRIAL_DEFAULTS` (@erp/config) for a new offer, unchanged for an edit. */
  featuresOff: z.array(z.string()).optional(),
  /**
   * Omitted: the defaults for a new offer, unchanged for an edit. Given: all limits of the offer,
   * but a guard of `TRIAL_DEFAULTS.limits` that is absent, here or in the edited offer, is stored
   * with its default. With a card `seats` may not be above the fewest seats the plan sells
   * (`limits.seats`, `card_seats`; `trials.offers.reoffer` asks the same).
   */
  limits: z.record(z.string(), z.number().int()).optional(),
  maxUses: z.number().int().nullable().optional(),
  validUntil: z.string().nullable().optional(),
  /** Omitted: `active` for a new offer, unchanged for an edit. A published one is no draft again. */
  status: trialOfferStatusSchema.optional(),
  /**
   * The next five omitted: none, all kinds and one workspace for a new offer, unchanged for an edit.
   * At most 50 kinds, each once.
   */
  recordTypes: z.array(z.string()).nullable().optional(),
  /** The `family` of another offer that is published and not ended. */
  nextFamily: z.string().nullable().optional(),
  perPerson: z.number().int().optional(),
  /** At most 80 characters a language; an empty text is none. */
  title: z.record(z.string(), z.string()).nullable().optional(),
  /** At most 600 characters a language. */
  description: z.record(z.string(), z.string()).nullable().optional(),
  /**
   * A price of the plan (`plans.prices`), in use or not; null: the plan's price in use. Omitted: none for a
   * new offer, unchanged for an edit. Refused (`VALIDATION`, `priceId`): `invalid_id`, `unknown_price`,
   * `other_plan`, `payments_not_set_up`, `other_mode`, `not_ready`, `price_differs` (not what the line says
   * at Stripe), `take_over_first` (the plan is still sold by its lookup key) and `not_answered` (Stripe is
   * silent: the same again can end well). Of a published version that gives what it gave nothing is asked,
   * unless it had ended and is opened again.
   */
  priceId: z.string().nullable().optional(),
  /**
   * Only with `id`: the `version` the offer was read with; an offer changed since, or a version that
   * is not the offered one any more, is refused (`CONFLICT`, reason `stale`). Omitted: the save
   * overwrites whatever is there.
   */
  expectedVersion: z.string().optional(),
});
export type TrialOfferSaveInput = z.infer<typeof trialOfferSaveInputSchema>;

/** A company whose trial runs (`billing_state`: `trialing`), as `trials.running` lists it. */
export const runningTrialSchema = z.object({
  tenantId: z.string(),
  name: z.string(),
  planKey: z.string(),
  /** The version the company is on; null: a trial whose offer nobody stored. */
  offer: z
    .object({
      id: z.string(),
      /** What the versions of one offer share. */
      family: z.string(),
      code: z.string().nullable(),
      title: z.record(z.string(), z.string()).nullable(),
    })
    .nullable(),
  /** True: the trial of a subscription; false: a trial without a card. */
  cardRequired: z.boolean(),
  /** The moment it ends, ISO; null: the subscription names none. */
  lastDay: z.string().nullable(),
});
export type RunningTrial = z.infer<typeof runningTrialSchema>;

/** What came of a version, or of a whole offer. */
export const trialFiguresSchema = z.object({
  /** Signups that were shown it. */
  signups: z.number().int(),
  /** Companies that exist and began on it or took it later. */
  workspaces: z.number().int(),
  /** Those of them that pay now, or whose payment is overdue. */
  paying: z.number().int(),
});
export const offerFiguresSchema = z.object({
  family: z.string(),
  /** Oldest first. */
  versions: z.array(trialFiguresSchema.extend({ id: z.string() })),
  /** A company that used two versions counts once. */
  all: trialFiguresSchema,
  /**
   * Places of the offer that are taken and not in `uses` yet: `held` by payment pages that are open, each
   * for a while, and `waiting`: paid, and the company is not made yet. Zero for an offer without `maxUses`.
   * For staff only: a visitor is never told such a number.
   */
  held: z.number().int(),
  waiting: z.number().int(),
});
export type OfferFigures = z.infer<typeof offerFiguresSchema>;

/** Trial offers and the extension of a card-less trial (Q6.34, Q6.35). */
const trials = {
  /** The trials that run, the nearest last day first; 50 in a page, `next` is the next `cursor`. */
  running: adminProcedure('tenants.read')
    .input(
      z.object({
        cursor: z.string().optional(),
        offerFamily: z.string().optional(),
        cardRequired: z.boolean().optional(),
      }),
    )
    .output(z.object({ trials: z.array(runningTrialSchema), next: z.string().nullable() })),
  offers: {
    /** Every version of every offer, newest first; each filter is optional. */
    list: adminProcedure('tenants.read')
      .input(
        z.object({
          scope: trialOfferScopeSchema.optional(),
          status: trialOfferStatusSchema.optional(),
          planKey: z.string().optional(),
        }),
      )
      .output(z.object({ offers: z.array(trialOfferSchema) })),
    /**
     * Makes an offer, changes a draft or makes a version (see `id`); at most one active `plan` offer
     * per plan, and one active offer per code (`CONFLICT`).
     */
    save: adminProcedure('plans.write').input(trialOfferSaveInputSchema).output(trialOfferSchema),
    /**
     * Offers this version again, in place of the one of its family that is offered now; it must be
     * `active` (`VALIDATION`, `id`, `not_active`). Nothing is written anew, and for the offered one
     * nothing changes. A version with a price of its own is looked at as `save` looks at it: the refusals
     * of `priceId` stand at `id`, and `CONFLICT`, `stale`: the offer changed meanwhile.
     */
    reoffer: adminProcedure('plans.write')
      .input(z.object({ id: z.string() }))
      .output(trialOfferSchema),
    /** Ends the offer with all its versions; ending an ended offer changes nothing. */
    end: adminProcedure('plans.write')
      .input(z.object({ id: z.string() }))
      .output(trialOfferSchema),
    /** Signups, workspaces and paying companies per offer, newest first; an unknown family is left out. */
    figures: adminProcedure('tenants.read')
      .input(z.object({ families: z.array(z.string()).optional() }))
      .output(z.object({ offers: z.array(offerFiguresSchema) })),
  },
  /**
   * Sets the end of a card-less trial that is running or just ended; `reason` is required. `until` is no
   * earlier than the present end (`before_end`) and at most 365 days from now (`too_far`).
   */
  extend: adminProcedure('billing.override')
    .input(z.object({ tenantId: z.string(), until: z.string(), reason: z.string() }))
    .output(overridesSchema),
};

// The fleet for staff (docs/design/part-11.md 4.4, track T11D): the figures of every active tenant,
// one tenant's health, the alerts and the isolation checks. `fleet.read` reads them (owner,
// support); `alerts.manage` acknowledges or closes an alert and runs the isolation check now.
// Health holds numbers, codes and dates; an alert's `title` and `body` come from the server's
// catalog, filled with its parameters (ids, days, counts, codes), never a value of tenant data.
/** One tenant's health snapshot (the row of `platform.tenant_health`), refreshed every 15 minutes. */
export const tenantHealthSchema = z.object({
  tenantId: z.string(),
  /** ISO time of the snapshot. */
  refreshedAt: z.string(),
  state: healthStateSchema,
  reasons: z.array(healthReasonSchema),
  /** `YYYY-MM-DD`: the latest day with `api_calls`. */
  lastActiveDay: z.string().nullable(),
  apiCalls7d: z.number(),
  apiErrors7d: z.number(),
  emails30d: z.number(),
  aiTokens30d: z.number(),
  records: z.number().nullable(),
  seats: z.number().nullable(),
  storageBytes: z.number().nullable(),
  openJobFailures: z.number(),
  configVersion: z.number().nullable(),
  pins: z.array(z.object({ templateId: z.string(), key: z.string(), version: z.number().int() })),
});
export type TenantHealthSnapshot = z.infer<typeof tenantHealthSchema>;

export const alertSeveritySchema = z.enum(['info', 'warning', 'critical']);

/** One alert (a row of `platform.alerts`) with its text resolved from the catalog. */
export const alertSchema = z.object({
  id: z.string(),
  key: z.string(),
  rule: z.string(),
  severity: alertSeveritySchema,
  code: z.string(),
  subjectKind: z.enum(['platform', 'database', 'tenant', 'rollout', 'operation']),
  subjectId: z.string().nullable(),
  /**
   * Ids, days, months, times, counts and codes: what the rule declared, never free text. An alert
   * closed by hand (`alerts.resolve`) carries `resolvedBy: 'staff'` beside them.
   */
  params: z.record(z.string(), z.union([z.number(), z.string()])),
  firstSeenAt: z.string(),
  lastSeenAt: z.string(),
  resolvedAt: z.string().nullable(),
  acknowledgedAt: z.string().nullable(),
  acknowledgedBy: z.string().nullable(),
  notifiedAt: z.string().nullable(),
  title: z.string(),
  body: z.string(),
  /** True when `alerts.resolve` closes it as it stands now; absent or false: it cannot. */
  resolvable: z.boolean().optional(),
  /**
   * In `alerts.list` only: who closed the alert by hand (`alerts.resolve`) and the note, from the
   * staff audit log, so only for a caller with `audit.read`. `name` null: that staff member is gone.
   */
  closedBy: z
    .object({ staffId: z.string(), name: z.string().nullable(), note: z.string() })
    .optional(),
});
export type AlertEntry = z.infer<typeof alertSchema>;

/** One database of an isolation check: what the probe found, or the code of its error. */
export const isolationCheckDatabaseSchema = z.object({
  id: z.string(),
  relations: z.number(),
  defects: z.array(
    z.object({
      code: z.string(),
      relation: z.string().optional(),
      role: z.string().optional(),
      detail: z.string(),
    }),
  ),
  error: z.string().optional(),
});

/** One run of the isolation check (a row of `platform.isolation_checks`). */
export const isolationCheckSchema = z.object({
  id: z.string(),
  checkedAt: z.string(),
  ok: z.boolean(),
  durationMs: z.number(),
  databases: z.array(isolationCheckDatabaseSchema),
});
export type IsolationCheckEntry = z.infer<typeof isolationCheckSchema>;

export const fleetOverviewSchema = z.object({
  /** Active tenants by the state of their snapshot; `unknown` for those without one. */
  states: z.object({
    ok: z.number(),
    watch: z.number(),
    bad: z.number(),
    unknown: z.number(),
  }),
  /** ISO time of the oldest snapshot of an active tenant; null when there is none. */
  oldestRefresh: z.string().nullable(),
  openAlerts: z.object({ critical: z.number(), warning: z.number(), info: z.number() }),
  lastIsolationCheck: z.object({ checkedAt: z.string(), ok: z.boolean() }).nullable(),
});
export type FleetOverview = z.infer<typeof fleetOverviewSchema>;

/** A page size of the fleet lists: 1 to 100, default 50. */
const fleetPageLimit = z.number().int().min(1).max(100).optional();

const fleet = {
  /** The figures of the fleet: health states, the oldest snapshot, open alerts, the last check. */
  overview: adminProcedure('fleet.read').output(fleetOverviewSchema),
  /** One tenant's snapshot and its daily metrics of the last `days` (30 or 90, default 30) days. */
  health: adminProcedure('fleet.read')
    .input(
      z.object({ tenantId: z.string(), days: z.union([z.literal(30), z.literal(90)]).optional() }),
    )
    .output(
      z.object({
        snapshot: tenantHealthSchema.nullable(),
        /** One entry per day with usage, oldest first. */
        series: z.array(z.object({ day: z.string(), metrics: z.record(z.string(), z.number()) })),
      }),
    ),
};

/** The length of the note of `alerts.resolve`, in characters after trimming. */
export const ALERT_NOTE_MIN = 3;
export const ALERT_NOTE_MAX = 500;

const alerts = {
  /**
   * Critical, warning, info, then the latest seen first; `state` default `open`; `tenantId` the
   * alerts about that tenant; `cursor` the `nextCursor` of the page before.
   */
  list: adminProcedure('fleet.read')
    .input(
      z.object({
        state: z.enum(['open', 'resolved', 'all']).optional(),
        severity: alertSeveritySchema.optional(),
        tenantId: z.string().optional(),
        cursor: z.string().optional(),
        limit: fleetPageLimit,
      }),
    )
    .output(z.object({ items: z.array(alertSchema), nextCursor: z.string().nullable() })),
  /** Acknowledges an open alert; an acknowledged one is returned unchanged, a resolved one is `CONFLICT`. */
  acknowledge: adminProcedure('alerts.manage')
    .input(z.object({ id: z.string() }))
    .output(alertSchema),
  /**
   * Closes an alert that only a person can settle, with a note of what was done; answers it closed.
   * `VALIDATION`: `id` `invalid_id`; `note` `required` (empty or blank), `too_short`, `too_long`
   * (`ALERT_NOTE_MIN` to `ALERT_NOTE_MAX` characters after trimming). `NOT_FOUND`: no such alert.
   * `CONFLICT`: `already_resolved`, or `not_allowed` when it is no alert a person closes
   * (`resolvable`). The note is kept in the staff audit row alone.
   */
  resolve: adminProcedure('alerts.manage')
    .input(z.object({ id: z.string(), note: z.string() }))
    .output(alertSchema),
};

const isolation = {
  /** The runs of the isolation check, newest first. */
  checks: adminProcedure('fleet.read')
    .input(z.object({ cursor: z.string().optional(), limit: fleetPageLimit }))
    .output(z.object({ items: z.array(isolationCheckSchema), nextCursor: z.string().nullable() })),
  /** Runs the isolation check now; `CONFLICT` `isolation_running` while another one runs. */
  run: adminProcedure('alerts.manage').output(isolationCheckSchema),
};

// The registry of tenant databases (docs/design/part-30.md 2.13 and 4.2, Q30.30): each row of
// `platform.databases` with its number of tenants and what the last migration left there. Never a
// credential, and never the reference the host gave the database.
export const databaseEntrySchema = z.object({
  id: z.string(),
  kind: z.enum(['shared', 'dedicated', 'restore']),
  host: z.enum(['neon', 'postgres', 'local']),
  region: z.string(),
  state: z.enum(['preparing', 'active', 'draining', 'disabled', 'retired']),
  /** Whether new tenants are placed on it (while it is `active`). */
  acceptsNew: z.boolean(),
  maxTenants: z.number(),
  maxBytes: z.number(),
  /** The tenants on it, closed ones included. */
  tenants: z.number(),
  /** Null until it was measured; `sizeMeasuredAt` is the ISO time of that. */
  sizeBytes: z.number().nullable(),
  sizeMeasuredAt: z.string().nullable(),
  /** ISO time of its last activity; null when none was noted. */
  touchedAt: z.string().nullable(),
  /**
   * Its migrations against those of the database that has the most: the same files (`ok`), fewer
   * (`behind`) or others (`changed`). Null when no migration run noted its version.
   */
  schema: z
    .object({
      status: z.enum(['ok', 'behind', 'changed']),
      applied: z.number(),
      latest: z.string(),
      migratedAt: z.string(),
    })
    .nullable(),
  note: z.string().nullable(),
});
export type DatabaseEntry = z.infer<typeof databaseEntrySchema>;

export const databaseUpdateInputSchema = z
  .object({
    id: z.string(),
    acceptsNew: z.boolean().optional(),
    state: z.enum(['active', 'draining', 'disabled']).optional(),
    maxTenants: z.number().int().min(1).max(2_147_483_647).optional(),
    maxBytes: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).optional(),
    note: z.string().max(500).optional(),
  })
  .refine(({ id: _, ...changes }) => Object.values(changes).some((v) => v !== undefined), {
    message: 'Name at least one change',
  });
export type DatabaseUpdateInput = z.infer<typeof databaseUpdateInputSchema>;

const databases = {
  /** Every database of the registry, by id, whatever its state. */
  list: adminProcedure('databases.read').output(z.object({ rows: z.array(databaseEntrySchema) })),
  /**
   * Changes the given settings of one row, with a staff audit row of what they were and are. An id
   * that is not there is `VALIDATION` `unknown_database`; a note with the `user:password@` of a URL is
   * `holds_credentials`. `CONFLICT` with `DATABASE_IN_USE` (disabling
   * a database that has tenants), `DATABASE_NOT_READY` (a change of state, or accepting tenants, of
   * a database that is `preparing` or `retired`, but for giving a creation up: `preparing` to
   * `disabled`; or bringing one into service that never passed the gate of the operator's command, or
   * whose credentials changed since: `pnpm db:databases set --state active` runs it) or
   * `DATABASE_BEHIND` (bringing one into service, or letting it take new tenants, while its schema is
   * not `ok`). Closing a database is refused for its tenants only.
   */
  update: adminProcedure('databases.manage')
    .input(databaseUpdateInputSchema)
    .output(z.object({ ok: z.literal(true) })),
};

// The platform's default design pack (QDSN.3, QDSN.6; track TDSNS): the pack every workspace
// shows unless it has its own choice and the feature `design.packs`. Every role that can open the
// admin app reads it; `design.manage` changes it.
export const platformDesignSchema = z.object({
  /** The stored default; `default` without a row or for a key the registry does not know. */
  pack: z.string(),
  /** Every pack of the registry with its catalog name, `default` first. */
  packs: z.array(z.object({ key: z.string(), nameKey: z.string() })),
});
export type PlatformDesign = z.infer<typeof platformDesignSchema>;

const design = {
  platformGet: adminProcedure('tenants.read').output(platformDesignSchema),
  /** A key the registry does not know: `VALIDATION` `unknown_pack`. One staff audit row per call. */
  platformSet: adminProcedure('design.manage')
    .input(z.object({ pack: z.string().max(100) }))
    .output(platformDesignSchema),
};

export const assistantSwitchModeSchema = z.enum(['on', 'ask_always', 'read_only', 'off']);
export type AssistantSwitchMode = z.infer<typeof assistantSwitchModeSchema>;

/**
 * The assistant's stop for everyone (docs/design/part-46.md section 3) and its last change, all
 * three null until staff made one. `on`: as each user chose; `ask_always`: every save is asked;
 * `read_only`: it changes nothing; `off`: it does nothing.
 */
export const assistantSwitchSchema = z.object({
  mode: assistantSwitchModeSchema,
  reason: z.string().nullable(),
  /** The staff id. */
  setBy: z.string().nullable(),
  /** ISO time. */
  setAt: z.string().nullable(),
});
export type AssistantSwitch = z.infer<typeof assistantSwitchSchema>;

const assistantSwitch = {
  get: adminProcedure('jobs.manage').output(assistantSwitchSchema),
  /**
   * For every workspace, within 10 s. One staff audit row per call, with the mode and the reason.
   * `expected` is the mode the person saw: when another one is stored by now, nothing is changed
   * and the answer is `CONFLICT` `stale`. Without it the mode is set whatever is stored.
   */
  set: adminProcedure('jobs.manage')
    .input(
      z.object({
        mode: assistantSwitchModeSchema,
        reason: z.string().trim().min(3).max(500),
        expected: assistantSwitchModeSchema.optional(),
      }),
    )
    .output(assistantSwitchSchema),
};

// The stop of the personal layer for every workspace (track TUP5, docs/design/part-47.md section
// 8): false stops a part in every process within 10 s; what users made is kept.
const personalSwitchParts = {
  layout: z.boolean(),
  fields: z.boolean(),
  pages: z.boolean(),
  share: z.boolean(),
};

/** The four parts and the last change, whose three values are null until staff made one. */
export const personalSwitchSchema = z.object({
  ...personalSwitchParts,
  reason: z.string().nullable(),
  /** The staff id. */
  setBy: z.string().nullable(),
  /** ISO time. */
  setAt: z.string().nullable(),
});
export type PersonalSwitch = z.infer<typeof personalSwitchSchema>;

export const personalSwitchInputSchema = z.object({
  ...personalSwitchParts,
  reason: z.string().trim().min(3).max(500),
});
export type PersonalSwitchInput = z.infer<typeof personalSwitchInputSchema>;

const personalSwitch = {
  get: adminProcedure('jobs.manage').output(personalSwitchSchema),
  /**
   * All four at once. One staff audit row per call, with the reason and the values before, also
   * when nothing changed. `VALIDATION` `too_short`: a reason of under 3 characters once those the
   * database cannot store are out.
   */
  set: adminProcedure('jobs.manage').input(personalSwitchInputSchema).output(personalSwitchSchema),
};

// Operations on one tenant, its retention settings, its deletion certificate and its retained
// files, and the archive runs of the tenant databases (track T11F, docs/design/part-11.md 2.12,
// 2.17 and 4.6). Lists page by an opaque `cursor` (the `nextCursor` of the page before; a malformed
// one is `VALIDATION`), `limit` 1 to 100, default 50.
export const operationKindSchema = z.enum(['delete', 'export']);
export const operationStateSchema = z.enum(['queued', 'running', 'done', 'failed', 'cancelled']);

/** A deletion or an export of one tenant (`platform.tenant_operations`); times in ISO UTC. */
export const operationSchema = z.object({
  id: z.string(),
  tenantId: z.string(),
  kind: operationKindSchema,
  state: operationStateSchema,
  /** The staff member who asked; null for the automatic deletion. */
  requestedBy: z.string().nullable(),
  reason: z.string().nullable(),
  notBefore: z.string(),
  /** Counts and codes, and the domains a deletion waits for while it does (`names`). */
  progress: z.record(z.string(), z.unknown()),
  result: z.record(z.string(), z.unknown()).nullable(),
  errorCode: z.string().nullable(),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
});
export type OperationEntry = z.infer<typeof operationSchema>;

/** A tenant's retention settings and its pending deletion. */
export const retentionSchema = z.object({
  /**
   * The days that count for this tenant once it is closed or shut because its subscription ended: 90, 30 for
   * a trial that never paid, or more when somebody chose more.
   */
  closedKeepDays: z.number().int(),
  /** Years the audit log is kept after the deletion (at least 7). */
  auditKeepYears: z.number().int(),
  /**
   * The day its data is kept until: `closedKeepDays` after it was closed, or after its last paid day or a later
   * date of staff when those are later; of one that is only shut because its subscription ended, after access
   * ended. Null while anybody can use it or a debt decides.
   */
  deleteAt: z.string().nullable(),
  /** The open (`queued` or `running`) deletion of the tenant. */
  pending: operationSchema.nullable(),
});
export type Retention = z.infer<typeof retentionSchema>;

/** The download link of a finished export. */
export const exportLinkSchema = z.object({
  /** The signed link (the admin host's own path for the local stand-in). */
  url: z.string(),
  /** When the link stops working (ISO UTC). */
  expiresAt: z.string(),
  bytes: z.number().int(),
  /** `tenant-<subdomain>.tar.gz`. */
  fileName: z.string(),
});
export type ExportLink = z.infer<typeof exportLinkSchema>;

/** What a deleted tenant leaves (`platform.deletion_certificates`): counts, file keys, Stripe ids. */
export const deletionCertificateSchema = z.object({
  tenantId: z.string(),
  operationId: z.string(),
  /** The tenant's name and subdomain when it was deleted. */
  name: z.string(),
  subdomain: z.string(),
  closedAt: z.string().nullable(),
  deletedAt: z.string(),
  /** The rows deleted, per tenant table. */
  rows: z.record(z.string(), z.number()),
  filesRemoved: z.number().int(),
  /** The retained files the deletion wrote. */
  retained: z.array(
    z.object({
      key: z.string(),
      rows: z.number(),
      bytes: z.number(),
      sha256: z.string(),
      /**
       * How many of the stored files in it were lost or altered and given up by staff; absent: none. Of this
       * bundle only: one that was written anew (`-pass2`) is listed beside the one it replaces, each with
       * its own number, so the sum can be more than the files given up.
       */
      lost: z.number().optional(),
    }),
  ),
  stripe: z.object({
    customerId: z.string().nullable().optional(),
    subscriptionIds: z.array(z.string()).optional(),
  }),
});
export type DeletionCertificate = z.infer<typeof deletionCertificateSchema>;

/** A retained file of a tenant (`platform.retained_archives`), not its content. */
export const retainedArchiveSchema = z.object({
  id: z.string(),
  /**
   * What the file holds: `audit`, or the posted financial documents of a deleted tenant,
   * `documents` (JSON lines) and `documentfiles` (their stored files, a tar bundle; `rows` counts its
   * entries, a note about a lost or altered file among them), or the rows of a table that is kept whole:
   * `payments` (the payments of its invoices), and `adsfunds`, `adscharges` and `adsrefunds` (our books of
   * its prepaid advertising money).
   */
  kind: z.string(),
  /** Written by the monthly archive or by the tenant's deletion. */
  source: z.enum(['archive', 'deletion']),
  periodFrom: z.string(),
  /** Exclusive. */
  periodTo: z.string(),
  rows: z.number().int(),
  bytes: z.number().int(),
  expiresAt: z.string(),
});
export type RetainedArchive = z.infer<typeof retainedArchiveSchema>;

/** `copied`: the month is in the files; the owner's `pnpm db:parts` drops it and sets `done`. */
export const archiveRunStateSchema = z.enum(['queued', 'running', 'copied', 'done', 'failed']);

/** The archive of one old month part of one tenant database (`platform.archive_runs`). */
export const archiveRunSchema = z.object({
  databaseId: z.string(),
  part: z.string(),
  periodFrom: z.string(),
  periodTo: z.string(),
  state: archiveRunStateSchema,
  errorCode: z.string().nullable(),
  finishedAt: z.string().nullable(),
});
export type ArchiveRun = z.infer<typeof archiveRunSchema>;

const lifecyclePageLimit = z.number().int().min(1).max(100).optional();

const lifecycle = {
  /** The deletions and exports, newest first; those of deleted tenants stay. */
  operations: adminProcedure('tenants.read')
    .input(
      z.object({
        tenantId: z.string().optional(),
        kind: operationKindSchema.optional(),
        state: operationStateSchema.optional(),
        cursor: z.string().optional(),
        limit: lifecyclePageLimit,
      }),
    )
    .output(z.object({ items: z.array(operationSchema), nextCursor: z.string().nullable() })),
  /**
   * Cancels a `queued` operation, or an export while it is `running` (its holder stops at its next
   * checkpoint and what it wrote is removed); any other is `CONFLICT` `not_cancellable`. A
   * `reason` of 1 to 500 characters, else `VALIDATION`. One staff audit row.
   */
  cancel: adminProcedure('tenants.write')
    .input(z.object({ operationId: z.string(), reason: z.string() }))
    .output(operationSchema),
  /** The certificate of a deleted tenant; `NOT_FOUND` while there is none. */
  certificate: adminProcedure('tenants.read').input(tenantId).output(deletionCertificateSchema),
  /** The tenant's retained files not yet removed, newest period first; also of a deleted tenant. */
  archives: adminProcedure('audit.read')
    .input(tenantId.extend({ cursor: z.string().optional(), limit: lifecyclePageLimit }))
    .output(z.object({ items: z.array(retainedArchiveSchema), nextCursor: z.string().nullable() })),
  /**
   * The download of a retained file: a link valid 15 minutes; `NOT_FOUND` once the file was
   * removed. `tenants.write`, like the export's: the file holds record values. Audited.
   */
  archiveLink: adminProcedure('tenants.write')
    .input(z.object({ archiveId: z.string() }))
    .output(exportLinkSchema.pick({ url: true, expiresAt: true })),
  /** The archive runs of every tenant database, newest month first. */
  archiveRuns: adminProcedure('tenants.read')
    .input(z.object({ cursor: z.string().optional(), limit: lifecyclePageLimit }))
    .output(z.object({ items: z.array(archiveRunSchema), nextCursor: z.string().nullable() })),
  retention: adminProcedure('tenants.read').input(tenantId).output(retentionSchema),
  /**
   * Lengthens a tenant's retention on its request: `closedKeepDays` never less than counts for the tenant
   * without a choice (90, 30 for a trial that never paid; else `too_small`), `auditKeepYears` at least 7 and
   * a `reason` of 1 to 500 characters, else `VALIDATION` and nothing is changed. What is left out stays.
   * One staff audit row.
   */
  setRetention: adminProcedure('tenants.write')
    .input(
      z.object({
        tenantId: z.string(),
        closedKeepDays: z.number().int().optional(),
        auditKeepYears: z.number().int().optional(),
        reason: z.string(),
      }),
    )
    .output(retentionSchema),
  /**
   * The download of a `done` export (T11FS07): a link valid 15 minutes, the file's bytes and the
   * name to save it under. `CONFLICT` `not_ready` while it runs, `CONFLICT` `export_failed` once
   * it failed or was cancelled, `NOT_FOUND` `export_expired` once its file was removed (7 days).
   * Audited: the link opens record data.
   */
  exportLink: adminProcedure('tenants.write')
    .input(z.object({ operationId: z.string() }))
    .output(exportLinkSchema),
};

// Rollouts in waves and change sets (docs/design/part-11.md 4.5, track T11E,
// autobuild/steps/T11E-contract.md section 7). `upgrades.run` runs the nine `rollouts.*`;
// `templates.read` lists, reads and previews change sets, `templates.write` creates and applies
// them. Answers carry ids, names, subdomains, versions, counts and codes, never record data.
export const rolloutStateSchema = z.enum([
  'planning',
  'ready',
  'empty',
  'running',
  'paused',
  'done',
  'cancelled',
]);
export const rolloutTargetStateSchema = z.enum([
  'pending',
  'planned',
  'blocked',
  'skipped',
  'applying',
  'applied',
  'failed',
  'rolled_back',
]);
export const rolloutGateReasonSchema = z.enum(['wave_failures', 'job_failures', 'errors']);
/** Which tenants a rollout takes: all four lists optional; none given is every pinned tenant. */
export const rolloutSelectorSchema = z.object({
  planKeys: z.array(z.string()).optional(),
  regions: z.array(z.string()).optional(),
  tenantIds: z.array(z.string()).optional(),
  excludeTenantIds: z.array(z.string()).optional(),
});
/** A row of `platform.rollouts` without its working cursor and lease; times ISO UTC. */
export const rolloutSchema = z.object({
  id: z.string(),
  templateId: z.string(),
  targetVersion: z.number().int(),
  state: rolloutStateSchema,
  selector: rolloutSelectorSchema,
  waveSizes: z.array(z.number().int()),
  observeMinutes: z.number().int(),
  maxFailures: z.number().int(),
  errorThreshold: z.number().int(),
  currentWave: z.number().int().nullable(),
  waveDoneAt: z.string().nullable(),
  pauseReason: z.string().nullable(),
  note: z.string().nullable(),
  createdBy: z.string(),
  createdAt: z.string(),
  plannedAt: z.string().nullable(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
});
/** One wave of a rollout: its targets, how many were applied or failed, and its gate. */
export const rolloutWaveSchema = z.object({
  wave: z.number().int(),
  size: z.number().int(),
  applied: z.number().int(),
  failed: z.number().int(),
  /** ISO time the wave's last target left `planned`/`applying`; null while it runs. */
  doneAt: z.string().nullable(),
  gate: z.object({ ok: z.boolean(), reasons: z.array(rolloutGateReasonSchema) }).nullable(),
});
export const rolloutDetailSchema = rolloutSchema.extend({
  counts: z.record(rolloutTargetStateSchema, z.number().int()),
  waves: z.array(rolloutWaveSchema),
  /** The rollout of one call of `upgrades.apply`; absent for one in waves. `rollouts.list` leaves these out. */
  oneOff: z.literal(true).optional(),
});
/** One tenant of a rollout; `name` and `subdomain` are null for a deleted tenant's history row. */
export const rolloutTargetSchema = z.object({
  tenantId: z.string(),
  name: z.string().nullable(),
  subdomain: z.string().nullable(),
  wave: z.number().int().nullable(),
  state: rolloutTargetStateSchema,
  fromVersion: z.number().int().nullable(),
  /** The counts of the tenant's change list when it was planned. */
  summary: z
    .object({
      added: z.number().int(),
      changed: z.number().int(),
      removed: z.number().int(),
      kept: z.number().int(),
      merged: z.number().int(),
    })
    .nullable(),
  issues: z.array(issue),
  /** Of the upgrade as planned, once written of that write, once rolled back of the rollback. */
  notices: upgradeNotices,
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
  appliedAt: z.string().nullable(),
});
export const rolloutRollbackResultSchema = z.object({
  rolledBack: z.number().int(),
  refused: z.array(z.object({ tenantId: z.string(), code: z.string() })),
  /** Applied targets matching the filter this call did not take: call again. */
  left: z.number().int(),
  /** What the rollback says of tenants it rolled back; only when there is some. */
  notices: z
    .array(z.object({ tenantId: z.string(), notices: z.array(upgradeNoticeSchema) }))
    .optional(),
});
export type RolloutEntry = z.infer<typeof rolloutSchema>;
export type RolloutDetail = z.infer<typeof rolloutDetailSchema>;
export type RolloutTargetEntry = z.infer<typeof rolloutTargetSchema>;
export type RolloutRollbackResult = z.infer<typeof rolloutRollbackResultSchema>;

/** A page size of the rollout and change set lists: 1 to 100, default 50. */
const rolloutPageLimit = z.number().int().min(1).max(100).optional();
const rolloutRef = z.object({ rolloutId: z.string() });

const rollouts = {
  /**
   * A rollout of a published template version, in state `planning`; the tick plans its targets.
   * One open rollout per template (`CONFLICT` `rollout_open`); ranges answer `VALIDATION`.
   */
  create: adminProcedure('upgrades.run')
    .input(
      z.object({
        templateId: z.string(),
        version: z.number().int(),
        selector: rolloutSelectorSchema.optional(),
        waveSizes: z.array(z.number().int()).optional(),
        observeMinutes: z.number().int().optional(),
        maxFailures: z.number().int().optional(),
        errorThreshold: z.number().int().optional(),
        note: z.string().optional(),
      }),
    )
    .output(rolloutSchema),
  /** Newest first; `cursor` the `nextCursor` of the page before. */
  list: adminProcedure('upgrades.run')
    .input(
      z.object({
        state: rolloutStateSchema.optional(),
        cursor: z.string().optional(),
        limit: rolloutPageLimit,
      }),
    )
    .output(z.object({ items: z.array(rolloutSchema), nextCursor: z.string().nullable() })),
  /** The rollout with its target counts by state and its waves with their gate results. */
  get: adminProcedure('upgrades.run').input(rolloutRef).output(rolloutDetailSchema),
  /** Its targets by tenant id, filtered by state and wave. */
  targets: adminProcedure('upgrades.run')
    .input(
      z.object({
        rolloutId: z.string(),
        state: rolloutTargetStateSchema.optional(),
        wave: z.number().int().min(0).optional(),
        cursor: z.string().optional(),
        limit: rolloutPageLimit,
      }),
    )
    .output(z.object({ items: z.array(rolloutTargetSchema), nextCursor: z.string().nullable() })),
  /** `ready` → `running`; else `CONFLICT` `not_ready`. */
  start: adminProcedure('upgrades.run').input(rolloutRef).output(rolloutSchema),
  /**
   * `running` → `paused` with the reason (cut to 200 characters) or `staff`; else `not_running`, as
   * for a one-off rollout, which is never paused.
   */
  pause: adminProcedure('upgrades.run')
    .input(z.object({ rolloutId: z.string(), reason: z.string().max(1000).optional() }))
    .output(rolloutSchema),
  /** `paused` → `running`; after a gate pause it goes on to the next wave; else `not_paused`. */
  resume: adminProcedure('upgrades.run').input(rolloutRef).output(rolloutSchema),
  /** Any open state → `cancelled`; else `not_open`, as for a one-off rollout, which ends by itself. */
  cancel: adminProcedure('upgrades.run').input(rolloutRef).output(rolloutSchema),
  /**
   * Rolls back up to 100 applied targets matching the filter; `left` counts the rest. Refused
   * while `running` (`CONFLICT` `rollout_running`) or while another rollback or the tick works on
   * it (`rollout_busy`). One that did not end is in `refused` with its code.
   */
  rollback: adminProcedure('upgrades.run')
    .input(
      z.object({
        rolloutId: z.string(),
        wave: z.number().int().optional(),
        tenantIds: z.array(z.string()).optional(),
      }),
    )
    .output(rolloutRollbackResultSchema),
};

export const changeSetSchema = z.object({
  id: z.string(),
  name: z.string(),
  ops: z.array(schemas.draftOpSchema),
  createdBy: z.string(),
  createdAt: z.string(),
});
/** What applying a change set did to one template. */
export const changeSetRunSchema = z.object({
  templateId: z.string(),
  state: z.enum(['applied', 'failed', 'skipped']),
  version: z.number().int().nullable(),
  code: z.string().nullable(),
  issues: z.array(issue),
  appliedBy: z.string(),
  appliedAt: z.string(),
});
export const changeSetDetailSchema = changeSetSchema.extend({ runs: z.array(changeSetRunSchema) });
export const changeSetPreviewResultSchema = z.object({
  templateId: z.string(),
  ok: z.boolean(),
  /** The template has an open draft: applying skips it (`draft_open`). */
  draftOpen: z.boolean(),
  /** The newest published version the ops were applied to, or null. */
  baseVersion: z.number().int().nullable(),
  issues: z.array(issue),
  counts: z.object({
    added: z.number().int(),
    changed: z.number().int(),
    removed: z.number().int(),
  }),
});
export const changeSetApplyResultSchema = z.object({
  templateId: z.string(),
  state: z.enum(['applied', 'failed', 'skipped']),
  version: z.number().int().optional(),
  code: z.string().optional(),
  issues: z.array(issue).optional(),
});
export type ChangeSetEntry = z.infer<typeof changeSetSchema>;
export type ChangeSetDetail = z.infer<typeof changeSetDetailSchema>;
export type ChangeSetPreviewResult = z.infer<typeof changeSetPreviewResultSchema>;
export type ChangeSetApplyResult = z.infer<typeof changeSetApplyResultSchema>;

/** One to 50 template ids; the handler refuses an empty list with `VALIDATION`. */
const changeSetTemplates = z.object({
  changeSetId: z.string(),
  templateIds: z.array(z.string()).max(50),
});

const changeSets = {
  /** Every op is checked against `draftOpSchema` before anything is stored. */
  create: adminProcedure('templates.write')
    .input(z.object({ name: z.string(), ops: z.array(schemas.draftOpSchema).min(1).max(200) }))
    .output(changeSetSchema),
  /** Newest first; `cursor` the `nextCursor` of the page before. */
  list: adminProcedure('templates.read')
    .input(z.object({ cursor: z.string().optional(), limit: rolloutPageLimit }))
    .output(z.object({ items: z.array(changeSetSchema), nextCursor: z.string().nullable() })),
  get: adminProcedure('templates.read')
    .input(z.object({ changeSetId: z.string() }))
    .output(changeSetDetailSchema),
  /** What applying would give each template; writes nothing. */
  preview: adminProcedure('templates.read')
    .input(changeSetTemplates)
    .output(z.object({ results: z.array(changeSetPreviewResultSchema) })),
  /** Per template, a new published version, or skipped (`draft_open`, `already_applied`), or failed. */
  apply: adminProcedure('templates.write')
    .input(changeSetTemplates)
    .output(z.object({ results: z.array(changeSetApplyResultSchema) })),
};

// ---- experiments: tests with real visitors, companies or cases (design part 43) ----

const experimentStateSchema = z.enum(['draft', 'running', 'waits', 'watching', 'ended']);
const experimentOutcomeSchema = z.enum([
  'applied',
  'returned',
  'no_better',
  'no_difference',
  'undecided',
  'broken',
  'declined',
  'stopped',
]);
/** Per version `a` to `d` its share, in parts of 10,000. */
const experimentSharesSchema = z.record(z.string(), z.number());
const experimentGoalSchema = z.object({
  key: z.string(),
  measure: z.enum(['share', 'amount', 'rate']),
  better: z.enum(['more', 'less']),
  role: z.enum(['winner', 'guard', 'shown']),
  afterHours: z.number(),
  baseline: z.number(),
  capMinor: z.number().nullable(),
  uncutCapMinor: z.number().nullable(),
  uncutBaseline: z.number().nullable(),
  currency: z.string().nullable(),
  tolerance: z.number(),
});

/** A test of the platform, or of the one tenant that was asked for. */
export const experimentRowSchema = z.object({
  scope: z.enum(['platform', 'tenant']),
  id: z.string(),
  kind: z.string(),
  subject: z.string(),
  name: z.string(),
  state: experimentStateSchema,
  outcome: experimentOutcomeSchema.nullable(),
  /** Those of the newest stage. */
  shares: experimentSharesSchema,
  rev: z.number().int(),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
});
/** Where a test of some tenant is found: codes only, no name, subject or content. */
export const experimentIndexRowSchema = z.object({
  scope: z.literal('index'),
  tenantId: z.string(),
  testId: z.string(),
  kind: z.string(),
  state: experimentStateSchema,
  outcome: experimentOutcomeSchema.nullable(),
  rev: z.number().int(),
  updatedAt: z.string(),
});
/** One test with its versions, stages and goals. */
export const experimentSchema = experimentRowSchema.omit({ shares: true }).extend({
  key: z.string().nullable(),
  delivery: z.enum(['drawn', 'outside']),
  watchedBy: z.enum(['engine', 'kind']),
  versions: z.array(
    z.object({
      key: z.string(),
      ref: z.string(),
      content: z.unknown(),
      droppedAt: z.string().nullable(),
      dropCode: z.string().nullable(),
    }),
  ),
  /** By number; a draft has stage 1 with the shares it will start with. */
  stages: z.array(
    z.object({ no: z.number().int(), from: z.string(), shares: experimentSharesSchema }),
  ),
  goals: z.array(experimentGoalSchema),
  forecast: z.unknown(),
  minDays: z.number().int(),
  maxDays: z.number().int(),
  limitsRev: z.number().int().nullable(),
  waived: z.array(z.string()),
  waivedBy: z.string().nullable(),
  waivedRev: z.number().int().nullable(),
  winner: z.string().nullable(),
  outcomeCode: z.string().nullable(),
  origin: z.enum(['ai', 'staff', 'kind']),
  staffId: z.string().nullable(),
  intakeUntil: z.string().nullable(),
  watchFrom: z.string().nullable(),
  watchedUntil: z.string().nullable(),
  updatedAt: z.string(),
  /** The code for which the winner that is watched has to go back; null: nothing asks for it. */
  returnWanted: z.string().nullable(),
});
/** What happened to a test, in codes and numbers. */
export const experimentEventSchema = z.object({
  id: z.string(),
  event: z.string(),
  detail: opaque,
  origin: z.enum(['ai', 'staff', 'kind', 'watch']),
  staffId: z.string().nullable(),
  at: z.string(),
});
/** Whether testing is off for `all`, `kind:<key>` or `tenant:<id>`; a row stays when it is on again. */
export const experimentSwitchSchema = z.object({
  scope: z.string(),
  tenantId: z.string().nullable(),
  off: z.boolean(),
  reason: z.string(),
  setBy: z.string(),
  at: z.string(),
});
const experimentVersionSchema = z.enum(['a', 'b', 'c', 'd']);
/**
 * What the figures of a test say now; of an ended test, what they said at its end. By version: `leads`
 * over `a` as the winner goal measures (of an amount an average in minor units, so not a whole number),
 * and `units`, those with a result for that goal. By goal: `missing`, the units whose result never came.
 */
export const experimentReportSchema = z.object({
  state: experimentStateSchema,
  outcome: experimentOutcomeSchema.nullable(),
  verdict: z.enum(['too_early', 'winner', 'no_better', 'no_difference', 'undecided', 'broken']),
  winner: experimentVersionSchema.nullable(),
  /** Versions shown worse: by the winner goal (`goal` 0) or by the guard goal `goal` - 1. */
  drop: z.array(z.object({ key: experimentVersionSchema, goal: z.number().int() })),
  leads: z.record(
    z.string(),
    z.object({
      units: z.number(),
      lead: z.number(),
      low: z.number(),
      high: z.number(),
      enough: z.boolean(),
      uncutLead: z.number().nullable(),
    }),
  ),
  /** The two leads of an amount say different things: staff decide. */
  leadsDiffer: z.boolean(),
  /** For an amount: the UTC day up to which every unit has its result. */
  settledUntil: z.string().nullable(),
  days: z.number(),
  units: z.record(z.string(), z.number()),
  missing: z.record(z.string(), z.number()),
  waitingFor: z.enum(['units', 'days', 'results', 'staff']).nullable(),
});
/**
 * A total of one goal, stage and version, summed over its sources. `goal` is the key of a goal,
 * `<key>:uncut` for the second total of an amount, or `<key>:missing`. With a `currency` the `sum` is
 * an amount in whole minor units.
 */
export const experimentFigureSchema = z.object({
  goal: z.string(),
  stage: z.number().int(),
  version: experimentVersionSchema,
  n: z.number(),
  sum: z.number(),
  squares: z.number(),
  hits: z.number(),
  currency: z.string().nullable(),
});
/** The days until a lead of 20 and of 50 percent of the baseline is proven; null: it cannot be said. */
export const experimentForecastSchema = z.object({
  daysFor20: z.number().nullable(),
  daysFor50: z.number().nullable(),
  codes: z.array(z.enum(['little_history'])),
  at: z.string(),
});
const experimentFamilySchema = z.enum(['plan', 'price', 'offer', 'text', 'site', 'automation']);
/** `staff_first`: a winner waits for staff. `ai_applies`: the AI may put it into use. */
const experimentModeSchema = z.enum(['staff_first', 'ai_applies']);
/** A mode as it is stored, null for none; `rev` is the `expectedRev` of the next write, 0 before the first. */
const experimentStoredMode = {
  stored: experimentModeSchema.nullable(),
  rev: z.number().int(),
};
const experimentFactSchema = z.union([z.number(), z.boolean(), z.string(), z.array(z.string())]);
/** By code; of a limit per currency `<code>:<currency>`. */
const experimentValuesSchema = z.record(z.string(), experimentFactSchema);
/**
 * A kind of test. `mode` is the one in force; `own`, `follows` (the kind whose mode this one uses, its
 * own then does nothing) and `byFamily` are where it comes from. `missing`: the codes without a value.
 * `own.rev` is the kind's `rev`, of its limits too.
 */
export const experimentKindSchema = z.object({
  kind: z.string(),
  family: experimentFamilySchema,
  scope: z.enum(['platform', 'tenant']),
  watchedBy: z.enum(['engine', 'kind']),
  mode: experimentModeSchema,
  own: z.object(experimentStoredMode),
  follows: z.object({ kind: z.string(), ...experimentStoredMode }).nullable(),
  byFamily: z.object({ family: experimentFamilySchema, ...experimentStoredMode }).nullable(),
  limitsRev: z.number().int(),
  complete: z.boolean(),
  missing: z.array(z.string()),
  suggested: experimentValuesSchema,
});
/** The mode of a family, also of one that no kind uses. */
export const experimentFamilyModeSchema = z.object({
  family: experimentFamilySchema,
  ...experimentStoredMode,
});
/**
 * One limit, by the `code` under which its value is saved. A limit `per` currency has a row for each
 * currency in use or with a value; while there is none, one row whose code takes no value. `fixed`: the
 * value stands in code and `type` is null; else `value` is what staff saved, null for nothing.
 */
export const experimentLimitSchema = z.object({
  code: z.string(),
  kind: z.enum(['never', 'most']),
  act: z.string(),
  fact: z.string(),
  op: z.enum(['is', 'in', 'none_of', 'all_of', 'below', 'at_least', 'at_most']),
  type: z.enum(['number', 'switch', 'list']).nullable(),
  min: z.number().nullable(),
  max: z.number().nullable(),
  per: z.enum(['currency']).nullable(),
  fixed: experimentFactSchema.nullable(),
  value: experimentFactSchema.nullable(),
  suggested: experimentFactSchema.nullable(),
});
/** A saved list of limits, with the staff member who saved it. */
export const experimentLimitsRevisionSchema = z.object({
  limitsRev: z.number().int(),
  limits: experimentValuesSchema,
  by: z.string(),
  reason: z.string(),
  at: z.string(),
});
const experimentOriginSchema = z.enum(['ai', 'staff', 'kind', 'watch']);
/**
 * What was put into use, by a test or by staff without one, and what became of it. `version`: the key
 * of a version of the test, else the name of the thing. `undoRefusedAt`: something else was in use when
 * it was to be taken back. `reason` and `undoReason` are the words of a staff member.
 */
export const experimentApplySchema = z.object({
  id: z.string(),
  testId: z.string().nullable(),
  kind: z.string(),
  subject: z.string(),
  version: z.string(),
  before: z.unknown(),
  after: z.unknown(),
  by: experimentOriginSchema,
  staffId: z.string().nullable(),
  reason: z.string(),
  at: z.string(),
  undoneAt: z.string().nullable(),
  undoneBy: experimentOriginSchema.nullable(),
  undoneStaffId: z.string().nullable(),
  undoRefusedAt: z.string().nullable(),
  undoCode: z.string().nullable(),
  undoReason: z.string().nullable(),
});
/** What a company pays with each version, per seat and month. */
const experimentAmountsSchema = z.record(
  z.string(),
  z.object({ lowMinor: z.number().int(), highMinor: z.number().int(), currency: z.string() }),
);
/**
 * What staff confirm at a start with limits missing: the three of the refusal, as they were shown. All
 * are needed: two drafts may have one `rev`, and only the amounts say which of them was seen.
 */
export const experimentConfirmSchema = z.object({
  codes: z.array(z.string()),
  rev: z.number().int(),
  amounts: experimentAmountsSchema,
});
/** A `CONFLICT` that says more than its `reason`; none of it need be there. */
const experimentConflict = <T extends z.ZodRawShape>(more: T) => ({
  CONFLICT: { ...ADMIN_ERRORS.CONFLICT, data: conflictDataSchema.extend(more) },
});
/** The key of the version that a limit refused. */
const refusedVersion = { version: experimentVersionSchema.optional() };
export type ExperimentRow = z.infer<typeof experimentRowSchema>;
export type ExperimentIndexRow = z.infer<typeof experimentIndexRowSchema>;
export type ExperimentDetail = z.infer<typeof experimentSchema>;
export type ExperimentEvent = z.infer<typeof experimentEventSchema>;
export type ExperimentSwitch = z.infer<typeof experimentSwitchSchema>;
export type ExperimentReport = z.infer<typeof experimentReportSchema>;
export type ExperimentFigure = z.infer<typeof experimentFigureSchema>;
export type ExperimentForecast = z.infer<typeof experimentForecastSchema>;
export type ExperimentKind = z.infer<typeof experimentKindSchema>;
export type ExperimentFamilyMode = z.infer<typeof experimentFamilyModeSchema>;
export type ExperimentLimit = z.infer<typeof experimentLimitSchema>;
export type ExperimentLimitsRevision = z.infer<typeof experimentLimitsRevisionSchema>;
export type ExperimentApply = z.infer<typeof experimentApplySchema>;
export type ExperimentConfirm = z.infer<typeof experimentConfirmSchema>;

const experimentPage = {
  cursor: z.string().optional(),
  limit: z.number().int().min(1).max(50).optional(),
};
/** `tenantId`: the test is that tenant's own; without it one of the platform. */
const experimentRef = z.object({ testId: z.string(), tenantId: z.string().optional() });
const experimentRev = z.number().int();

const experiments = {
  /**
   * Newest first: the tests of the platform; with `tenantId` that tenant's own (its record of the
   * look is written first); with `scope: 'tenant'` alone where the tests of all tenants are, by
   * their last change. The rows say by `scope` which of them they are.
   */
  list: adminProcedure('experiments.read')
    .input(
      z.object({
        scope: z.enum(['platform', 'tenant']).optional(),
        tenantId: z.string().optional(),
        kind: z.string().optional(),
        state: experimentStateSchema.optional(),
        ...experimentPage,
      }),
    )
    .output(
      z.object({
        rows: z.array(
          z.discriminatedUnion('scope', [experimentRowSchema, experimentIndexRowSchema]),
        ),
        nextCursor: z.string().nullable(),
      }),
    ),
  get: adminProcedure('experiments.read').input(experimentRef).output(experimentSchema),
  /** The events of one test, newest first. */
  events: adminProcedure('experiments.read')
    .input(experimentRef.extend(experimentPage))
    .output(z.object({ rows: z.array(experimentEventSchema), nextCursor: z.string().nullable() })),
  /**
   * What the figures of a test say, with its totals. `currency`: of the leads, when the winner goal is an
   * amount. `sources`: how many the totals come from.
   */
  report: adminProcedure('experiments.read')
    .input(experimentRef)
    .output(
      z.object({
        report: experimentReportSchema,
        currency: z.string().nullable(),
        figures: z.array(experimentFigureSchema),
        sources: z.number().int(),
      }),
    ),
  /** How long a test needs: `stored` at its start, and of a draft `now` what a start would store. */
  forecast: adminProcedure('experiments.read')
    .input(experimentRef)
    .output(
      z.object({
        stored: experimentForecastSchema.nullable(),
        now: experimentForecastSchema.nullable(),
      }),
    ),
  /**
   * A draft. The first version is the one in use now; without `goals` it gets those of its kind. A
   * `key` that exists answers the test it already names.
   */
  create: adminProcedure('experiments.manage')
    .input(
      z.object({
        tenantId: z.string().optional(),
        kind: z.string(),
        subject: z.string(),
        name: z.string(),
        key: z.string().optional(),
        versions: z.array(z.object({ ref: z.string(), content: z.unknown() })),
        shares: experimentSharesSchema,
        goals: z.array(experimentGoalSchema).optional(),
        minDays: z.number(),
        maxDays: z.number(),
      }),
    )
    .output(z.object({ testId: z.string(), rev: experimentRev })),
  /**
   * `rev` is the one the caller saw; another one is `CONFLICT` `changed_since`, here and below. A kind
   * that confirms answers `limits_missing` with `codes`, `rev` and `amounts` until they come back as
   * `confirm`; `changed_since` has the three as they are now, but for a test whose version `a` is no
   * longer in use. A tenant's test takes no `confirm`.
   */
  start: adminProcedure('experiments.manage')
    .errors(experimentConflict({ ...experimentConfirmSchema.partial().shape, ...refusedVersion }))
    .input(
      experimentRef.extend({ rev: experimentRev, confirm: experimentConfirmSchema.optional() }),
    )
    .output(z.object({ rev: experimentRev })),
  setShares: adminProcedure('experiments.manage')
    .input(experimentRef.extend({ shares: experimentSharesSchema, rev: experimentRev.optional() }))
    .output(z.object({ stage: z.number().int(), rev: experimentRev })),
  /**
   * Ends an open test as `stopped`; the reason has 3 to 500 characters. `undone` is there when a winner
   * was in use: whether the version before is back, or something else was in use and stays.
   */
  stop: adminProcedure('experiments.manage')
    .input(experimentRef.extend({ reason: z.string(), rev: experimentRev.optional() }))
    .output(z.object({ rev: experimentRev, undone: z.boolean().optional() })),
  /**
   * Staff decide a test that runs or waits: a challenger is put into use and watched, `keep` ends the
   * test as `declined`. `a` is no answer.
   */
  decide: adminProcedure('experiments.manage')
    .errors(experimentConflict(refusedVersion))
    .input(
      experimentRef.extend({
        rev: experimentRev,
        use: z.enum([...experimentVersionSchema.options, 'keep']),
        reason: z.string(),
      }),
    )
    .output(z.object({ state: experimentStateSchema, rev: experimentRev })),
  /**
   * Takes back what was put into use, and ends its test when that is still open. `changed_since`: something
   * else is in use by now and stays. `breaks`: the limits that what is in use again breaks, when no open
   * test had held it to them.
   */
  undo: adminProcedure('experiments.manage')
    .input(z.object({ applyId: z.string(), tenantId: z.string().optional(), reason: z.string() }))
    .output(z.object({ result: z.enum(['done', 'changed_since']), breaks: z.array(z.string()) })),
  /** Switches testing off, or on again, for `all`, `kind:<key>` or `tenant:<id>`. */
  switch: adminProcedure('experiments.manage')
    .input(z.object({ scope: z.string(), off: z.boolean(), reason: z.string() }))
    .output(experimentSwitchSchema),
  kinds: {
    /** Every kind that can be tested, and the six families with their stored mode. */
    list: adminProcedure('experiments.read').output(
      z.object({
        kinds: z.array(experimentKindSchema),
        families: z.array(experimentFamilyModeSchema),
      }),
    ),
    /** `target`: a kind, or `family:<family>`, whose kinds then have no mode of their own any more. */
    setMode: adminProcedure('experiments.manage')
      .input(
        z.object({ target: z.string(), mode: experimentModeSchema, expectedRev: experimentRev }),
      )
      .output(z.object({ rev: experimentRev })),
  },
  limits: {
    /** The limits of a kind, the engine's own two among them, with what staff saved and confirmed last. */
    get: adminProcedure('experiments.read')
      .input(z.object({ kind: z.string() }))
      .output(
        z.object({
          kind: z.string(),
          limits: z.array(experimentLimitSchema),
          limitsRev: z.number().int(),
          rev: experimentRev,
          confirmedAt: z.string().nullable(),
          confirmedBy: z.string().nullable(),
        }),
      ),
    /**
     * Saves a part of the list and confirms the whole: `null` removes a value, what is not named stays.
     * `in_use_breaks` names in `breaks` each version in use that the list stops, `in_test` in `codes` the
     * values that no one removes while a test is open. `checked_later`: the tests of the tenants are held
     * to the list by their own processes.
     */
    save: adminProcedure('experiments.limits')
      .errors(
        experimentConflict({
          codes: z.array(z.string()).optional(),
          breaks: z
            .array(z.object({ subject: z.string(), ref: z.string(), code: z.string() }))
            .optional(),
        }),
      )
      .input(
        z.object({
          kind: z.string(),
          values: z.record(z.string(), experimentFactSchema.nullable()),
          expectedRev: experimentRev,
          reason: z.string(),
        }),
      )
      .output(
        z.object({
          rev: experimentRev,
          limitsRev: z.number().int(),
          complete: z.boolean(),
          openTests: z.enum(['checked', 'checked_later']),
        }),
      ),
    /** The saved lists of a kind, newest first, 50 a page. */
    history: adminProcedure('experiments.read')
      .input(z.object({ kind: z.string(), cursor: z.string().optional() }))
      .output(
        z.object({
          rows: z.array(experimentLimitsRevisionSchema),
          nextCursor: z.string().nullable(),
        }),
      ),
  },
  applies: {
    /**
     * What was put into use and taken back, newest first, 50 a page: for things of the platform; with
     * `tenantId` for that tenant's own (its record of the look is written first).
     */
    list: adminProcedure('experiments.read')
      .input(
        z.object({
          kind: z.string().optional(),
          subject: z.string().optional(),
          testId: z.string().optional(),
          tenantId: z.string().optional(),
          cursor: z.string().optional(),
        }),
      )
      .output(
        z.object({ rows: z.array(experimentApplySchema), nextCursor: z.string().nullable() }),
      ),
  },
};

/**
 * A refund of a closed tenant's own payments that was asked for and not settled (track TWS9-F1). No
 * person, no payer and no name: the amount, its age and the code are what staff decide by.
 */
export const openRefundSchema = z.object({
  id: z.string(),
  amountMinor: z.number().int(),
  currency: z.string(),
  askedAt: z.string(),
  /** `refund_stuck`: unknown for 7 days; `account_closed`: nobody will ever know; null: under way. */
  code: z.string().nullable(),
});
export type OpenRefund = z.infer<typeof openRefundSchema>;

// The refunds a deletion waits for (track TWS9-F1; docs/ARCHITECTURE.md, "Tenant payments"). Both open
// the tenant's database, so its own log gets a row; both only for a `closed` tenant, else `CONFLICT`
// `not_closed` (also for one that is only shut because its subscription ended), and `CONFLICT`
// `deletion_running` while its deletion works (not while it waits).
const payments = {
  refunds: {
    /** The oldest 100 and how many there are. */
    open: adminProcedure('payments.refunds')
      .input(tenantId)
      .output(z.object({ refunds: z.array(openRefundSchema), total: z.number().int() })),
    /**
     * Cancels such a refund, with a `reason` of 1 to 500 characters (else `VALIDATION`) that stands in the
     * staff audit log and in the tenant's own. `SIGNIN_REQUIRED` `fresh` for a sign-in older than 15
     * minutes. The provider is asked first: a refund it has is settled as it stands there (`settled`),
     * not cancelled, and so is one that was settled meanwhile. When it cannot be asked, or has the refund
     * and an earlier deletion of the tenant keeps every job from storing that (`cannot_settle`), `CONFLICT`
     * `provider_unasked` with the code in `fields`, and nothing is changed; `withoutProvider: true` then
     * cancels all the same: only for staff who looked at the provider themselves.
     */
    cancel: adminProcedure('payments.refunds')
      .input(
        z.object({
          tenantId: z.string(),
          refundId: z.string(),
          reason: z.string(),
          withoutProvider: z.boolean().optional(),
        }),
      )
      .output(
        z.object({
          /** `settling`: the provider has it, and a job stores it within a minute. */
          outcome: z.enum(['cancelled', 'settled', 'settling']),
          state: z.enum(['asked', 'done', 'failed']),
          code: z.string().nullable(),
        }),
      ),
  },
};

export const adminContract = {
  staff,
  staffRoles,
  staffUsers,
  tenants,
  templates,
  upgrades,
  tenantConfig,
  overrides,
  support,
  signin,
  audit,
  usage,
  limits,
  recordStorage,
  recordTypeMoves: recordTypeMovesContract,
  totalsRollups,
  reporting,
  emailOps,
  connectorTypes,
  jobs,
  credits,
  tenantRestore,
  plans,
  billingPolicies,
  trials,
  fleet,
  alerts,
  isolation,
  databases,
  design,
  advertisingFunds,
  assistantSwitch,
  personalSwitch,
  lifecycle,
  rollouts,
  changeSets,
  experiments,
  finder,
  advertisingManagers,
  payments,
  automations,
  views,
};
export type AdminContract = typeof adminContract;
