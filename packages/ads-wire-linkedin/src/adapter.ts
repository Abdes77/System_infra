// The object `wire`. Every operation the contract requires is here; an optional one is added when it
// is built.
import { accountOf } from './account-of.ts';
import { getAccount, listAccounts } from './accounts.ts';
import { createAd } from './ads.ts';
import { setBid, setBudget, setEndDay, setStatus } from './changes.ts';
import { constants } from './constants.ts';
import { createAdGroup, createCampaign } from './create.ts';
import { readFigures } from './figures.ts';
import { listIdentities } from './identities.ts';
import { startImageUpload, uploadImage } from './images.ts';
import { leadHook } from './lead-hook.ts';
import { createLeadForm, listLeadForms, listLeads } from './leads.ts';
import {
  closeAccount,
  createAccount,
  findAccounts,
  identityState,
  requestIdentity,
} from './manager.ts';
import { findByMarker, getObject, listObjects } from './objects.ts';
import { createConversion, listConversions, sendResults } from './results.ts';
import { findTargets } from './targeting.ts';
import type { AdsWire } from './wire.ts';

export const wire: AdsWire = {
  ...constants,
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
    startImageUpload,
    uploadImage,
    listLeadForms,
    createLeadForm,
    listLeads,
    listConversions,
    createConversion,
    sendResults,
  },
  manager: { createAccount, findAccounts, requestIdentity, identityState, closeAccount },
  leadHook,
  accountOf,
};
