// The wire of TikTok's advertising API (v1.3): pure request builders and answer readers. The
// server sends the requests through the gate; this package sends nothing.
import { accountOf } from './account-of.ts';
import { getAccount, listAccounts } from './accounts.ts';
import { setBid, setBudget, setEndDay, setStatus } from './change.ts';
import { createConversion, listConversions } from './conversions.ts';
import { createAd } from './create-ad.ts';
import { createAdGroup } from './create-ad-group.ts';
import { createCampaign } from './create-campaign.ts';
import { readFigures } from './figures.ts';
import { findByMarker } from './find.ts';
import { findTargets } from './find-targets.ts';
import { listIdentities } from './identities.ts';
import { listLeadForms } from './lead-forms.ts';
import { leadHook } from './lead-hook.ts';
import { listLeads } from './leads.ts';
import { createAccount, findAccounts, moveBalance, readBalance } from './manager.ts';
import { uploadImage, uploadVideo, videoState } from './media.ts';
import { getObject, listObjects } from './objects.ts';
import { MAX_RESULTS, sendResults } from './results.ts';
import type { AdsWire } from './wire.ts';

export { WIRE_NOTES } from './notes.ts';
export type { ManagedExtras, TransferEntry } from './transactions.ts';
export { managedExtras } from './transactions.ts';
export type * from './wire.ts';

/** A member TikTok cannot serve is left out, so that asking for it (`in`) answers false. */
export const wire: AdsWire = {
  platform: 'tiktok',
  apiVersion: 'v1.3',
  apiVersionSunset: null,
  hosts: ['business-api.tiktok.com'],
  mediaBy: 'url',
  maxResults: MAX_RESULTS,
  operations: {
    listAccounts,
    getAccount,
    listIdentities,
    listObjects,
    getObject,
    findByMarker,
    findTargets,
    readFigures,
    createCampaign,
    createAdGroup,
    createAd,
    setStatus,
    setBudget,
    setEndDay,
    setBid,
    uploadImage,
    uploadVideo,
    videoState,
    listLeadForms,
    listLeads,
    listConversions,
    createConversion,
    sendResults,
  },
  manager: { createAccount, findAccounts, readBalance, moveBalance },
  leadHook,
  accountOf,
};
