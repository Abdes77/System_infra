// Where LinkedIn's API is reached (docs/research/posting-linkedin.md, "Common to every request").
export const API_VERSION = '202611';
export const HOST = 'api.linkedin.com';
/** Takes the bytes of pictures and videos, at addresses that LinkedIn hands out. */
export const UPLOAD_HOST = 'www.linkedin.com';
/** The most bytes of an address, one of ours or one that LinkedIn hands out. Both are ASCII. */
export const MAX_ADDRESS = 8_000;
