// `finder.*` (docs/design/part-39.md section 9.7, "Staff"): lead finding as staff steer it for the
// whole platform. The later tracks of lead finding add their groups to `finder` below. What is here
// is of no tenant: the releases of the place catalogue (public data) and the platform's record of the
// changes that hold for every tenant. No answer names a tenant.
import { z } from 'zod';
import { adminProcedure } from './meta.ts';

const count = z.number().int();

/** What a release holds of one country; a figure the import did not note is null. */
export const finderCatalogueCountrySchema = z.object({
  /** ISO 3166-1 alpha-2. */
  country: z.string(),
  places: count.nullable(),
  withSite: count.nullable(),
  withPhone: count.nullable(),
  /** The size of all its files as they are stored. */
  packedBytes: count.nullable(),
});

/** A release of the place catalogue (`platform.finder_catalogues`, migration 3900). */
export const finderCatalogueReleaseSchema = z.object({
  release: z.string(),
  source: z.string(),
  /** `importing`, then `ready`; `active` is the one in use, `old` one that was. */
  state: z.enum(['importing', 'ready', 'active', 'old']),
  /** Null while nobody has counted. */
  places: count.nullable(),
  /** The countries that are complete, by their code. */
  countries: z.array(finderCatalogueCountrySchema),
  /** When it became `ready`; null while it is being imported. */
  importedAt: z.string().nullable(),
  /** When it was last put into use; null in the states `importing` and `ready`. */
  activatedAt: z.string().nullable(),
  /** Its files are gone: it can only be imported anew. */
  filesRemoved: z.boolean(),
});
export type FinderCatalogueRelease = z.infer<typeof finderCatalogueReleaseSchema>;

/** A change that holds for every tenant (`platform.finder_changes`, migration 3901). */
export const finderChangeSchema = z.object({
  id: z.string(),
  /** `catalogue`; later tracks add prices, rules and switches. */
  kind: z.string(),
  /** What was changed, within its kind. */
  subject: z.string(),
  /** The value before and after, in the form of the kind; null: there was none. */
  before: z.unknown(),
  after: z.unknown(),
  reason: z.string(),
  /** The staff id. */
  by: z.string(),
  at: z.string(),
  /** The change this one undid. */
  undoOf: z.string().nullable(),
  /** Another change undid this one. */
  undone: z.boolean(),
  /**
   * The kind is known, the change is not undone, and the caller holds the permission of the kind.
   * `changes.undo` can still refuse, when the value changed since.
   */
  canUndo: z.boolean(),
});
export type FinderChangeEntry = z.infer<typeof finderChangeSchema>;

const catalogue = {
  /** The newest 60 releases, newest first. */
  list: adminProcedure('advertising.read')
    .input(z.object({}))
    .output(z.object({ releases: z.array(finderCatalogueReleaseSchema) })),
  /**
   * Puts the release into use for every tenant. `previous` is the one in use when the call came:
   * the release itself when it was in use already, and then nothing changes. `NOT_FOUND`: no such
   * release. `VALIDATION`: `release` `not_ready` (it is being imported, or its files are gone) or
   * `invalid_release`; `reason`, which has 3 to 500 characters. `CONFLICT` `changed_since`: somebody
   * else put another one into use at the same time.
   */
  activate: adminProcedure('advertising.manage')
    .input(z.object({ release: z.string(), reason: z.string() }))
    .output(z.object({ release: z.string(), previous: z.string().nullable() })),
};

const changes = {
  /** 50 a page, newest first; `next` is the `cursor` of the page after it. */
  list: adminProcedure('advertising.read')
    .input(z.object({ kind: z.string().optional(), cursor: z.string().optional() }))
    .output(z.object({ changes: z.array(finderChangeSchema), next: z.string().nullable() })),
  /**
   * Puts the value before the change back; answers the id of the undo, which is a change of its own.
   * A contract names one permission, so the gate asks for `advertising.read`; the handler then asks
   * for the permission of the change's kind: `FORBIDDEN` without it. `CONFLICT` with the reason
   * `already_undone`, `changed_since` (the value is another one by now) or `not_undoable`.
   */
  undo: adminProcedure('advertising.read')
    .input(z.object({ id: z.string(), reason: z.string() }))
    .output(z.object({ id: z.string() })),
};

export const finder = { catalogue, changes };
