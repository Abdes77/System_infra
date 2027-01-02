// `sites` and `siteImages`: what a tenant may do with its websites (track TWS1, step S09,
// docs/design/part-45.md). The request path has checked the feature and the grant `customize`
// before a handler runs. Every rule of a site is in `../sites/store.ts`; here are only who may say
// yes, how a refusal is answered, and the site as the caller is shown it.
//
// Three calls put something online: `approve`, `back` and `resume`; `previewLink` makes an address
// that works for days without a sign-in; `feedback` is what a person says. They need a person of the
// tenant, so a support session and the preview of a role are `FORBIDDEN` before anything is read; the
// store refuses a yes and a feedback of an actor without a person once more. No private link and no yes is an action of the assistant
// (`../assistant/rules/sites.ts`).
//
// What an answer needs of the platform is asked before the change, so that a change that was made is
// not answered as one that failed.
import { ForbiddenError, platformApi, ValidationError } from '@erp/db';
import { NotFoundError } from '@erp/records';
import { SITE_IMAGE_WIDTHS } from '@erp/site';
import { previewAsked } from '../device/mode.ts';
import { storeOrConflict } from '../files/held.ts';
import { MAX_PICTURE_BYTES } from '../images/header.ts';
import { safePicture } from '../images/safe.ts';
import { checkQuota } from '../limits/quota.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { SiteDomainMissingError } from '../sites/domains.ts';
import {
  addSiteImage,
  dropStoredPicture,
  putSitePicture,
  SitePictureError,
  sitePictureOf,
} from '../sites/images.ts';
import { assertPreviewable, endPreviews, makePreview, previewUrl } from '../sites/preview.ts';
import { SITES_DOMAINS_FEATURE, siteAllowance } from '../sites/serve.ts';
import {
  approveVersion,
  changeSite,
  createSite,
  giveFeedback,
  goBack,
  listSites,
  listVersions,
  pauseSite,
  readSite,
  renameSite,
  resumeSite,
  SiteStoreError,
  type SiteSummary,
  type SiteView,
  saveVersion,
  withdrawApproval,
} from '../sites/store.ts';
import { impl } from './base.ts';
import { mapped } from './records.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** The store's refusals as the contract has them; everything else as `mapped` answers it. */
export async function siteAnswer<T>(
  errors: Record<string, unknown>,
  run: () => Promise<T>,
): Promise<T> {
  const raise = errors as unknown as Raise;
  try {
    return await mapped(errors, run);
  } catch (error) {
    if (error instanceof SiteStoreError) {
      if (error.code === 'site_not_a_person') throw raise.FORBIDDEN?.();
      if (error.code === 'site_limit') {
        throw raise.VALIDATION?.({ data: { issues: [{ path: '', code: error.code }] } });
      }
      throw raise.CONFLICT?.({ data: { reason: error.code } });
    }
    if (error instanceof SitePictureError) {
      const missing = error.code === 'store_missing';
      const reason = missing ? 'files_not_configured' : 'site_image_gone';
      throw raise.CONFLICT?.({ data: { reason } });
    }
    // Our setting is missing, nothing the caller did. The answer is the general error of the server,
    // which names nothing; the log names what to set.
    if (error instanceof SiteDomainMissingError) console.error(error.message);
    throw error;
  }
}

/** Refuses who is no person of the tenant at its own screen. */
export function onlyThePerson(t: TenantContext): void {
  if (t.session.supportStaffId || previewAsked(t.headers)) throw new ForbiddenError();
}

/**
 * Where each site is found: its free address, and where visitors are led. That is the active own
 * name verified first, as the site app has it (`site_host` of the platform, `serve.ts`), and
 * only while the site app has the feature of own names for the tenant: a read-only policy, which
 * takes it from the workspace, does not take it from the website.
 */
async function addressesOf(t: TenantContext): Promise<(siteId: string) => Addresses> {
  const names = await platformApi().site_domain_list(t.tenant.id);
  const { held, features, limits, billing } = t.runtime;
  // The features alone, which do not go by the seats that were bought.
  const at = { features: [...(held ?? features)], limits };
  const served = siteAllowance(at, billing, null).features;
  const own = served.includes(SITES_DOMAINS_FEATURE)
    ? names
        .filter((name) => name.kind === 'custom' && name.status === 'active' && name.verifiedAt)
        .sort((a, b) => Number(a.verifiedAt) - Number(b.verifiedAt))
    : [];
  return (siteId) => {
    const freeAddress =
      names.find((name) => name.siteId === siteId && name.kind === 'subdomain')?.hostname ?? null;
    const main = own.find((name) => name.siteId === siteId)?.hostname ?? freeAddress;
    return { freeAddress, mainAddress: main };
  };
}
interface Addresses {
  freeAddress: string | null;
  mainAddress: string | null;
}

const summaryOf = ({ id, name, status, rev }: SiteSummary, addresses: Addresses) => ({
  id,
  name,
  status,
  ...addresses,
  rev,
});

/** The site as `sites.get` answers it, and every change after it. */
const viewOf = (site: SiteView, addresses: Addresses) => ({
  ...summaryOf(site, addresses),
  live: site.live,
  previous: site.previous,
  waitsForStaff: site.waitsForStaff,
  stoppedCode: site.stoppedCode,
});

/** The site after `change`; its addresses, which no change moves, are asked for before it. */
async function changed(t: TenantContext, siteId: string, change: () => Promise<unknown>) {
  const addresses = (await addressesOf(t))(siteId);
  await change();
  return viewOf(await readSite(t.db, siteId), addresses);
}

const underDoc = ({ path, code }: { path: string; code: string }) => ({
  path: path === '' ? 'doc' : `doc.${path}`,
  code,
});

export const sites = {
  list: impl.sites.list.handler(async ({ context }) => {
    const t = tenantContext(context);
    const [found, addresses] = await Promise.all([listSites(t.db), addressesOf(t)]);
    return { sites: found.map((site) => summaryOf(site, addresses(site.id))) };
  }),

  get: impl.sites.get.handler(({ context, input, errors }) =>
    siteAnswer(errors, async () => {
      const t = tenantContext(context);
      const site = await readSite(t.db, input.siteId);
      return viewOf(site, (await addressesOf(t))(input.siteId));
    }),
  ),

  versions: impl.sites.versions.handler(({ context, input, errors }) =>
    siteAnswer(errors, async () => {
      const { db } = tenantContext(context);
      const page = await listVersions(db, input.siteId, input.cursor ?? null);
      return {
        versions: page.versions.map((version) => ({
          ...version,
          createdAt: version.createdAt.toISOString(),
          approvals: version.approvals.map((yes) => ({ ...yes, at: yes.at.toISOString() })),
        })),
        nextCursor: page.next,
      };
    }),
  ),

  create: impl.sites.create.handler(({ context, input, errors }) =>
    siteAnswer(errors, async () => {
      const t = tenantContext(context);
      const { name, address } = input;
      const wanted = address ?? name;
      const { siteId, address: free } = await createSite(t.db, t.actor, { name, wanted }, t.limits);
      // A new site has no other name.
      return viewOf(await readSite(t.db, siteId), { freeAddress: free, mainAddress: free });
    }),
  ),

  rename: impl.sites.rename.handler(({ context, input, errors }) =>
    siteAnswer(errors, async () => {
      const t = tenantContext(context);
      return changed(t, input.siteId, () => renameSite(t.db, t.actor, input));
    }),
  ),

  previewLink: impl.sites.previewLink.handler(({ context, input, errors }) =>
    siteAnswer(errors, async () => {
      const t = tenantContext(context);
      onlyThePerson(t);
      // First: a version that is not there is that, whatever the site lacks.
      await assertPreviewable(t.db, input);
      const { freeAddress } = (await addressesOf(t))(input.siteId);
      // Every site gets one at its creation, so without one something of ours is broken.
      if (freeAddress === null) throw new Error(`sites: ${input.siteId} has no free address`);
      const { token, expiresAt } = await makePreview(t.db, t.actor, input);
      return {
        url: previewUrl({ freeHost: freeAddress }, token),
        expiresAt: expiresAt.toISOString(),
      };
    }),
  ),

  // Support too, as with `withdraw`: it only ends something.
  endPreviewLinks: impl.sites.endPreviewLinks.handler(({ context, input, errors }) =>
    siteAnswer(errors, async () => {
      const t = tenantContext(context);
      return { ended: await endPreviews(t.db, t.actor, input) };
    }),
  ),

  approve: impl.sites.approve.handler(({ context, input, errors }) =>
    siteAnswer(errors, async () => {
      const t = tenantContext(context);
      onlyThePerson(t);
      return changed(t, input.siteId, () => approveVersion(t.db, t.actor, input));
    }),
  ),

  withdraw: impl.sites.withdraw.handler(({ context, input, errors }) =>
    siteAnswer(errors, async () => {
      const t = tenantContext(context);
      return changed(t, input.siteId, () => withdrawApproval(t.db, t.actor, input));
    }),
  ),

  feedback: impl.sites.feedback.handler(({ context, input, errors }) =>
    siteAnswer(errors, async () => {
      const t = tenantContext(context);
      onlyThePerson(t);
      return changed(t, input.siteId, () => giveFeedback(t.db, t.actor, input));
    }),
  ),

  pause: impl.sites.pause.handler(({ context, input, errors }) =>
    siteAnswer(errors, async () => {
      const t = tenantContext(context);
      return changed(t, input.siteId, () => pauseSite(t.db, t.actor, input));
    }),
  ),

  resume: impl.sites.resume.handler(({ context, input, errors }) =>
    siteAnswer(errors, async () => {
      const t = tenantContext(context);
      onlyThePerson(t);
      return changed(t, input.siteId, () => resumeSite(t.db, t.actor, input));
    }),
  ),

  back: impl.sites.back.handler(({ context, input, errors }) =>
    siteAnswer(errors, async () => {
      const t = tenantContext(context);
      onlyThePerson(t);
      return changed(t, input.siteId, () => goBack(t.db, t.actor, input));
    }),
  ),

  saveVersion: impl.sites.saveVersion.handler(({ context, input, errors }) =>
    siteAnswer(errors, async () => {
      const t = tenantContext(context);
      try {
        const saved = await saveVersion(t.db, t.actor, { ...input, origin: 'person' }, t.features);
        const { versionId, number, sha256, notes } = saved;
        return { versionId, number, sha256, notes: notes.map(underDoc) };
      } catch (error) {
        if (error instanceof ValidationError) {
          throw new ValidationError(error.issues.map(underDoc));
        }
        throw error;
      }
    }),
  ),
};

/** How often a picture is put when another call dropped the same one in between. */
const TRIES = 2;

/**
 * The size of a picture the caller uploaded here: scanned, and on no record. Every other file is not
 * there: of another tenant or person, an export, one that is still scanned, or was refused.
 */
async function uploadedSize(t: TenantContext, fileId: string): Promise<number> {
  const [file] = await t.db.read((tx) =>
    tx.query<{ size: string | number }>(
      `select size from tenant.file_objects
        where tenant_id = $1::uuid and id = $2::uuid and kind = 'attachment'
          and uploaded_by = $3::uuid and status = 'clean' and record_id is null
          and attached_at is null and deleted_at is null`,
      [tx.tenantId, fileId, t.user.id],
    ),
  );
  if (!file) throw new NotFoundError();
  return Number(file.size);
}

/** The site has the picture: thrown inside the change, which is rolled back and writes nothing. */
class PictureThere extends Error {
  readonly imageId: string;
  constructor(imageId: string) {
    super('sites: the picture is there');
    this.name = 'PictureThere';
    this.imageId = imageId;
  }
}

const badPicture = (code: string): ValidationError =>
  new ValidationError([{ path: 'fileId', code }]);

export const siteImages = {
  // The picture is read, made and stored with no transaction open; only the rows are one change.
  add: impl.siteImages.add.handler(({ context, input, errors }) =>
    siteAnswer(errors, async () => {
      const t = tenantContext(context);
      const { siteId, fileId } = input;
      const tenantId = t.tenant.id;
      await readSite(t.db, siteId);
      const size = await uploadedSize(t, fileId);
      const store = storeOrConflict(errors);
      if (size > MAX_PICTURE_BYTES) throw badPicture('picture_bytes');
      const bytes = await store.read({ tenantId, fileId });
      if (!bytes) throw new NotFoundError();
      const picture = await safePicture(bytes, { widths: SITE_IMAGE_WIDTHS });
      if ('error' in picture) throw badPicture(picture.error);
      // The same picture again needs no room and writes nothing.
      const had = await sitePictureOf(t.db, siteId, picture.sha256);
      if (had) return { imageId: had.id, width: had.width, height: had.height };
      const adds = picture.files.reduce((sum, file) => sum + file.bytes.length, 0);
      await checkQuota({ tenantId, limits: t.limits, usage: t.usage }, 'storage.bytes', adds);

      for (let tried = 1; ; tried += 1) {
        const stored = await putSitePicture(t.db, siteId, picture);
        const { width, height } = stored;
        try {
          const imageId = await changeSite(t.db, t.actor, siteId, {
            action: 'site.image.add',
            apply: async (tx) => {
              const from = { source: 'upload', url: null };
              const added = await addSiteImage(tx, siteId, stored, from);
              // Another call was faster.
              if (added.repeated) throw new PictureThere(added.id);
              return added.id;
            },
            audit: (id) => ({ imageId: id }),
            events: (id) => [{ topic: 'site.image.added', payload: { siteId, imageId: id } }],
          });
          return { imageId, width, height };
        } catch (error) {
          await dropStoredPicture(tenantId, stored);
          if (error instanceof PictureThere) return { imageId: error.imageId, width, height };
          const again = error instanceof SitePictureError && error.code === 'gone';
          if (!again || tried === TRIES) throw error;
        }
      }
    }),
  ),
};
