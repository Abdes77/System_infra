import { accountOf } from './account-of.ts';
import { getAccount, listAccounts, listIdentities } from './accounts.ts';
import { createAd } from './ad.ts';
import { createAdGroup } from './ad-group.ts';
import { createCampaign } from './campaign.ts';
import { setAccountCap, setBid, setBudget, setEndDay, setStatus } from './change.ts';
import {
  API_VERSION,
  API_VERSION_SUNSET,
  HOSTS,
  MAX_RESULTS,
  MEDIA_BY,
  PLATFORM,
} from './constants.ts';
import { readFigures } from './figures.ts';
import { leadHook } from './lead-hook.ts';
import { createLeadForm, getLead, listLeadForms, listLeads, subscribeLeads } from './leads.ts';
import { createAccount, findAccounts, identityState, requestIdentity } from './manager.ts';
import { uploadImage, uploadVideo, videoState } from './media.ts';
import { findByMarker, getObject, listObjects } from './objects.ts';
import { createConversion, listConversions, sendResults } from './results.ts';
import { findTargets } from './targeting.ts';
import type { AdsWire, WireManager, WireOperations } from './wire.ts';

/** The operations of an ad account. What Meta does not have is absent. */
export const operations = {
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
} satisfies WireOperations;

/** The operations of our own business. */
export const manager = {
  createAccount,
  findAccounts,
  requestIdentity,
  identityState,
} satisfies WireManager;

export const wire: AdsWire = {
  platform: PLATFORM,
  apiVersion: API_VERSION,
  apiVersionSunset: API_VERSION_SUNSET,
  hosts: HOSTS,
  mediaBy: MEDIA_BY,
  maxResults: MAX_RESULTS,
  operations,
  manager,
  leadHook,
  accountOf,
};
