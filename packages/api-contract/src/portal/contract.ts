// The contract of the portal API (docs/design/part-20.md 4.3), served under `/api/rpc` of a portal
// host only. Every procedure starts from `portalProcedure` (`meta.ts`). `records.*` and `files.*`
// take and answer what the member procedures of the same name do, from the same schemas. `formulas.plans` has no
// portal form: the portal gets a computed value from the server (`portal.records.computed`).
import { z } from 'zod';
import { resolvedConfigSchema } from '../schemas/config.ts';
import {
  fileDownloadInputSchema,
  fileLinkSchema,
  recordFilesInputSchema,
  recordFilesSchema,
} from '../schemas/files.ts';
import {
  listQuerySchema,
  listResultSchema,
  recordComputedInputSchema,
  recordComputedSchema,
  recordCreateInputSchema,
  recordGetInputSchema,
  recordGetResultSchema,
  recordLabelsInputSchema,
  recordLabelsSchema,
  recordRemoveInputSchema,
  recordRemoveResultSchema,
  recordRowSchema,
  recordTotalsInputSchema,
  recordUpdateInputSchema,
  totalsResultSchema,
} from '../schemas/records.ts';
import { portalProcedure } from './meta.ts';

/** The longest name a portal user may give themselves (`portal_users.name`). */
export const PORTAL_NAME_MAX = 100;

/** Who the caller is on a portal host, and what the portal offers them (design 4.3). */
export const portalMeSchema = z.object({
  /** The signed-in portal user; null for a public link, whatever cookie the request carries. */
  portalUser: z.object({ id: z.string(), name: z.string(), email: z.string() }).nullable(),
  /** The public link of the request; null for a signed-in portal user. */
  link: z.object({ id: z.string(), expiresAt: z.string() }).nullable(),
  tenant: z.object({ id: z.string(), name: z.string() }),
  /**
   * The record the portal user stands for, or the one the link shows; `label` as they may read it,
   * null when the record or its type is gone or not readable for them.
   */
  record: z.object({ typeId: z.string(), id: z.string(), label: z.string().nullable() }).nullable(),
  /** The tenant's feature keys a portal reads: `core` and the keys starting with `portal`. */
  features: z.array(z.string()),
  /** Changes whenever what the portal user may see changes; the client then clears its cache. */
  permissionsVersion: z.number().int(),
  /** The configuration version the access was resolved from; 0 for a tenant without one. */
  configVersion: z.number().int(),
  /** The portal is shut for non-payment (`stage === 'shut'`). */
  locked: z.boolean(),
});

/** What the public link of the request opens: one record on one page (design 2.19, 2.21). */
export const portalLinkOpenSchema = z.object({
  link: z.object({
    id: z.string(),
    /** When the link ends (UTC, ISO 8601). */
    expiresAt: z.string(),
    typeId: z.string(),
    recordId: z.string(),
    pageId: z.string(),
    /** The `id` parameter of the page that takes the record. */
    paramName: z.string(),
  }),
});

/** A portal user's own name: trimmed, 1 to 100 characters. */
export const portalProfileSetInputSchema = z.object({
  name: z.string().trim().min(1).max(PORTAL_NAME_MAX),
});

/** The input of `records.totals` without `convert`, which reads more than the caller's records. */
export const portalTotalsInputSchema = recordTotalsInputSchema.omit({ convert: true });

const read = { feature: 'portal', access: 'session-or-link', effect: 'read' } as const;
/** A write is a signed-in portal user's: a public link only reads. */
const write = { feature: 'portal', access: 'session', effect: 'change' } as const;

export const portalContract = {
  portal: {
    me: portalProcedure(read).output(portalMeSchema),
    /**
     * The first call of a page opened by a link: where to go. The link is the one of the header
     * `x-portal-link`; `NOT_FOUND` without one, a signed-in portal user included, and for every reason
     * why a link does not open.
     */
    linkOpen: portalProcedure({ ...read, feature: 'portal.links' }).output(portalLinkOpenSchema),
    profileSet: portalProcedure(write)
      .input(portalProfileSetInputSchema)
      .output(z.object({ name: z.string() })),
    /**
     * The published configuration as the caller's portal roles show it (configuration.md §5.13), without
     * the text of what the office wrote for itself: formulas, checks, defaults, conditions and tags.
     */
    config: portalProcedure(read).output(resolvedConfigSchema),
    /**
     * Each one call of the record store under the caller's own policy, as `records.*`. A record type
     * the caller's roles allow nothing on is `NOT_FOUND` here and in `files`, as an id that is no type.
     */
    records: {
      list: portalProcedure(read).input(listQuerySchema).output(listResultSchema),
      /** `null` when no record the caller may read has the id. */
      get: portalProcedure(read).input(recordGetInputSchema).output(recordGetResultSchema),
      totals: portalProcedure(read).input(portalTotalsInputSchema).output(totalsResultSchema),
      /** An id the caller may not read is absent, like an unknown one. */
      labels: portalProcedure(read).input(recordLabelsInputSchema).output(recordLabelsSchema),
      /** As `records.computed`: an unreadable id is absent, a hidden field is never answered. */
      computed: portalProcedure(read).input(recordComputedInputSchema).output(recordComputedSchema),
      /**
       * As `records.create`, `commandId` included. A reference must name a record the caller reads,
       * else `FORBIDDEN`, one answer for a hidden record and for none; a `user` field takes the caller
       * alone, an `orgUnit` field no unit. A rule of the type that takes something the caller does not
       * read refuses the write with `rule_error`, whatever they send. At the tenant's limit of
       * records: `402 QUOTA_EXCEEDED` without data, and only for who may create at all; a portal user
       * learns no number. It carries no `meta.quota`: the handler asks, after the right.
       */
      create: portalProcedure(write).input(recordCreateInputSchema).output(recordRowSchema),
      /**
       * As `records.update`. The role's `update` rule must hold on the record before and after the
       * change, else `FORBIDDEN` (permissions.md §4.3), and a reference that is changed must name a
       * record the caller reads, as in `create`. The `read` rule is not asked about the changed
       * record: a role that updates more than it reads can still take one out of its own reach.
       */
      update: portalProcedure(write).input(recordUpdateInputSchema).output(recordRowSchema),
      /** As `records.remove`, a soft delete. */
      remove: portalProcedure(write)
        .input(recordRemoveInputSchema)
        .output(recordRemoveResultSchema),
    },
    /** As `files.info` and `files.download`; `NOT_FOUND` for a tenant without `files.attachments`. */
    files: {
      info: portalProcedure(read).input(recordFilesInputSchema).output(recordFilesSchema),
      download: portalProcedure(read).input(fileDownloadInputSchema).output(fileLinkSchema),
    },
  },
};

export type PortalContract = typeof portalContract;
