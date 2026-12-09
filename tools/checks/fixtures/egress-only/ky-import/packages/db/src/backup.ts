import ky from 'ky';

export const upload = (url: string, body: string) => ky.post(url, { body });
