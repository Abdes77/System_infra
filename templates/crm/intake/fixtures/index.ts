// Every fixture export. A maker gives the same export on every call.
import { hubspotEn, hubspotSv } from './make/hubspot.ts';
import { pipedriveEn } from './make/pipedrive.ts';
import type { VendorExport } from './types.ts';

export const makeExports = (): VendorExport[] => [hubspotEn(), hubspotSv(), pipedriveEn()];

export const EXPORTS: VendorExport[] = makeExports();
