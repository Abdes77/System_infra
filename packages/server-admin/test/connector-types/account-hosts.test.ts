// The staff half of case H18 (`packages/server/test/connectors/account-cases.ts`): the staff list
// shows a connector with account hosts as `{ fixed }`, by the one function `connections.types` uses.

import { closeConnections } from '@erp/db/testing';
import { connectorTypes } from '@erp/server/connectors/registry';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { defineConnector } from '../../../server/src/connectors/index.ts';
import { staffConnectorTypes } from '../../../server/test/connectors/account-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const SITE = 'timpvhs02-staff.example.test';
const labelKey = 'connectors:x.y';
const common = {
  feature: 'connectors.http' as const,
  nameKey: labelKey,
  secrets: [],
  operations: [],
};

describe('connectorTypes.list with account hosts', () => {
  it('H18: the closed list, or * and the ending, then the sign-in hosts, each once', async () => {
    defineConnector({
      ...common,
      key: 'timpvhs02_staff_region',
      hosts: {
        account: {
          setting: 'region',
          choices: {
            eu: { api: `eu.${SITE}`, oauth: `accounts.${SITE}` },
            us: { api: `us.${SITE}`, oauth: `accounts.${SITE}` },
          },
        },
      },
      settings: [
        { name: 'region', type: 'choice', labelKey, required: true, options: ['eu', 'us'] },
      ],
    });
    defineConnector({
      ...common,
      key: 'timpvhs02_staff_name',
      hosts: {
        account: {
          setting: 'account',
          label: { pattern: '[a-z]{1,20}', suffix: `.${SITE}`, oauth: `oauth.${SITE}` },
        },
      },
      settings: [{ name: 'account', type: 'text', labelKey, required: true }],
    });
    const types = await staffConnectorTypes();
    const hosts = (key: string) => types.find((type) => type.key === key)?.hosts;
    expect(hosts('timpvhs02_staff_region')).toEqual({
      fixed: [`eu.${SITE}`, `us.${SITE}`, `accounts.${SITE}`],
    });
    expect(hosts('timpvhs02_staff_name')).toEqual({ fixed: [`*.${SITE}`, `oauth.${SITE}`] });
    // The other two forms are shown as before.
    expect(hosts('http')).toEqual({ fromSetting: 'baseUrl' });
    expect(hosts('slack')).toEqual({ fixed: ['hooks.slack.com'] });
    expect(types).toHaveLength(connectorTypes().length);
  });
});
