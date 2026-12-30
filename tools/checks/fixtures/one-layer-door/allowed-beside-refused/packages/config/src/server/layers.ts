import { type Pin, platformApi } from '@erp/db';

export const ask = (pins: Pin[]) => platformApi().layer_versions(pins);
