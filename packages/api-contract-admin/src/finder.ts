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
  /**
   * Stands for what the release holds: another import of the same release may have another one. What
   * `activate` takes, so that what is put into use is what was looked at.
   */
  content: z.string(),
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
  /** `catalogue`, `removal`; later tracks add prices, rules and switches. */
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

/** A business staff took out of the place catalogue (`platform.finder_removals`, migration 3902). */
export const finderRemovalSchema = z.object({
  id: z.string(),
  /** Its id in the open data, the `id` of a place of the catalogue; null when only the record is known. */
  placeId: z.string().nullable(),
  /** The dataset as the open data names it, and its id there; both or none. */
  source: z.string().nullable(),
  recordId: z.string().nullable(),
  reason: z.string(),
  /** The staff id. */
  by: z.string(),
  at: z.string(),
  /**
   * The `id` for `changes.undo`, which takes it off the list again. Of a row that was completed later
   * (`add`) it is the completion: its undo leaves what the row named before, and then the `change`
   * here takes that off.
   */
  change: z.string().nullable(),
});
export type FinderRemovalEntry = z.infer<typeof finderRemovalSchema>;

const catalogue = {
  /** The newest 60 releases, newest first. */
  list: adminProcedure('advertising.read')
    .input(z.object({}))
    .output(z.object({ releases: z.array(finderCatalogueReleaseSchema) })),
  /**
   * Puts the release into use for every tenant. `content` is that of `list`, as the person saw it.
   * `previous` is the one in use when the call came:
   * the release itself when it was in use already, and then nothing changes. `NOT_FOUND`: no such
   * release. `VALIDATION`: `release` `not_ready` (it is being imported, or its files are gone),
   * `files_changed` (the index file of one of its countries is missing, cannot be read or is not the one
   * that was imported: the release in use stays) or `invalid_release`; `reason`, which has 3 to 500
   * characters. `CONFLICT` `changed_since`: the release holds something else than `content` (it was
   * imported again), or somebody else put another one into use at the same time: list anew and look.
   */
  activate: adminProcedure('advertising.manage')
    .input(z.object({ release: z.string(), content: z.string(), reason: z.string() }))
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
   * `already_undone`, `changed_since` (the value is another one by now; also a release that was
   * imported again under its name) or `not_undoable` (also for a
   * release whose files are gone or are not those that were imported).
   */
  undo: adminProcedure('advertising.read')
    .input(z.object({ id: z.string(), reason: z.string() }))
    .output(z.object({ id: z.string() })),
};

const removals = {
  /** The businesses that are out of the catalogue now, 50 a page, newest first; `next` as above. */
  list: adminProcedure('advertising.read')
    .input(z.object({ cursor: z.string().optional() }))
    .output(z.object({ removals: z.array(finderRemovalSchema), next: z.string().nullable() })),
  /**
   * Takes a business out of the catalogue for every tenant; answers the id of the row and of the
   * change, which `changes.undo` takes back. With `placeId` it is gone from every answer at once.
   * **With `source` and `recordId` alone the place is NOT hidden in the release in use: every tenant still
   * gets it, until a release that was imported after this is put into use.** The import leaves it out.
   * So ask for the place id; give all three where they are known, as the place id may be another one in
   * a later release. Only the ids and the reason are stored: no name, address or number belongs in the reason.
   *
   * A business that is on the list by its place id alone, or by its record alone, is completed when
   * both are given now: `id` is then that of the row that is there, which keeps its reason; the reason
   * given now stands in the change.
   *
   * `inUse` says whether the release in use has a place of this `placeId`, and so whether it was hidden
   * now. It is looked up only with `position`: where the place lies, exactly as the catalogue has it
   * (it is not stored).
   *
   * - `true`: it has it, and no tenant gets it any more.
   * - `false`: it has no place of this id **at this position**. The id is on the list and nothing was
   *   hidden: the id or the position is another one, or the place is not in this release. Look again.
   * - `null`: nobody looked: no `position` or no `placeId` was given, or the catalogue could not be
   *   read. **It does not say that anything was hidden.**
   *
   * `VALIDATION`: `placeId`, `source`, `recordId`: `required` (none of the three; one of the last two
   * without the other), `too_long` (`source` 100, `recordId` 500 characters), `invalid_id` (a place id
   * is a UUID in small letters; an id of a record has no space and no character that is not seen);
   * `position` `invalid_position`; `reason` as above. `CONFLICT`, and nothing is written:
   * `already_removed` (everything given is on the list); `cannot_join` (a part of it is on the list,
   * but with another place id or record: give what is missing alone; or place id and record are on it in
   * two rows: then nothing is missing).
   */
  add: adminProcedure('advertising.manage')
    .input(
      z.object({
        placeId: z.string().optional(),
        source: z.string().optional(),
        recordId: z.string().optional(),
        /** The country as two capitals, and degrees. */
        position: z
          .object({ country: z.string(), latitude: z.number(), longitude: z.number() })
          .optional(),
        reason: z.string(),
      }),
    )
    .output(z.object({ id: z.string(), change: z.string(), inUse: z.boolean().nullable() })),
};

export const finder = { catalogue, changes, removals };
