import { ImapFlow } from 'imapflow';

export const open = (host: string) => new ImapFlow({ host, port: 993, secure: true });
