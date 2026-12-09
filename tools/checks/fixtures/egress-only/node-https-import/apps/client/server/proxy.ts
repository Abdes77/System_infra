import https from 'node:https';

export const get = (url: string) => https.get(url);
