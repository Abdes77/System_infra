// The secret box of an inbox channel (step TINBS06, design part 36 D8): sealed for one tenant and
// one channel as stored, the owner being the channel id, kind, external id and canonical settings
// (the IMAP and SMTP host, port and user). A box opens only for that tenant and that channel with
// those settings; anything else fails with the one `SecretsUnavailableError`, which names no
// secret.
import { randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { boxOwner, SecretsUnavailableError } from '../../../src/connectors/index.ts';
import {
  type ChannelBoxRef,
  channelBoxOwner,
  openChannelSecrets,
  sealChannelSecrets,
} from '../../../src/inbox/channels/secrets.ts';
import { CHANNEL_ID, INBOX, MAIL_PASSWORD, TENANT_ID } from '../email/fixtures.ts';

const OTHER_TENANT = '1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d';
const OTHER_CHANNEL = '2c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f';

const settings = {
  imap: { host: 'mail.example.test', port: 993, username: INBOX },
  smtp: { host: 'smtp.example.test', port: 587, username: INBOX },
  fromName: 'Acme Roofing',
  folder: 'INBOX',
};
const channel: ChannelBoxRef = { id: CHANNEL_ID, kind: 'email', externalId: INBOX, settings };
const secrets = { imapPassword: MAIL_PASSWORD, smtpPassword: `${MAIL_PASSWORD}-smtp` };

afterEach(() => {
  vi.unstubAllEnvs();
});

function sealed() {
  return { ...channel, secretBox: sealChannelSecrets(TENANT_ID, channel, secrets) };
}

function refused(open: () => unknown): void {
  let caught: unknown;
  try {
    open();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(SecretsUnavailableError);
  const text = `${(caught as Error).message}\n${JSON.stringify(caught)}`;
  expect(text).not.toContain(MAIL_PASSWORD);
}

describe('the secret box of a channel', () => {
  it('opens for the tenant and the channel it was sealed for, holding no value in clear', () => {
    const row = sealed();
    expect(JSON.stringify(row.secretBox)).not.toContain(MAIL_PASSWORD);
    expect(openChannelSecrets(TENANT_ID, row)).toEqual(secrets);
  });

  it('binds the settings canonically: the order of their members changes nothing', () => {
    const row = sealed();
    const reordered = {
      folder: 'INBOX',
      fromName: 'Acme Roofing',
      smtp: { username: INBOX, port: 587, host: 'smtp.example.test' },
      imap: { username: INBOX, port: 993, host: 'mail.example.test' },
    };
    expect(channelBoxOwner({ ...channel, settings: reordered })).toBe(channelBoxOwner(channel));
    expect(openChannelSecrets(TENANT_ID, { ...row, settings: reordered })).toEqual(secrets);
  });

  it('does not open for another tenant or another channel', () => {
    const row = sealed();
    refused(() => openChannelSecrets(OTHER_TENANT, row));
    refused(() => openChannelSecrets(TENANT_ID, { ...row, id: OTHER_CHANNEL }));
    refused(() => openChannelSecrets(TENANT_ID, { ...row, kind: 'test' }));
    refused(() => openChannelSecrets(TENANT_ID, { ...row, externalId: 'other@acme-roofing.com' }));
  });

  it('does not open once the SMTP or IMAP host, port or user changed', () => {
    const row = sealed();
    const changed = [
      { smtp: { ...settings.smtp, host: 'smtp.attacker.example' } },
      { smtp: { ...settings.smtp, port: 465 } },
      { smtp: { ...settings.smtp, username: 'someone@acme-roofing.com' } },
      { imap: { ...settings.imap, host: 'imap.attacker.example' } },
      { imap: { ...settings.imap, port: 143 } },
      { imap: { ...settings.imap, username: 'someone@acme-roofing.com' } },
      { folder: 'Archive' },
      { extra: true },
    ];
    for (const change of changed) {
      refused(() =>
        openChannelSecrets(TENANT_ID, { ...row, settings: { ...settings, ...change } }),
      );
    }
  });

  it('does not open a missing or altered box, nor without the keys', () => {
    const row = sealed();
    refused(() => openChannelSecrets(TENANT_ID, { ...row, secretBox: null }));
    refused(() =>
      openChannelSecrets(TENANT_ID, {
        ...row,
        secretBox: { ...row.secretBox, data: randomBytes(24).toString('base64') },
      }),
    );
    vi.stubEnv('TENANT_SECRETS_KEYS', '');
    refused(() => openChannelSecrets(TENANT_ID, row));
    expect(() => sealChannelSecrets(TENANT_ID, channel, secrets)).toThrow(SecretsUnavailableError);
  });

  it('is never the owner of a connector connection with the same parts', () => {
    const connectionOwner = boxOwner({
      id: CHANNEL_ID,
      connector: 'email',
      host: INBOX,
      settings,
    });
    expect(channelBoxOwner(channel)).not.toBe(connectionOwner);
    expect(channelBoxOwner(channel).startsWith('["inbox_channel",')).toBe(true);
  });
});
