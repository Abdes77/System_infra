// The one list by hand of the operation names (Q41.1005) and their effect. The tests import it.

/** The operations of `wire.operations`. */
export const OPERATIONS = [
  'listAccounts',
  'getAccount',
  'listIdentities',
  'listObjects',
  'getObject',
  'findByMarker',
  'findTargets',
  'readFigures',
  'createCampaign',
  'createAdGroup',
  'createAd',
  'setStatus',
  'setBudget',
  'setEndDay',
  'setBid',
  'uploadImage',
  'startImageUpload',
  'listLeadForms',
  'createLeadForm',
  'listLeads',
  'listConversions',
  'createConversion',
  'sendResults',
] as const;

/** The operations of `wire.manager`. */
export const MANAGER_OPERATIONS = [
  'createAccount',
  'findAccounts',
  'requestIdentity',
  'identityState',
  'closeAccount',
] as const;

/** Names of the contract that this wire never has. */
export const EXCLUDED = [
  'submitReport',
  'pollReport',
  'downloadReport',
  'readSearchTerms',
  'createKeywords',
  'addNegativeKeywords',
  'setAccountCap',
  'uploadVideo',
  'videoState',
  'subscribeLeads',
  'getLead',
  'readBalance',
  'moveBalance',
] as const;

export type OperationName =
  | (typeof OPERATIONS)[number]
  | `manager.${(typeof MANAGER_OPERATIONS)[number]}`;

/** The server repeats a `read` freely and never a `change`. */
export const EFFECTS: Readonly<Record<OperationName, 'read' | 'change'>> = {
  listAccounts: 'read',
  getAccount: 'read',
  listIdentities: 'read',
  listObjects: 'read',
  getObject: 'read',
  findByMarker: 'read',
  findTargets: 'read',
  readFigures: 'read',
  createCampaign: 'change',
  createAdGroup: 'change',
  createAd: 'change',
  setStatus: 'change',
  setBudget: 'change',
  setEndDay: 'change',
  setBid: 'change',
  uploadImage: 'change',
  startImageUpload: 'change',
  listLeadForms: 'read',
  createLeadForm: 'change',
  listLeads: 'read',
  listConversions: 'read',
  createConversion: 'change',
  sendResults: 'change',
  'manager.createAccount': 'change',
  'manager.findAccounts': 'read',
  'manager.requestIdentity': 'change',
  'manager.identityState': 'read',
  'manager.closeAccount': 'change',
};

/** The operations of `linkedinAds` (Q41.1586), which are none of the contract. */
export const EXTRAS = [
  'readState',
  'setRun',
  'setGroupTotal',
  'deleteDraft',
  'imageState',
  'tieConversion',
  'pageNames',
] as const;

export type ExtraName = (typeof EXTRAS)[number];

export const EXTRA_EFFECTS: Readonly<Record<ExtraName, 'read' | 'change'>> = {
  readState: 'read',
  setRun: 'change',
  setGroupTotal: 'change',
  deleteDraft: 'change',
  imageState: 'read',
  tieConversion: 'change',
  pageNames: 'read',
};
