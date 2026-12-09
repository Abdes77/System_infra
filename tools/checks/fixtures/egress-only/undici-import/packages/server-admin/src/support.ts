import { request } from 'undici';

export const call = (url: string) => request(url);
