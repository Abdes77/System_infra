// `portalLinks`: public links of the customer portal. A member shares one record they may export,
// through a portal role they cover, and gets an address that is shown once
// (docs/design/part-20.md 2.19 to 2.21, 4.4; T20D). A tenant with the feature `portal.links` but
// without `portal` gets `NOT_FOUND`, except from `revoke`: a link can be ended always.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { localizedTextSchema } from '../schemas/config.ts';

const member = { feature: 'portal.links', scope: 'tenant' } as const;

/** The most links one page of `list` answers. */
export const PORTAL_LINKS_LIMIT_MAX = 100;

/** Why a link shows nothing (`LinkFault` of `@erp/config/server`; permissions.md §5.7). */
export const PORTAL_LINK_FAULTS = [
  'not_portal_role',
  'role_cannot_read',
  'exceeds_own_rights',
  'unknown_page',
  'page_has_no_record_param',
] as const;
/** `revoked` and `expired` are for good; `suspended` lasts while its ground is missing. */
export const PORTAL_LINK_STATES = ['active', 'expired', 'revoked', 'suspended'] as const;

/**
 * One public link; never its token or address. `label` is read through the caller's own record
 * store: null when they cannot read the record (or it is gone). `roleName` and `pageTitle` are those
 * of the published configuration, null when the object is gone. `suspendedBy` says why a
 * `suspended` link does not open, the first cause that holds, and is null in every other state:
 * `portal_off` (the portal is not switched on), a `PORTAL_LINK_FAULTS` (judged by the roles the
 * creator holds now), `record_gone` (deleted, or outside what the link's role reads).
 */
export const portalLinkRowSchema = z.object({
  id: z.string(),
  typeId: z.string(),
  recordId: z.string(),
  label: z.string().nullable(),
  roleId: z.string(),
  roleName: localizedTextSchema.nullable(),
  pageId: z.string(),
  pageTitle: localizedTextSchema.nullable(),
  paramName: z.string(),
  note: z.string().nullable(),
  expiresAt: z.string(),
  revokedAt: z.string().nullable(),
  createdBy: z.string(),
  createdAt: z.string(),
  state: z.enum(PORTAL_LINK_STATES),
  suspendedBy: z.enum([...PORTAL_LINK_FAULTS, 'record_gone', 'portal_off']).nullable(),
});
export type PortalLinkRow = z.infer<typeof portalLinkRowSchema>;

/** What a link through a role reads besides its record: other record types, by id. */
const shownSchema = {
  /** The other record types anybody with the address sees records of. */
  shownTypeIds: z.array(z.string()),
  /** The types the role reads and the link does not: nothing ties them to the record. */
  leftOutTypeIds: z.array(z.string()),
};

export const portalLinks = {
  /**
   * What the caller can share this record through: exactly what `create` accepts. `roles`: the
   * usable portal roles with the pages that can take the record (`home`: the page `create` takes
   * without a `pageId`); `unusable`: the other portal roles that read the type, and why each cannot
   * be used. An expiry lies `minHours` hours to `maxDays` days ahead. `portalOn`: whether the portal
   * has an address and is switched on; without it `create` refuses. `VALIDATION` `recordId`
   * `unknown_record`; `FORBIDDEN` without the right to export the record.
   */
  options: procedure({ ...member, effect: 'read' })
    .input(z.object({ typeId: z.string().max(100), recordId: z.string().max(100) }))
    .output(
      z.object({
        roles: z.array(
          z.object({
            id: z.string(),
            name: localizedTextSchema,
            ...shownSchema,
            pages: z.array(
              z.object({
                id: z.string(),
                title: localizedTextSchema,
                paramNames: z.array(z.string()),
                home: z.boolean(),
              }),
            ),
          }),
        ),
        unusable: z.array(
          z.object({
            id: z.string(),
            name: localizedTextSchema,
            fault: z.enum(PORTAL_LINK_FAULTS),
          }),
        ),
        minHours: z.number().int(),
        maxDays: z.number().int(),
        portalOn: z.boolean(),
      }),
    ),
  /**
   * Makes a link. `url` holds the token behind `#` and is answered here only. Without a `pageId` the
   * role's home page; without a `paramName` the page's first required `id` parameter, else its first.
   * `FORBIDDEN` in a support session and in a preview, and without the right to export the record.
   * `VALIDATION`, the first that holds: `portal` `portal_off`; `recordId` `unknown_record`; `roleId`
   * `not_portal_role`, `role_cannot_read`, `exceeds_own_rights`; `pageId` `unknown_page`;
   * `paramName` `page_has_no_record_param`; `expiresAt` `expiry_out_of_range`; `note` `invalid`,
   * `too_long` (over 200 characters, trimmed). `QUOTA_EXCEEDED` (402) `{ key: 'portal.links', used,
   * limit }` when limits are enforced and the tenant holds as many links that are neither expired
   * nor revoked as its ceiling.
   */
  create: procedure({ ...member, effect: 'change' })
    .input(
      z.object({
        typeId: z.string().max(100),
        recordId: z.string().max(100),
        roleId: z.string().max(100),
        pageId: z.string().max(100).optional(),
        paramName: z.string().max(200).optional(),
        expiresAt: z.iso.datetime(),
        note: z.string().max(1000).optional(),
      }),
    )
    .output(z.object({ link: portalLinkRowSchema, url: z.string(), ...shownSchema })),
  /**
   * The links of the workspace for a holder of `manageMembers`, else the caller's own; newest first.
   * Expired and revoked ones only with `includeEnded`. `cursor` is the `nextCursor` of the page
   * before (null on the last page); one that is no id is `VALIDATION` `cursor` `invalid_cursor`.
   * `limit` 1 to 100, default 50.
   */
  list: procedure({ ...member, effect: 'read' })
    .input(
      z
        .object({
          typeId: z.string().max(100).optional(),
          recordId: z.string().max(100).optional(),
          includeEnded: z.boolean().optional(),
          cursor: z.string().max(100).optional(),
          limit: z.number().int().min(1).max(PORTAL_LINKS_LIMIT_MAX).optional(),
        })
        .optional(),
    )
    .output(z.object({ links: z.array(portalLinkRowSchema), nextCursor: z.string().nullable() })),
  /**
   * Ends a link for good and answers its row; ending it again answers the row and changes nothing.
   * Its creator and a holder of `manageMembers` may; for anybody else, as for an unknown id,
   * `NOT_FOUND`. It answers in every payment stage and with `portal` or `portal.links` off, so an
   * address that got into wrong hands can always be closed.
   */
  revoke: procedure({ feature: 'core', scope: 'tenant', lockExempt: true, effect: 'change' })
    .input(z.object({ id: z.string().max(100) }))
    .output(portalLinkRowSchema),
};
