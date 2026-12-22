import { getAccount, listAccounts, listIdentities } from './accounts.ts';
import { createAd } from './ad.ts';
import { createAdGroup } from './ad-group.ts';
import { createCampaign } from './campaign.ts';
import { setAccountCap, setBid, setBudget, setEndDay, setStatus } from './change.ts';
import { readFigures } from './figures.ts';
import { createLeadForm, getLead, listLeadForms, listLeads, subscribeLeads } from './leads.ts';
import { uploadImage, uploadVideo, videoState } from './media.ts';
import { findByMarker, getObject, listObjects } from './objects.ts';
import { createConversion, listConversions, sendResults } from './results.ts';
import { findTargets } from './targeting.ts';
import type { WireManager, WireOperations } from './wire.ts';

/** The built operations of an ad account; each operation adds its entry here. */
export const operations: Partial<WireOperations> = {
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
  setAccountCap,
  uploadImage,
  uploadVideo,
  videoState,
  listLeadForms,
  createLeadForm,
  subscribeLeads,
  listLeads,
  getLead,
  listConversions,
  createConversion,
  sendResults,
};

/** The built operations of our manager account. */
export const manager: Partial<WireManager> = {};
