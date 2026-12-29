// The egress adapter: the file fake (placeholders kept, no secret value, answers from
// responses.json, default 200 {}, refuses what check refuses), the test seam and the start-up
// check of EGRESS_BLOCKED_HOSTS.
import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { EgressError } from '@erp/egress';
import { createTestEgress } from '@erp/egress/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { assertEgressConfig, egress, readFakeEgress } from '../../src/adapters/index.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const SECRET = 'planted-secret-9b1c';
const saved = { ...process.env };
let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'egress-'));
  process.env.FAKE_EGRESS_DIR = dir;
});
afterEach(() => {
  for (const name of ['FAKE_EGRESS_DIR', 'EGRESS_BLOCKED_HOSTS', 'APP_ENV', 'APP_DOMAIN']) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
  setEgressForTests(null);
});

async function codeOf(work: Promise<unknown>): Promise<string> {
  try {
    await work;
    return 'none';
  } catch (error) {
    if (error instanceof EgressError) return error.code;
    throw error;
  }
}

const policy = { hosts: ['hooks.slack.com'], ports: [443] };

describe('egress fake', () => {
  it('writes the request with placeholders and no secret value, and answers 200 {} by default', async () => {
    const res = await egress().request(
      {
        method: 'POST',
        url: 'https://hooks.slack.com/services/{{secret:webhookTail}}',
        headers: { 'Content-Type': 'application/json', authorization: 'Bearer {{secret:token}}' },
        body: '{"text":"hi"}',
        secrets: { webhookTail: SECRET, token: `${SECRET}-2` },
      },
      policy,
    );
    expect(res.status).toBe(200);
    expect(new TextDecoder().decode(res.body)).toBe('{}');
    expect(res.call).toEqual({
      method: 'POST',
      host: 'hooks.slack.com',
      path: '/services/{{secret:webhookTail}}',
    });
    const calls = await readFakeEgress();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.request).toEqual({
      method: 'POST',
      url: 'https://hooks.slack.com/services/{{secret:webhookTail}}',
      headers: { 'content-type': 'application/json', authorization: 'Bearer {{secret:token}}' },
      body: '{"text":"hi"}',
      secretNames: ['token', 'webhookTail'],
    });
    expect(calls[0]?.policy).toEqual(policy);
    for (const name of await readdir(dir)) {
      expect(await readFile(join(dir, name), 'utf8')).not.toContain(SECRET);
    }
  });

  it('redacts a secret value a request carries outside a placeholder', async () => {
    await egress().request(
      {
        method: 'POST',
        url: 'https://hooks.slack.com/x',
        body: `{"leak":"${SECRET}"}`,
        secrets: { s: SECRET },
      },
      policy,
    );
    const [call] = await readFakeEgress();
    expect(call?.request.body).toBe('{"leak":"[secret]"}');
  });

  it('records every header the request sends, also one named __proto__', async () => {
    await egress().request(
      {
        method: 'GET',
        url: 'https://hooks.slack.com/x',
        headers: JSON.parse('{"__proto__":"a","x-b":"c"}') as Record<string, string>,
      },
      policy,
    );
    const [call] = await readFakeEgress();
    expect(call?.request.headers).toEqual(JSON.parse('{"__proto__":"a","x-b":"c"}'));
    expect(Object.keys(call?.request.headers ?? {})).toEqual(['__proto__', 'x-b']);
  });

  it('answers from responses.json by host and path, then by host', async () => {
    await writeFile(
      join(dir, 'responses.json'),
      JSON.stringify({
        'api.example.com/v1/orders': { status: 201, body: { id: 'o-1' } },
        'api.example.com': { status: 404, headers: { 'X-A': 'b' }, body: 'missing' },
      }),
    );
    const p = { hosts: ['api.example.com'] };
    const a = await egress().request(
      { method: 'POST', url: 'https://api.example.com/v1/orders?x=1' },
      p,
    );
    expect(a.status).toBe(201);
    expect(JSON.parse(new TextDecoder().decode(a.body))).toEqual({ id: 'o-1' });
    expect(a.headers['content-type']).toBe('application/json');
    const b = await egress().request({ method: 'GET', url: 'https://api.example.com/v1/other' }, p);
    expect(b.status).toBe(404);
    expect(b.headers).toEqual({ 'x-a': 'b' });
    expect(new TextDecoder().decode(b.body)).toBe('missing');
    expect(await readFakeEgress()).toHaveLength(2);
  });

  it('refuses what check refuses, and writes nothing for it', async () => {
    const e = egress();
    const cases: [string, string, Record<string, string>?][] = [
      ['http://hooks.slack.com/x', 'scheme'],
      ['https://u:p@hooks.slack.com/x', 'credentials_in_url'],
      ['https://127.0.0.1/x', 'ip_literal'],
      ['https://hooks.slack.com:8443/x', 'port'],
      ['https://evil.example.com/x', 'host_not_allowed'],
      ['https://{{secret:h}}.slack.com/x', 'host_not_allowed'],
      ['https://hooks.slack.com/{{secret:missing}}', 'secret_unknown'],
      ['https://hooks.slack.com/x', 'header_not_allowed', { host: 'evil' }],
    ];
    for (const [url, code, headers] of cases) {
      expect(e.check(url, policy).ok === false || code !== 'scheme').toBe(true);
      expect(await codeOf(e.request({ method: 'GET', url, headers }, policy)), url).toBe(code);
    }
    process.env.APP_DOMAIN = 'erp.test';
    expect(
      await codeOf(
        egress().request(
          { method: 'GET', url: 'https://acme.erp.test/x' },
          { hosts: ['*.erp.test'] },
        ),
      ),
    ).toBe('self_host');
    expect(await readFakeEgress()).toEqual([]);
  });

  it('reads nothing from a folder that does not exist', async () => {
    expect(await readFakeEgress(join(dir, 'none'))).toEqual([]);
  });
});

describe('egress seam and start-up check', () => {
  it('setEgressForTests wins over the fake and the environment, null removes it', async () => {
    const gate = createTestEgress({ resolve: {} });
    setEgressForTests(gate);
    expect(egress()).toBe(gate);
    delete process.env.FAKE_EGRESS_DIR;
    expect(egress()).toBe(gate);
    setEgressForTests(null);
    expect(egress()).not.toBe(gate);
  });

  it('setEgressForTests is refused outside APP_ENV=test', () => {
    process.env.APP_ENV = 'production';
    expect(() => setEgressForTests(createTestEgress({ resolve: {} }))).toThrow(/APP_ENV=test/);
  });

  it('assertEgressConfig throws on an invalid EGRESS_BLOCKED_HOSTS without the fake, not with it', () => {
    process.env.EGRESS_BLOCKED_HOSTS = 'http://x';
    expect(() => assertEgressConfig()).not.toThrow();
    delete process.env.FAKE_EGRESS_DIR;
    expect(() => assertEgressConfig()).toThrow(/EGRESS_BLOCKED_HOSTS/);
    process.env.EGRESS_BLOCKED_HOSTS = 'blocked.example.com, *.bad.example';
    expect(() => assertEgressConfig()).not.toThrow();
    expect(egress().check('https://blocked.example.com/', { hosts: ['*.example.com'] })).toEqual({
      ok: false,
      code: 'host_blocked',
    });
  });
});
