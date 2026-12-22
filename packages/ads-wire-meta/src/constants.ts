import type { AdsWire } from './wire.ts';

export const PLATFORM: AdsWire['platform'] = 'meta';
export const API_VERSION: AdsWire['apiVersion'] = 'v27.0';
/** The vendor names no end day for this version. */
export const API_VERSION_SUNSET: AdsWire['apiVersionSunset'] = null;
export const HOSTS: AdsWire['hosts'] = ['graph.facebook.com'];
/** Meta's image endpoint takes no link, so the server hands over bytes. */
export const MEDIA_BY: AdsWire['mediaBy'] = 'bytes';
/**
 * The most results in one `sendResults`: the largest round number of full entries that fits the
 * 262,144 bytes of a request body. A full entry is reckoned at about 1,029 bytes, so 254 fit.
 * The reckoning is to be measured, and the number corrected if needed, once the request is built.
 */
export const MAX_RESULTS: AdsWire['maxResults'] = 250;
