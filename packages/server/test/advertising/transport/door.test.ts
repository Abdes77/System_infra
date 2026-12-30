// The door's answers in one table: for every sample request of `requests.ts`, what the two looks of
// `sendWire` (`checkAccount`, then for a managed row `staysInAccount`) say of it. A track that writes
// a binding copies the lines of its platform, or this file, to see that its own requests get through.
//
// One line per sample, in the order of `SAMPLES`: operation, method, path (TikTok's list of
// identities with its query), and four answers.
//   connected, managed: the caller vouches for every object and identity the request names;
//   and once more both without `objects`.
// `ok`: it goes out. `reach`: the ids are the row's, but it is not among what our credential may ask.
// Every other word is a refusal of `checkAccount`. Whatever is not `ok` is `wrong_account` outside.
//
// The rows are those of the samples: the account the request names, below the manager it names. A call
// of our manager's own, which has no row, is asked for the tenant's account it names, else for a made-up
// one. Our Business Center at TikTok is the one of the manager's samples.
import { closeConnections } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { checkAccount } from '../../../src/advertising/transport/accounts.ts';
import type { BuiltAdsPlatform } from '../../../src/advertising/transport/platforms.ts';
import { staysInAccount } from '../../../src/advertising/transport/reach.ts';
import { SAMPLES, type Sample } from './requests.ts';
import { MANAGERS, PLATFORMS } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const TABLE: Readonly<Record<BuiltAdsPlatform, string>> = {
  google: `
    listAccounts GET /v26/customers:listAccessibleCustomers not_listed not_listed not_listed not_listed
    listAccounts POST /v26/customers/1111111111/googleAds:search ok ok ok ok
    listAccounts POST /v26/customers/2222222222/googleAds:search account_of account_of account_of account_of
    getAccount POST /v26/customers/1111111111/googleAds:search ok ok ok ok
    listObjects POST /v26/customers/1111111111/googleAds:search ok ok ok ok
    getObject POST /v26/customers/1111111111/googleAds:search ok ok ok ok
    findByMarker POST /v26/customers/1111111111/googleAds:search ok ok ok ok
    findTargets POST /v26/customers/1111111111/googleAds:search ok ok ok ok
    findTargets POST /v26/customers/1111111111/googleAds:search ok ok ok ok
    readFigures POST /v26/customers/1111111111/googleAds:search ok ok ok ok
    readSearchTerms POST /v26/customers/1111111111/googleAds:search ok ok ok ok
    createCampaign POST /v26/customers/1111111111/googleAds:mutate ok ok ok ok
    createAdGroup POST /v26/customers/1111111111/googleAds:mutate ok ok ok reach
    createAd POST /v26/customers/1111111111/googleAds:mutate ok ok ok reach
    createAd POST /v26/customers/1111111111/googleAds:mutate ok ok ok reach
    createAd POST /v26/customers/1111111111/googleAds:mutate ok ok ok reach
    createAssetGroup POST /v26/customers/1111111111/googleAds:mutate ok ok ok reach
    linkCampaignAssets POST /v26/customers/1111111111/googleAds:mutate ok ok ok reach
    createKeywords POST /v26/customers/1111111111/adGroupCriteria:mutate ok ok ok reach
    addNegativeKeywords POST /v26/customers/1111111111/campaignCriteria:mutate ok ok ok reach
    setStatus POST /v26/customers/1111111111/googleAds:mutate ok ok ok reach
    setStatus POST /v26/customers/1111111111/googleAds:mutate ok ok ok reach
    setStatus POST /v26/customers/1111111111/googleAds:mutate ok ok ok reach
    setStatus POST /v26/customers/1111111111/googleAds:mutate ok ok ok reach
    setBudget POST /v26/customers/1111111111/googleAds:mutate ok ok ok reach
    setEndDay POST /v26/customers/1111111111/googleAds:mutate ok ok ok reach
    setBid POST /v26/customers/1111111111/googleAds:mutate ok ok ok reach
    setAccountCap POST /v26/customers/1111111111/googleAds:search ok ok ok ok
    accountCapFor POST /v26/customers/1111111111/accountBudgetProposals:mutate ok ok ok reach
    accountCapFor POST /v26/customers/1111111111/accountBudgetProposals:mutate ok ok ok reach
    readAccountBudget POST /v26/customers/1111111111/googleAds:search ok ok ok ok
    uploadImage POST /v26/customers/1111111111/assets:mutate ok ok ok ok
    listLeadForms POST /v26/customers/1111111111/googleAds:search ok ok ok ok
    createLeadForm POST /v26/customers/1111111111/assets:mutate ok ok ok ok
    listLeads POST /v26/customers/1111111111/googleAds:search ok ok ok ok
    listConversions POST /v26/customers/1111111111/googleAds:search ok ok ok ok
    createConversion POST /v26/customers/1111111111/conversionActions:mutate ok ok ok ok
    sendResults POST /v1/events:ingest ok ok ok reach
    createAccount POST /v26/customers/2222222222:createCustomerClient manager_call manager_call manager_call manager_call
    findAccounts POST /v26/customers/2222222222/googleAds:search account_of account_of account_of account_of
    closeAccount POST /v26/customers/2222222222/googleAds:search account_of account_of account_of account_of
  `,
  meta: `
    listAccounts GET /v27.0/me/adaccounts not_listed not_listed not_listed not_listed
    getAccount GET /v27.0/act_4111111111111111 ok ok ok ok
    listIdentities GET /v27.0/me/accounts not_listed not_listed not_listed not_listed
    listObjects GET /v27.0/act_4111111111111111/campaigns ok ok ok ok
    listObjects GET /v27.0/4333333333333331/adsets ok ok no_account no_account
    listObjects GET /v27.0/4333333333333332/ads ok ok no_account no_account
    getObject GET /v27.0/4333333333333331 ok ok no_account no_account
    getObject GET /v27.0/ ok ok no_account no_account
    findByMarker GET /v27.0/act_4111111111111111/campaigns ok ok ok ok
    findByMarker GET /v27.0/4333333333333332/ads ok ok no_account no_account
    findTargets GET /v27.0/search ok ok ok ok
    findTargets GET /v27.0/search ok ok ok ok
    readFigures GET /v27.0/act_4111111111111111/insights ok ok ok ok
    createCampaign POST /v27.0/act_4111111111111111/campaigns ok ok ok ok
    createAdGroup POST /v27.0/act_4111111111111111/adsets ok ok objects_missing objects_missing
    createAd POST /v27.0/act_4111111111111111/ads ok ok objects_missing objects_missing
    createAd POST /v27.0/act_4111111111111111/ads ok ok objects_missing objects_missing
    setStatus POST /v27.0/4333333333333331 ok ok no_account no_account
    setStatus POST /v27.0/4333333333333333 ok ok no_account no_account
    setBudget POST /v27.0/4333333333333331 ok ok no_account no_account
    setEndDay POST /v27.0/4333333333333332 ok ok no_account no_account
    setBid POST /v27.0/4333333333333332 ok ok no_account no_account
    setBid POST /v27.0/4333333333333331 ok ok no_account no_account
    setAccountCap POST /v27.0/act_4111111111111111 ok ok ok ok
    uploadImage POST /v27.0/act_4111111111111111/adimages ok ok ok ok
    uploadVideo POST /v27.0/act_4111111111111111/advideos ok ok ok ok
    videoState GET /v27.0/4333333333333337 ok ok no_account no_account
    listLeadForms GET /v27.0/4444444444444441/leadgen_forms ok ok no_account no_account
    createLeadForm POST /v27.0/4444444444444441/leadgen_forms ok ok no_account no_account
    subscribeLeads POST /v27.0/4444444444444441/subscribed_apps ok ok no_account no_account
    listLeads GET /v27.0/4333333333333334/leads ok ok no_account no_account
    getLead GET /v27.0/4333333333333336 ok ok no_account no_account
    listConversions GET /v27.0/act_4111111111111111/adspixels ok ok ok ok
    createConversion POST /v27.0/act_4111111111111111/adspixels ok ok ok ok
    sendResults POST /v27.0/4333333333333335/events ok ok no_account no_account
    sendResults POST /v27.0/4333333333333335/events ok ok no_account no_account
    createAccount POST /v27.0/4222222222222222/adaccount manager_call manager_call manager_call manager_call
    findAccounts GET /v27.0/4222222222222222/owned_ad_accounts manager_call manager_call manager_call manager_call
    requestIdentity POST /v27.0/4222222222222222/client_pages manager_call manager_call manager_call manager_call
    identityState GET /v27.0/4222222222222222 account_of account_of account_of account_of
  `,
  microsoft: `
    listAccounts POST /CustomerManagement/v13/User/Query not_listed not_listed not_listed not_listed
    listAccounts POST /CustomerManagement/v13/Accounts/Search manager_call manager_call manager_call manager_call
    getAccount POST /CustomerManagement/v13/Account/Query ok ok ok ok
    listObjects POST /CampaignManagement/v13/Campaigns/QueryByAccountId ok ok ok ok
    listObjects POST /CampaignManagement/v13/AdGroups/QueryByCampaignId ok ok objects_missing objects_missing
    listObjects POST /CampaignManagement/v13/Ads/QueryByAdGroupId ok ok objects_missing objects_missing
    listObjects POST /CampaignManagement/v13/Keywords/QueryByAdGroupId ok ok objects_missing objects_missing
    getObject POST /CampaignManagement/v13/Campaigns/QueryByIds ok ok objects_missing objects_missing
    getObject POST /CampaignManagement/v13/AdGroups/QueryByIds ok ok objects_missing objects_missing
    getObject POST /CampaignManagement/v13/Ads/QueryByIds ok ok objects_missing objects_missing
    getObject POST /CampaignManagement/v13/Keywords/QueryByIds ok ok objects_missing objects_missing
    findByMarker POST /CampaignManagement/v13/Campaigns/QueryByAccountId ok ok ok ok
    findByMarker POST /CampaignManagement/v13/Ads/QueryByAdGroupId ok ok objects_missing objects_missing
    findTargets POST /CustomerManagement/v13/User/Query not_listed not_listed not_listed not_listed
    submitReport POST /Reporting/v13/GenerateReport/Submit ok ok ok ok
    pollReport POST /Reporting/v13/GenerateReport/Poll ok ok ok reach
    downloadReport GET /reports/invented-0001.zip ok ok ok ok
    createCampaign POST /CampaignManagement/v13/Campaigns ok ok ok ok
    createAdGroup POST /CampaignManagement/v13/AdGroups ok ok objects_missing objects_missing
    createAd POST /CampaignManagement/v13/Ads ok ok objects_missing objects_missing
    createKeywords POST /CampaignManagement/v13/Keywords ok ok objects_missing objects_missing
    addNegativeKeywords POST /CampaignManagement/v13/EntityNegativeKeywords ok ok objects_missing objects_missing
    setStatus PUT /CampaignManagement/v13/Campaigns ok ok objects_missing objects_missing
    setStatus PUT /CampaignManagement/v13/AdGroups ok ok objects_missing objects_missing
    setStatus PUT /CampaignManagement/v13/Ads ok ok objects_missing objects_missing
    setStatus PUT /CampaignManagement/v13/Keywords ok ok objects_missing objects_missing
    setStatus DELETE /CampaignManagement/v13/Campaigns ok ok objects_missing objects_missing
    setStatus DELETE /CampaignManagement/v13/AdGroups ok ok objects_missing objects_missing
    setStatus DELETE /CampaignManagement/v13/Ads ok ok objects_missing objects_missing
    setStatus DELETE /CampaignManagement/v13/Keywords ok ok objects_missing objects_missing
    setBudget PUT /CampaignManagement/v13/Campaigns ok ok objects_missing objects_missing
    setEndDay PUT /CampaignManagement/v13/AdGroups ok ok objects_missing objects_missing
    setBid PUT /CampaignManagement/v13/Campaigns ok ok objects_missing objects_missing
    uploadImage POST /CampaignManagement/v13/Media ok ok ok ok
    listConversions POST /CampaignManagement/v13/ConversionGoals/QueryByIds ok ok ok ok
    createConversion POST /CampaignManagement/v13/ConversionGoals ok ok ok ok
    sendResults POST /CampaignManagement/v13/OfflineConversions/Apply ok ok objects_missing objects_missing
    sendResults POST /CampaignManagement/v13/OfflineConversions/Apply ok ok ok ok
    setTargets POST /CampaignManagement/v13/CampaignCriterions ok ok objects_missing objects_missing
    readTargets POST /CampaignManagement/v13/CampaignCriterions/QueryByIds ok ok objects_missing objects_missing
    setIntent PUT /CampaignManagement/v13/CampaignCriterions ok ok objects_missing objects_missing
    placesFileUrl POST /CampaignManagement/v13/GeoLocationsFileUrl/Query ok ok ok ok
    placesFile GET /places/invented.zip ok ok ok ok
    createPhone POST /CampaignManagement/v13/AdExtensions ok ok ok ok
    attachPhone POST /CampaignManagement/v13/AdExtensionsAssociations/Set ok ok objects_missing objects_missing
    createAccount POST /CustomerManagement/v13/Customer/Signup manager_call manager_call manager_call manager_call
    findAccounts POST /CustomerManagement/v13/Accounts/Search manager_call manager_call manager_call manager_call
    searchOrders POST /CustomerBilling/v13/InsertionOrders/Search ok ok ok ok
    addOrder POST /CustomerBilling/v13/InsertionOrder ok ok ok ok
    changeOrder PUT /CustomerBilling/v13/InsertionOrder ok ok objects_missing objects_missing
    endOrder PUT /CustomerBilling/v13/InsertionOrder ok ok objects_missing objects_missing
  `,
  tiktok: `
    listAccounts GET /open_api/v1.3/advertiser/balance/get/ manager_call manager_call manager_call manager_call
    listAccounts GET /open_api/v1.3/bc/get/ not_listed not_listed not_listed not_listed
    listAccounts GET /open_api/v1.3/bc/asset/get/ manager_call manager_call manager_call manager_call
    listAccounts GET /open_api/v1.3/advertiser/info/ ok ok ok ok
    getAccount GET /open_api/v1.3/advertiser/info/ ok ok ok ok
    listIdentities GET /open_api/v1.3/identity/get/?advertiser_id=7111111111111111111&identity_type=TT_USER ok reach ok reach
    listIdentities GET /open_api/v1.3/identity/get/?advertiser_id=7111111111111111111&identity_type=BC_AUTH_TT&identity_authorized_bc_id=7222222222222222222 manager_call manager_call manager_call manager_call
    listIdentities GET /open_api/v1.3/identity/get/?advertiser_id=7111111111111111111&identity_type=BC_AUTH_TT&identity_authorized_bc_id=7222222222222222223 ok reach ok reach
    listIdentities GET /open_api/v1.3/identity/get/?advertiser_id=7111111111111111111&identity_type=CUSTOMIZED_USER ok reach ok reach
    listObjects GET /open_api/v1.3/smart_plus/campaign/get/ ok ok ok ok
    listObjects GET /open_api/v1.3/campaign/get/ ok ok ok ok
    listObjects GET /open_api/v1.3/smart_plus/adgroup/get/ ok ok ok reach
    listObjects GET /open_api/v1.3/adgroup/get/ ok ok ok reach
    listObjects GET /open_api/v1.3/smart_plus/ad/get/ ok ok ok reach
    listObjects GET /open_api/v1.3/ad/get/ ok ok ok reach
    getObject GET /open_api/v1.3/smart_plus/campaign/get/ ok ok ok reach
    getObject GET /open_api/v1.3/smart_plus/adgroup/get/ ok ok ok reach
    getObject GET /open_api/v1.3/smart_plus/ad/get/ ok ok ok reach
    findByMarker GET /open_api/v1.3/smart_plus/campaign/get/ ok ok ok ok
    findTargets POST /open_api/v1.3/tool/targeting/search/ ok ok ok ok
    readFigures GET /open_api/v1.3/report/integrated/get/ ok ok ok ok
    createCampaign POST /open_api/v1.3/smart_plus/campaign/create/ ok ok ok ok
    createAdGroup POST /open_api/v1.3/smart_plus/adgroup/create/ ok ok ok reach
    createAd POST /open_api/v1.3/smart_plus/ad/create/ ok ok objects_missing objects_missing
    createAd POST /open_api/v1.3/smart_plus/ad/create/ ok ok objects_missing objects_missing
    createAd POST /open_api/v1.3/smart_plus/ad/create/ ok ok objects_missing objects_missing
    createAd POST /open_api/v1.3/smart_plus/ad/create/ ok ok objects_missing objects_missing
    setStatus POST /open_api/v1.3/smart_plus/campaign/status/update/ ok ok ok reach
    setStatus POST /open_api/v1.3/smart_plus/adgroup/status/update/ ok ok ok reach
    setStatus POST /open_api/v1.3/smart_plus/ad/status/update/ ok ok ok reach
    setBudget POST /open_api/v1.3/smart_plus/campaign/update/ ok ok ok reach
    setEndDay POST /open_api/v1.3/smart_plus/adgroup/update/ ok ok ok reach
    setBid POST /open_api/v1.3/smart_plus/adgroup/update/ ok ok ok reach
    uploadImage POST /open_api/v1.3/file/image/ad/upload/ ok ok ok ok
    uploadVideo POST /open_api/v1.3/file/video/ad/upload/ ok ok ok ok
    videoState GET /open_api/v1.3/file/video/ad/info/ ok ok ok reach
    listLeadForms GET /open_api/v1.3/page/get/ ok ok ok ok
    listLeads POST /open_api/v1.3/page/lead/task/ ok ok ok reach
    listLeads POST /open_api/v1.3/page/lead/task/ ok ok ok reach
    listLeads GET /open_api/v1.3/page/lead/task/download/ ok ok ok reach
    listConversions GET /open_api/v1.3/crm/list/ ok ok ok ok
    listConversions GET /open_api/v1.3/offline/get/ ok ok ok ok
    createConversion POST /open_api/v1.3/crm/create/ ok ok ok ok
    sendResults POST /open_api/v1.3/event/track/ ok ok no_account no_account
    sendResults POST /open_api/v1.3/event/track/ ok ok no_account no_account
    createAccount POST /open_api/v1.3/bc/advertiser/create/ manager_call manager_call manager_call manager_call
    findAccounts GET /open_api/v1.3/advertiser/balance/get/ manager_call manager_call manager_call manager_call
    readBalance GET /open_api/v1.3/advertiser/balance/get/ manager_call manager_call manager_call manager_call
    moveBalance POST /open_api/v1.3/bc/transfer/ manager_call manager_call manager_call manager_call
    listTransfers GET /open_api/v1.3/bc/account/transaction/get/ manager_call manager_call manager_call manager_call
    closeAccount POST /open_api/v1.3/bc/advertiser/disable/ manager_call manager_call manager_call manager_call
    listTrades GET /open_api/v1.3/bc/industry/get/ manager_call manager_call manager_call manager_call
    listLinkedIdentities GET /open_api/v1.3/identity/get/?advertiser_id=7111111111111111111&identity_type=BC_AUTH_TT&identity_authorized_bc_id=7222222222222222222&page=1&page_size=100 manager_call manager_call manager_call manager_call
  `,
  linkedin: `
    listAccounts GET /rest/adAccounts manager_call manager_call manager_call manager_call
    getAccount GET /rest/adAccounts/511111111 ok ok ok ok
    listIdentities GET /rest/organizationAcls manager_call manager_call manager_call manager_call
    listObjects GET /rest/adAccounts/511111111/adCampaignGroups ok ok ok ok
    listObjects GET /rest/adAccounts/511111111/adCampaigns ok ok ok reach
    listObjects GET /rest/adAccounts/511111111/creatives ok ok ok reach
    getObject GET /rest/adAccounts/511111111/adCampaignGroups/533333331 ok ok ok reach
    getObject GET /rest/adAccounts/511111111/adCampaigns/533333332 ok ok ok reach
    getObject GET /rest/adAccounts/511111111/creatives/urn%3Ali%3AsponsoredCreative%3A533333333 ok ok ok reach
    findByMarker GET /rest/adAccounts/511111111/adCampaignGroups ok ok ok ok
    findTargets GET /rest/adTargetingEntities ok ok ok ok
    findTargets GET /rest/adTargetingEntities ok ok ok ok
    readFigures GET /rest/adAnalytics ok ok ok ok
    createCampaign POST /rest/adAccounts/511111111/adCampaignGroups ok ok ok ok
    createAdGroup POST /rest/adAccounts/511111111/adCampaigns ok ok objects_missing objects_missing
    createAd POST /rest/adAccounts/511111111/creatives ok ok objects_missing objects_missing
    startImageUpload POST /rest/images ok ok objects_missing objects_missing
    uploadImage PUT /dms-uploads/C5600FAKE0000000001/uploaded-image/0 ok ok no_account no_account
    imageState GET /rest/images/urn%3Ali%3Aimage%3AC5600FAKE0000000001 ok ok no_account no_account
    imageState GET /rest/images/urn:li:image:C5600FAKE0000000001 ok ok no_account no_account
    setStatus POST /rest/adAccounts/511111111/adCampaignGroups/533333331 ok ok ok reach
    setStatus POST /rest/adAccounts/511111111/adCampaigns/533333332 ok ok ok reach
    setStatus POST /rest/adAccounts/511111111/creatives/urn%3Ali%3AsponsoredCreative%3A533333333 ok ok ok reach
    setStatus DELETE /rest/adAccounts/511111111/adCampaignGroups/533333331 ok ok ok reach
    setStatus DELETE /rest/adAccounts/511111111/adCampaigns/533333332 ok ok ok reach
    setStatus DELETE /rest/adAccounts/511111111/creatives/urn%3Ali%3AsponsoredCreative%3A533333333 ok ok ok reach
    setBudget POST /rest/adAccounts/511111111/adCampaigns/533333332 ok ok ok reach
    setBid POST /rest/adAccounts/511111111/adCampaigns/533333332 ok ok ok reach
    setEndDay POST /rest/adAccounts/511111111/adCampaigns/533333332 ok ok ok reach
    setEndDay POST /rest/adAccounts/511111111/adCampaigns ok ok ok reach
    listLeadForms GET /rest/leadForms ok ok ok ok
    createLeadForm POST /rest/leadForms ok ok ok ok
    listLeads GET /rest/leadFormResponses ok ok ok ok
    listConversions GET /rest/conversions ok ok ok ok
    createConversion POST /rest/conversions ok ok ok ok
    tieConversion PUT /rest/campaignConversions/(campaign:urn%3Ali%3AsponsoredCampaign%3A533333332,conversion:urn%3Alla%3AllaPartnerConversion%3A533333335) ok ok no_account no_account
    sendResults POST /rest/conversionEvents ok ok no_account no_account
    createAccount POST /rest/adAccounts manager_call manager_call manager_call manager_call
    findAccounts GET /rest/adAccounts manager_call manager_call manager_call manager_call
    requestIdentity PUT /rest/organizationAcls/(organization:urn%3Ali%3Aorganization%3A544444444,role:DIRECT_SPONSORED_CONTENT_POSTER,roleAssignee:urn%3Ali%3Aperson%3AfakeMember0001) manager_call manager_call manager_call manager_call
    identityState GET /rest/organizationAcls manager_call manager_call manager_call manager_call
    closeAccount POST /rest/adAccounts/511111111 manager_call manager_call manager_call manager_call
  `,
};

function answerOf(s: Sample, origin: 'connected' | 'managed', vouched: boolean): string {
  const { platform, request } = s;
  // Our manager itself is no row of a tenant.
  const ours = s.kind === 'manager' || s.account === MANAGERS[platform];
  const row = {
    externalId: ours ? (s.target ?? '1212121212') : s.account,
    parentExternalId: ours ? s.account : s.manager,
  };
  const answer = checkAccount({
    platform,
    request,
    row,
    accountOf: s.accountOf === 'throws' ? null : s.accountOf,
    ourCenter: MANAGERS.tiktok,
    ...(vouched ? { objects: { ids: [...s.objects, ...s.identities], owned: true } } : {}),
  });
  if (!answer.ok) return answer.reason;
  return origin === 'connected' || staysInAccount(platform, request, vouched) ? 'ok' : 'reach';
}

function lineOf(s: Sample): string {
  const { pathname, search } = new URL(s.request.url);
  const path = pathname.endsWith('/identity/get/') ? `${pathname}${search}` : pathname;
  const answers = [true, false].flatMap((vouched) => [
    answerOf(s, 'connected', vouched),
    answerOf(s, 'managed', vouched),
  ]);
  return [s.operation, s.request.method, path, ...answers].join(' ');
}

describe('what the door answers', () => {
  it.each(PLATFORMS)('%s: every sample, for a connected and for a managed row', (platform) => {
    const table = TABLE[platform].trim().split(/\n\s*/);
    expect(SAMPLES[platform].map(lineOf)).toEqual(table);
  });
});
