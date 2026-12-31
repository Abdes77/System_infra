// The whole wire of Microsoft Advertising, version 13. WIRE_NOTES says for each operation what it
// refuses, what it does not send and what no page of Microsoft's confirms: read it before a call.
import { accountOf } from './account-of.ts';
import { getAccount, listAccounts } from './accounts.ts';
import { microsoftCall as call } from './call.ts';
import { setBid, setBudget, setEndDay, setStatus } from './change.ts';
import { API_VERSION, API_VERSION_SUNSET, HOSTS, MEDIA_BY, PLATFORM } from './constants.ts';
import { createAd, createAdGroup, createCampaign } from './create.ts';
import { addNegativeKeywords, createKeywords } from './keywords.ts';
import { createAccount, findAccounts } from './manager.ts';
import { uploadImage } from './media.ts';
import { findByMarker, findTargets, getObject, listObjects } from './objects.ts';
import { placesFile, placesFileUrl } from './places-file.ts';
import { downloadReport, pollReport, submitReport } from './report.ts';
import { createConversion, listConversions, MAX_RESULTS, sendResults } from './results.ts';
import { readTargets, setIntent, setTargets } from './targeting.ts';
import type { AdsWire } from './wire.ts';

export type { AttachPhoneInput, CreatePhoneInput } from './call.ts';
export { IMAGE_LIMITS } from './media.ts';
export { WIRE_NOTES } from './notes.ts';
export type {
  PlaceRow,
  PlacesFileInput,
  PlacesFileUrlInput,
  PlacesFileUrlOutput,
} from './places-file.ts';
export type {
  ReadTargetsInput,
  ReadTargetsOutput,
  SetIntentInput,
  SetTargetsInput,
  SetTargetsOutput,
  TargetPlace,
  TargetType,
} from './targeting.ts';
export * from './wire.ts';

/** What one caller could change would hold for the requests of all others. */
function frozen<T extends object>(value: T): T {
  for (const inner of Object.values(value)) {
    if (typeof inner === 'object' && inner !== null) frozen(inner);
  }
  return Object.freeze(value);
}

export const wire: AdsWire = frozen({
  platform: PLATFORM,
  apiVersion: API_VERSION,
  apiVersionSunset: API_VERSION_SUNSET,
  hosts: HOSTS,
  mediaBy: MEDIA_BY,
  maxResults: MAX_RESULTS,
  operations: {
    listAccounts,
    getAccount,
    listObjects,
    getObject,
    findByMarker,
    findTargets,
    submitReport,
    pollReport,
    downloadReport,
    createCampaign,
    createAdGroup,
    createAd,
    createKeywords,
    addNegativeKeywords,
    setStatus,
    setBudget,
    setEndDay,
    setBid,
    uploadImage,
    listConversions,
    createConversion,
    sendResults,
  },
  manager: { createAccount, findAccounts },
  leadHook: null,
  accountOf,
});

/** The places of a campaign: Microsoft takes them only after the campaign was made. */
export const microsoftTargeting = frozen({
  setTargets,
  readTargets,
  setIntent,
  placesFileUrl,
  placesFile,
});

/** The telephone number of a campaign. */
export const microsoftCall = frozen(call);
