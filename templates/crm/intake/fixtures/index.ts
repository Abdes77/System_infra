// Every fixture export. A maker gives the same export on every call.
import { hubspotEn } from './make/hubspot.ts';
import type { VendorExport } from './types.ts';

export const makeExports = (): VendorExport[] => [hubspotEn()];

export const EXPORTS: VendorExport[] = makeExports();
