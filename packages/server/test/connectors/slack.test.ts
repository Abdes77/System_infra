// The slack connector through the real gate: hooks.slack.com on port 443 reaches the local test
// server through `connect`; the webhook path is injected by the gate as `webhookTail` and the
// call record keeps the placeholder.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ConnectorInputError,
  connectorText,
  getConnector,
  policyFor,
  slack,
} from '../../src/connectors/index.ts';
import { type Harness, startHarness } from './support.ts';

const HOST = 'hooks.slack.com';
const WEBHOOK = '/services/T0PLANTED/B0SECRET/xyzPlantedSecret123';
let h: Harness;

beforeAll(async () => {
  h = await startHarness([HOST], () => ({ status: 200, body: 'ok' }));
});
afterAll(async () => {
  await h.server.close();
});
beforeEach(() => {
  h.server.requests.length = 0;
});

describe('slack connector', () => {
  it('is registered with its fixed host and feature key', () => {
    expect(getConnector('slack')).toBe(slack);
    expect(slack.feature).toBe('connectors.slack');
    expect(slack.hosts).toEqual({ fixed: [HOST] });
    expect(policyFor(slack, {})).toEqual({ hosts: [HOST], ports: [443] });
  });

  it('posts a message with the webhook path injected by the gate', async () => {
    const op = slack.operations[0];
    const req = op?.build({ host: HOST, settings: {} }, { text: 'Hello, world.' });
    expect(req?.url).toBe('https://hooks.slack.com/services/{{secret:webhookTail}}');
    expect(JSON.stringify(req)).not.toContain('T0PLANTED');

    const res = await h.run(
      slack,
      {},
      'post_message',
      { text: 'Hello, world.' },
      {
        webhookPath: WEBHOOK,
      },
    );
    expect(res.status).toBe(200);
    const got = h.server.requests[0];
    expect(got?.method).toBe('POST');
    expect(got?.path).toBe(WEBHOOK);
    expect(got?.headers.host).toBe(HOST);
    expect(got?.headers['content-type']).toBe('application/json');
    expect(JSON.parse(got?.body ?? '')).toEqual({ text: 'Hello, world.' });
    expect(res.call).toEqual({
      method: 'POST',
      host: HOST,
      path: '/services/{{secret:webhookTail}}',
    });
    expect(op?.read(res)).toEqual({});
  });

  it('derives webhookTail and refuses a path outside /services/', () => {
    expect(slack.deriveSecrets?.({ webhookPath: WEBHOOK })).toEqual({
      webhookTail: 'T0PLANTED/B0SECRET/xyzPlantedSecret123',
    });
    expect(slack.deriveSecrets?.({})).toEqual({});
    for (const bad of [
      '/hooks/T/B/x',
      'services/T/B/x',
      '/services/',
      '/services/../x',
      '/services/T//x',
      '/services/T/B/x?y=1',
    ]) {
      expect(() => slack.deriveSecrets?.({ webhookPath: bad })).toThrow(ConnectorInputError);
    }
  });

  it('refuses an empty or missing text', () => {
    const op = slack.operations[0];
    for (const input of [{}, { text: '' }, { text: '  ' }, { text: 5 }]) {
      expect(() => op?.build({ host: HOST, settings: {} }, input)).toThrow(ConnectorInputError);
    }
  });

  it('tests with the catalog text slack.testMessage', async () => {
    const test = slack.test;
    expect(test?.input).toEqual({ text: connectorText('slack.testMessage') });
    if (!test) return;
    const res = await h.run(slack, {}, test.operation, test.input, { webhookPath: WEBHOOK });
    expect(JSON.parse(h.server.requests[0]?.body ?? '')).toEqual({
      text: connectorText('slack.testMessage'),
    });
    expect(test.ok?.(res.status)).toBe(true);
    expect(test.ok?.(404)).toBe(false);
    expect(() => connectorText('slack.nope')).toThrow();
  });
});
