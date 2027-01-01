// `sites` and `siteImages`: what a tenant may do with its websites (track TWS1, step S09,
// docs/design/part-45.md; autobuild/SPEC.md Q45.103, Q45.111, Q45.115). A version is saved, looked at
// by a private link, and goes online by a person's yes to exactly its content; it can be paused,
// taken back and resumed. Needs the grant `customize` and the feature `sites.core`; saving a version
// and adding a picture the feature `sites.edit`.
//
// Every change answers the site as `sites.get` does. A site, version or file of another tenant, or of
// another site, is `NOT_FOUND`, as one that does not exist. The refusals of a site's state are
// `CONFLICT` with the reason: `site_changed` (somebody else was faster), `site_other_content`,
// `site_stopped`, `site_waits_for_staff`, `site_check_missing` (nobody looks at suspicious websites in
// this process, so nothing is saved, linked to or goes online), `site_version_live`, `site_no_previous`, `site_no_version`.
// `saveVersion`, `previewLink` and `approve` also answer `VALIDATION` `rate_limited` and
// `look_unfinished` (the look failed twice: nothing was saved, no link was made, nothing is online and
// nothing is held against the website; say `common:websites.look_unfinished` and let the person try
// again). `rate_limited` is one code for more than one wait: 60 looks within the hour at what is not
// saved yet, 60 at saved versions (`previewLink` and `approve` share these), or, for `saveVersion`, 30
// saves within the minute. Nothing says which, so what a person reads has to be true for each:
// `common:websites.rate_limited`.
// `approve` and `withdraw` answer it on the path `siteId` above 30 of each within the hour.
//
// `get`, `pause`, `withdraw` and `endPreviewLinks` are lock-exempt: they only show or end something.
// `approve`, `back` and `resume` put something online, `previewLink` makes an address that outlives the
// session and `feedback` is a person's word: the five are `FORBIDDEN` in a support session and in a
// preview.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const manage = { feature: 'sites.core', scope: 'tenant', grant: 'customize' } as const;
const edit = { feature: 'sites.edit', scope: 'tenant', grant: 'customize' } as const;

/** An id as the server makes them: a UUID in lower case, and nothing else. */
export const siteRowId = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
/** The hash of a version's content: the yes names what the person was shown. */
const contentHash = z.string().regex(/^[0-9a-f]{64}$/);
/** The `rev` of the site the caller saw. */
const seenRev = z.number().int().min(1).max(2_147_483_647);

const siteInput = z.object({ siteId: siteRowId });
const versionInput = z.object({ siteId: siteRowId, versionId: siteRowId });

export const siteSummarySchema = z.object({
  id: siteRowId,
  name: z.string(),
  /** `new`: never online; `stopped`: taken off the web by staff. */
  status: z.enum(['new', 'live', 'paused', 'stopped']),
  /** The free address, a hostname. */
  freeAddress: z.string().nullable(),
  /** Where visitors are led: the own domain verified first, else the free address. */
  mainAddress: z.string().nullable(),
  /** Counts the changes of the site; the next yes or `back` names it. */
  rev: z.number().int(),
});

/** The version a pointer of the site names. */
const pointedSchema = z.object({ versionId: siteRowId, number: z.number().int() });

export const siteSchema = siteSummarySchema.extend({
  /** What visitors see while the site is live, and what `resume` shows again. */
  live: pointedSchema.nullable(),
  /** What `back` puts online. */
  previous: pointedSchema.nullable(),
  /** The newest, the live or the previous version is flagged and staff have not cleared it. */
  waitsForStaff: z.boolean(),
  /** Why staff stopped the site, a code; null unless it is stopped. */
  stoppedCode: z.string().nullable(),
});

export const siteVersionSchema = z.object({
  id: siteRowId,
  number: z.number().int(),
  origin: z.enum(['automation', 'person', 'test']),
  sha256: contentHash,
  createdAt: z.string(),
  /** The yeses that still hold, at most one for each purpose: the newest. */
  approvals: z.array(
    z.object({ purpose: z.enum(['go_live', 'test']), at: z.string(), userId: z.string() }),
  ),
  /** Waits for staff: flagged as suspicious, and not cleared since. */
  flagged: z.boolean(),
});

export const siteProblemSchema = z.object({ path: z.string(), code: z.string() });

export const sites = {
  /** The tenant's websites, the oldest first. */
  list: procedure({ ...manage, effect: 'read' }).output(
    z.object({ sites: z.array(siteSummarySchema) }),
  ),
  get: procedure({ ...manage, lockExempt: true, effect: 'read' })
    .input(siteInput)
    .output(siteSchema),
  /**
   * The versions of a site, the newest first, 20 at a time and never their documents. `cursor` is
   * the `nextCursor` of the page before; null on the last one.
   */
  versions: procedure({ ...manage, effect: 'read' })
    .input(siteInput.extend({ cursor: z.number().int().min(1).max(2_147_483_647).optional() }))
    .output(
      z.object({
        versions: z.array(siteVersionSchema),
        nextCursor: z.number().int().nullable(),
      }),
    ),
  /**
   * Makes a site with its free address, made of `address` or else of the name. `VALIDATION`: path
   * `name` (`required`, `too_long`, `invalid_format`), or the empty path with `site_limit` when the
   * tenant has as many websites as it may.
   */
  create: procedure({ ...manage, effect: 'change' })
    .input(z.object({ name: z.string(), address: z.string().max(253).optional() }))
    .output(siteSchema),
  /** Gives the site another name; its address stays. */
  rename: procedure({ ...manage, effect: 'change' })
    .input(siteInput.extend({ name: z.string() }))
    .output(siteSchema),
  /**
   * A private link to a version, for seven days. It works by itself, so the address is in this
   * answer and nowhere else. The version is looked at once more before: `VALIDATION` with the empty
   * path and `rate_limited` (the places an hour are those of `approve`) or `look_unfinished`. Path
   * `versionId`, code `too_many`, while 20 links of the site run.
   */
  previewLink: procedure({ ...manage, effect: 'change' })
    .input(versionInput)
    .output(z.object({ url: z.string(), expiresAt: z.string() })),
  /** Ends every private link to a version at once; `ended` says how many ran. Without one nothing is written. */
  endPreviewLinks: procedure({ ...manage, lockExempt: true, effect: 'change' })
    .input(versionInput)
    .output(z.object({ ended: z.number().int() })),
  /**
   * A person's yes to exactly the content `sha256` of a version. `go_live` puts it online; `test`
   * only allows showing it in a test. `VALIDATION` path `siteId`, code `rate_limited`, above 30 for
   * a site and hour. A yes that changes nothing writes nothing.
   */
  approve: procedure({ ...manage, effect: 'change' })
    .input(
      versionInput.extend({
        sha256: contentHash,
        purpose: z.enum(['go_live', 'test']),
        expectedRev: seenRev,
      }),
    )
    .output(siteSchema),
  /**
   * Takes the yes to a version back and ends its private links; not for the live one (`site_version_live`: pause instead).
   * `rate_limited` as for `approve`, counted apart. Without a yes to take back it writes nothing.
   */
  withdraw: procedure({ ...manage, lockExempt: true, effect: 'change' })
    .input(versionInput)
    .output(siteSchema),
  /** Keeps what a person says about a version. `VALIDATION` path `text`. */
  feedback: procedure({ ...manage, effect: 'change' })
    .input(versionInput.extend({ text: z.string() }))
    .output(siteSchema),
  /**
   * Takes the site off the web; `resume` shows the same version again. A pause of a paused site and
   * a resume of a live one answer the site and write nothing.
   */
  pause: procedure({ ...manage, lockExempt: true, effect: 'change' })
    .input(siteInput)
    .output(siteSchema),
  resume: procedure({ ...manage, effect: 'change' })
    .input(siteInput)
    .output(siteSchema),
  /** Puts the version before the live one online; the two change places. */
  back: procedure({ ...manage, effect: 'change' })
    .input(siteInput.extend({ expectedRev: seenRev }))
    .output(siteSchema),
  /**
   * Saves a document as the site's next version. What the check of `@erp/site` refuses is
   * `VALIDATION` with its problems; their paths, and those of `notes` (which refuse nothing), stand
   * under `doc`. `basedOn` is the version it was made from, null for none; one that is no version of
   * this site is kept as none. `VALIDATION` path `doc`, code `rate_limited`, above 30 in a minute for
   * one site (nothing was checked or saved), and above 60 looks in an hour (nothing was saved).
   */
  saveVersion: procedure({ ...edit, effect: 'change' })
    .input(
      siteInput.extend({
        doc: z.record(z.string(), z.unknown()),
        basedOn: siteRowId.nullable(),
      }),
    )
    .output(
      z.object({
        versionId: siteRowId,
        number: z.number().int(),
        sha256: contentHash,
        notes: z.array(siteProblemSchema),
      }),
    ),
};

export const siteImages = {
  /**
   * Adds a picture to the site from a file the caller uploaded (`files.uploadStart`), scanned and on
   * no record; any other file is `NOT_FOUND`. `VALIDATION` path `fileId` with the code of the
   * picture (`picture_kind`, `picture_bytes`, ...; `picture_busy` is worth another try); `CONFLICT`
   * `files_not_configured` as the uploads, or `site_image_gone`: another call took the same picture
   * away while this one added it, twice in a row; worth another try. The same picture again answers
   * its first id, writes nothing and needs no room of its own.
   */
  add: procedure({ ...edit, quota: 'storage.bytes', effect: 'change' })
    .input(siteInput.extend({ fileId: siteRowId }))
    .output(z.object({ imageId: siteRowId, width: z.number().int(), height: z.number().int() })),
};
