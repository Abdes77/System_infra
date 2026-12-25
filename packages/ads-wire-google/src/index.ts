// The Google wire: builds requests for Google Ads and reads answers. It opens no connection,
// reads no clock and takes no random value; the server sends the requests through its gate.
import { accountOf } from './account-of.ts';
import { getAccount, listAccounts } from './accounts.ts';
import { accountCapFor, readAccountBudget, setAccountCap } from './cap.ts';
import { setBid, setBudget, setEndDay, setStatus } from './change.ts';
import { createConversion, listConversions } from './conversions.ts';
import { createAd } from './create/ad.ts';
import { createAdGroup } from './create/ad-group.ts';
import { createAssetGroup } from './create/asset-group.ts';
import { createCampaign } from './create/campaign.ts';
import { linkCampaignAssets } from './create/campaign-links.ts';
import { readFigures, readSearchTerms } from './figures.ts';
import { addNegativeKeywords, createKeywords } from './keywords.ts';
import { leadHook } from './lead-hook.ts';
import { createLeadForm, listLeadForms, listLeads } from './leads.ts';
import { manager } from './manager.ts';
import { uploadImage } from './media.ts';
import { findByMarker, getObject, listObjects } from './objects.ts';
import { ADS_HOST, API_VERSION, DATA_HOST } from './request.ts';
import { MAX_RESULTS, sendResults } from './results.ts';
import { findTargets } from './targets.ts';
import type { AdsWire } from './wire.ts';

export { IMAGE_LIMITS } from './media.ts';
export { WIRE_NOTES } from './notes.ts';
export type * from './wire.ts';

export const wire: AdsWire = {
  platform: 'google',
  apiVersion: API_VERSION,
  // Google names the month only; this is its first possible day.
  apiVersionSunset: '2027-11-01',
  hosts: [ADS_HOST, DATA_HOST],
  mediaBy: 'bytes',
  maxResults: MAX_RESULTS,
  operations: {
    listAccounts,
    getAccount,
    listObjects,
    getObject,
    findByMarker,
    findTargets,
    readFigures,
    readSearchTerms,
    createCampaign,
    createAdGroup,
    createAd,
    createKeywords,
    addNegativeKeywords,
    setStatus,
    setBudget,
    setEndDay,
    setBid,
    setAccountCap,
    uploadImage,
    listLeadForms,
    createLeadForm,
    listLeads,
    listConversions,
    createConversion,
    sendResults,
  },
  manager,
  leadHook,
  accountOf,
};

/** What only Google needs or has, beside the common contract. */
export const googleAds = { createAssetGroup, linkCampaignAssets, accountCapFor, readAccountBudget };
