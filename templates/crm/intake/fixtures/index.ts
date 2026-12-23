// Every fixture export. A maker gives the same export on every call.
import { googleContactsNew, googleContactsOld } from './make/google-contacts.ts';
import { hubspotEn, hubspotSv } from './make/hubspot.ts';
import { jobber } from './make/jobber.ts';
import {
  googleContactsOutlook,
  outlookContactsEn,
  outlookContactsSv,
  outlookContactsWeb,
  outlookContactsWebSv,
} from './make/outlook-contacts.ts';
import { pipedriveEn } from './make/pipedrive.ts';
import { salesforce } from './make/salesforce.ts';
import { vcard } from './make/vcard.ts';
import { zohoCrm } from './make/zoho-crm.ts';
import type { VendorExport } from './types.ts';

export const makeExports = (): VendorExport[] => [
  hubspotEn(),
  hubspotSv(),
  pipedriveEn(),
  salesforce(),
  zohoCrm(),
  jobber(),
  googleContactsNew(),
  googleContactsOld(),
  googleContactsOutlook(),
  outlookContactsEn(),
  outlookContactsSv(),
  outlookContactsWeb(),
  outlookContactsWebSv(),
  vcard(),
];

export const EXPORTS: VendorExport[] = makeExports();
