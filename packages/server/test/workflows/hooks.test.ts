// Incoming calls (docs/design/part-08.md 2.39, 4.5; step T08ES10). First the signature scheme,
// ported with its cases from the owner's repository (THIRD_PARTY.md); then the endpoints of
// `src/workflows/hooks.ts` and the route `POST /api/hooks/:hookId`: a signed call answers 202 and
// starts a run with the declared inputs that fit their type; every refusal (unknown, removed or
// another tenant's hook, an unpublished, disabled or non-webhook workflow, a feature off, a missing,
// junk, foreign or old signature, a body that is not a JSON object, a host without a tenant, a
// replay) answers the same bytes as an unknown path; a body over 64 kB is 413; the 121st call of a
// minute is 429; a replay with the header's parts re-formatted is still a replay; a session cookie
// changes nothing.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { testApp } from '../../src/testing.ts';
import {
  generateSigningSecret,
  SIGNATURE_HEADER,
  secretHint,
  signWebhookBody,
  verifyWebhookSignature,
} from '../../src/workflows/hook-signature.ts';
import { createHook, listHooks, removeHook, rotateHook } from '../../src/workflows/hooks.ts';
import { setHookRuntime } from '../../src/workflows/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, ROLE_IDS, type Workspace } from '../procedures/support.ts';

describe('webhook signatures', () => {
  const secret = 'whsec_test_secret_0123456789abcdef';
  const now = new Date('2026-11-12T15:00:00Z');

  it('verifies its own signature over the raw body', () => {
    const body = '{"type":"lead.qualified"}';
    const header = signWebhookBody(secret, body, now);
    expect(header).toMatch(/^t=1794495600,v1=[0-9a-f]{64}$/);
    expect(verifyWebhookSignature(secret, header, body, now)).toEqual({
      ok: true,
      timestamp: 1794495600,
      digest: header.slice('t=1794495600,v1='.length),
    });
  });

  it('refuses a changed body, another secret, a replay after five minutes and junk', () => {
    const body = '{"type":"lead.qualified"}';
    const header = signWebhookBody(secret, body, now);
    expect(verifyWebhookSignature(secret, header, `${body} `, now)).toEqual({
      ok: false,
      reason: 'mismatch',
    });
    expect(verifyWebhookSignature(`${secret}x`, header, body, now)).toEqual({
      ok: false,
      reason: 'mismatch',
    });
    const later = new Date(now.getTime() + 301_000);
    expect(verifyWebhookSignature(secret, header, body, later)).toEqual({
      ok: false,
      reason: 'expired',
    });
    // The timestamp is signed: moving it forward breaks the signature.
    const moved = header.replace(/^t=\d+/, `t=${Math.floor(later.getTime() / 1000)}`);
    expect(verifyWebhookSignature(secret, moved, body, later)).toEqual({
      ok: false,
      reason: 'mismatch',
    });
    expect(verifyWebhookSignature(secret, null, body, now)).toEqual({
      ok: false,
      reason: 'malformed',
    });
    expect(verifyWebhookSignature(secret, 'v1=abc', body, now)).toEqual({
      ok: false,
      reason: 'malformed',
    });
  });

  it('shows only the end of a secret', () => {
    expect(secretHint(secret)).toBe('whsec_…cdef');
  });
});

describe('webhook signatures, as adapted', () => {
  const now = new Date('2026-11-12T15:00:00Z');
  const body = '{"a":1}';

  it('names the header x-erp-signature and makes whsec_ secrets of 32 random bytes', () => {
    expect(SIGNATURE_HEADER).toBe('x-erp-signature');
    const a = generateSigningSecret();
    expect(a).toMatch(/^whsec_[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(a.slice('whsec_'.length), 'base64url')).toHaveLength(32);
    expect(generateSigningSecret()).not.toBe(a);
  });

  it('returns the v1 digest that matched, and refuses a header over the length cap', () => {
    const secret = generateSigningSecret();
    const header = signWebhookBody(secret, body, now);
    const digest = header.split('v1=')[1] as string;
    // A rotating sender signs with two secrets: the digest is the one that matched.
    const both = `${header},v1=${signWebhookBody('whsec_other', body, now).split('v1=')[1]}`;
    expect(verifyWebhookSignature(secret, both, body, now)).toMatchObject({ ok: true, digest });
    // Parts re-formatted (order, spaces, an unknown part) give the same digest.
    const t = header.slice(2, header.indexOf(','));
    const reformatted = ` v1=${digest} , x=1,t=${t} `;
    expect(verifyWebhookSignature(secret, reformatted, body, now)).toMatchObject({
      ok: true,
      digest,
    });
    expect(verifyWebhookSignature(secret, `${header},${'x'.repeat(2000)}`, body, now)).toEqual({
      ok: false,
      reason: 'malformed',
    });
    // Strict parts: an upper-case digest, a second `=` or a signed time with a sign are junk.
    for (const junk of [
      header.toUpperCase(),
      `t=${t},v1=${digest}=`,
      `t=+${t},v1=${digest}`,
      `t=${t}`,
    ]) {
      expect(verifyWebhookSignature(secret, junk, body, now)).toEqual({
        ok: false,
        reason: 'malformed',
      });
    }
  });
});

const BOT = ROLE_IDS.sales;
const W = {
  main: newId(),
  burst: newId(),
  off: newId(),
  button: newId(),
};
const step = (id: string) => ({ id, type: 'condition', when: { formula: '1 = 1' } });
const INPUTS = [
  { name: 'title', type: 'text' },
  { name: 'amount', type: 'number' },
  { name: 'urgent', type: 'boolean' },
  { name: 'due', type: 'date' },
  { name: 'note', type: 'text' },
  { name: 'since', type: 'date' },
];
function workflow(key: keyof typeof W, extra: Record<string, unknown> = {}): ConfigObject {
  const start = newId();
  return {
    id: W[key],
    kind: 'workflow',
    key: `x_wf_hook_${key}`,
    rev: 1,
    body: {
      name: { en: `Incoming ${key}` },
      enabled: true,
      start,
      trigger: { kind: 'webhook', inputs: INPUTS },
      runAs: { kind: 'role', roleId: BOT },
      steps: [step(start)],
      ...extra,
    },
  } as ConfigObject;
}

const app = testApp();
const seedActor = { userId: null, staffId: null, requestId: 'hooks-test-seed' };
/** Who may have a secret is asked by the procedures (hook-rights.test.ts), not here. */
const anyone = async () => {};
const REQUEST_ID = 'hooks-test-request';
let ws: Workspace;
/** The endpoints made in `beforeAll`, with their secrets. */
const hooks: Record<string, { id: string; secret: string }> = {};

beforeAll(async () => {
  ws = await crmWorkspace('standard', [
    workflow('main'),
    workflow('burst'),
    workflow('off', { enabled: false }),
    workflow('button', { trigger: { kind: 'button' } }),
  ]);
  await overrideFeatures(ws.tenantId, { 'workflows.core': true, 'workflows.incoming': true });
  setHookRuntime(runtimeReader());
  const made = async (name: string, workflowId: string) => {
    const hook = await createHook(ws.db, seedActor, { id: newId(), workflowId }, anyone);
    hooks[name] = { id: hook.id, secret: hook.secret };
  };
  await made('main', W.main);
  await made('burst', W.burst);
  await made('off', W.off);
  await made('button', W.button);
  await made('unpublished', newId());
  await made('removed', W.main);
  await removeHook(ws.db, seedActor, hooks.removed?.id as string);
}, 120_000);

afterAll(() => {
  setHookRuntime(null);
});

const hookOf = (name: string): { id: string; secret: string } => {
  const hook = hooks[name];
  if (!hook) throw new Error(`no hook ${name}`);
  return hook;
};

interface Sent {
  host?: string;
  hookId: string;
  body: string | Uint8Array;
  signature?: string | null;
  cookie?: string;
}
function send(s: Sent): Promise<Response> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-request-id': REQUEST_ID,
  };
  if (s.signature) headers[SIGNATURE_HEADER] = s.signature;
  if (s.cookie) headers.cookie = s.cookie;
  return app.fetch(
    new Request(`https://${s.host ?? ws.host}/api/hooks/${s.hookId}`, {
      method: 'POST',
      headers,
      body: s.body,
    }),
  );
}
/** A call of the endpoint `name` signed with its secret (or `secret`) at `at`. */
function signed(name: string, body: string, o: { secret?: string; at?: Date } = {}): Sent {
  const hook = hookOf(name);
  const signature = signWebhookBody(o.secret ?? hook.secret, body, o.at ?? new Date());
  return { hookId: hook.id, body, signature };
}

/** The status, the body's bytes and every header of an answer, for a byte-wise comparison. */
async function seen(res: Response): Promise<{ status: number; body: string; headers: string[] }> {
  const headers = [...res.headers.entries()].map(([k, v]) => `${k}: ${v}`).sort();
  return { status: res.status, body: await res.text(), headers };
}

const runsOf = (workflowId: string) =>
  ws.db.read((tx) =>
    tx.query<{
      id: string;
      trigger_kind: string;
      trigger_key: string;
      started_by: string | null;
      input: unknown;
    }>(
      `select id::text as id, trigger_kind, trigger_key, started_by::text as started_by, input
         from tenant.workflow_runs where tenant_id = $1::uuid and workflow_id = $2::uuid
        order by started_at, id`,
      [tx.tenantId, workflowId],
    ),
  );
const allRuns = () =>
  ws.db.read(async (tx) => {
    const [r] = await tx.query<{ n: number }>(
      'select count(*)::int as n from tenant.workflow_runs where tenant_id = $1::uuid',
      [tx.tenantId],
    );
    return Number(r?.n ?? 0);
  });
const receiptsOf = (hookId: string) =>
  ws.db.read((tx) =>
    tx.query<{ digest: string; run_id: string | null }>(
      `select digest, run_id::text as run_id from tenant.workflow_hook_receipts
        where tenant_id = $1::uuid and hook_id = $2::uuid order by received_at, digest`,
      [tx.tenantId, hookId],
    ),
  );

describe('the endpoints', () => {
  it('keeps the secret in a box only, lists without it, rotates and removes', async () => {
    const hook = hookOf('main');
    const rows = await ws.db.read((tx) =>
      tx.query<{ secret_box: unknown }>(
        'select secret_box from tenant.workflow_hooks where tenant_id = $1::uuid and id = $2::uuid',
        [tx.tenantId, hook.id],
      ),
    );
    expect(JSON.stringify(rows)).not.toContain(hook.secret);
    expect(rows[0]?.secret_box).toMatchObject({ v: 1 });
    const listed = await listHooks(ws.db, { workflowId: W.main });
    expect(listed.map((h) => h.id).sort()).toEqual([hook.id, hookOf('removed').id].sort());
    expect(JSON.stringify(listed)).not.toContain('whsec_');
    expect(listed.find((h) => h.id === hookOf('removed').id)?.disabledAt).not.toBeNull();
    const audit = await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const rows = await c.query(
        `select action, detail from tenant.audit_log
          where tenant_id = $1::uuid and action like 'workflow.hook.%'`,
        [ws.tenantId],
      );
      await c.query('commit');
      return rows;
    });
    expect(audit.map((a) => a.action)).toContain('workflow.hook.create');
    expect(audit.map((a) => a.action)).toContain('workflow.hook.remove');
    expect(JSON.stringify(audit)).not.toContain('whsec_');
    await expect(
      createHook(ws.db, seedActor, { id: hook.id, workflowId: W.main }, anyone),
    ).rejects.toMatchObject({
      issues: [{ path: 'id', code: 'id_taken' }],
    });
    await expect(
      rotateHook(ws.db, seedActor, { ...hookOf('removed'), workflowId: W.main }, anyone),
    ).rejects.toThrow();
    await expect(removeHook(ws.db, seedActor, hookOf('removed').id)).rejects.toThrow();
  });

  it('a rotated secret is the only one accepted', async () => {
    const made = await createHook(ws.db, seedActor, { id: newId(), workflowId: W.main }, anyone);
    hooks.rotating = { id: made.id, secret: made.secret };
    const rotated = await rotateHook(ws.db, seedActor, made, anyone);
    expect(rotated.secret).not.toBe(made.secret);
    const old = await send(signed('rotating', '{"title":"old"}'));
    expect(old.status).toBe(404);
    hooks.rotating = { id: made.id, secret: rotated.secret };
    const fresh = await send(signed('rotating', '{"title":"new"}'));
    expect(fresh.status).toBe(202);
  });
});

describe('POST /api/hooks/:hookId', () => {
  it('answers 202 { runId } and starts the run with the declared inputs of their type', async () => {
    const body = JSON.stringify({
      title: 'Hello',
      amount: 12.5,
      urgent: true,
      due: '2026-12-10',
      note: 5,
      since: '2026-02-30',
      extra: 'not declared',
      nested: { title: 'not at the top' },
    });
    const call = signed('main', body);
    const res = await send(call);
    expect(res.status, await res.clone().text()).toBe(202);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('set-cookie')).toBeNull();
    const { runId } = (await res.json()) as { runId: string };
    const digest = (call.signature as string).split('v1=')[1] as string;
    const run = (await runsOf(W.main)).find((r) => r.id === runId);
    expect(run).toEqual({
      id: runId,
      trigger_kind: 'webhook',
      trigger_key: `hook:${digest}`,
      started_by: null,
      input: { title: 'Hello', amount: 12.5, urgent: true, due: '2026-12-10' },
    });
    expect(await receiptsOf(hookOf('main').id)).toContainEqual({ digest, run_id: runId });
  });

  it('accepts a body of exactly 64 kB and answers 413 one byte over', async () => {
    /** A JSON object of exactly `size` bytes, its padding in the member `name`. */
    const pad = (size: number, name = 'extra') => {
      const head = `{"title":"big","${name}":"`;
      const tail = '"}';
      return `${head}${'a'.repeat(size - head.length - tail.length)}${tail}`;
    };
    const full = pad(65_536);
    expect(Buffer.byteLength(full)).toBe(65_536);
    const accepted = await send(signed('main', full));
    expect(accepted.status).toBe(202);
    const { runId } = (await accepted.json()) as { runId: string };
    expect((await runsOf(W.main)).find((r) => r.id === runId)?.input).toEqual({ title: 'big' });
    const before = await allRuns();
    const over = await send(signed('main', pad(65_537)));
    expect(over.status).toBe(413);
    // Also for a hook that does not exist: the size is checked first.
    expect(
      (await send({ hookId: newId(), body: pad(200_000), signature: 't=1,v1=0' })).status,
    ).toBe(413);
    // A declared input that fills the body would not fit the run's input (PostgreSQL writes
    // `jsonb` with spaces): too large as well, and nothing is started.
    const kept = await send(signed('main', pad(65_536, 'note')));
    expect(kept.status).toBe(413);
    expect(await allRuns()).toBe(before);
  });

  it('drops text PostgreSQL cannot store, and a number the column cannot hold is 413', async () => {
    // A NUL character or half of a surrogate pair is no text `jsonb` stores: the input is
    // dropped as not of its type, and the call is still accepted (never a failed statement).
    const body = '{"title":"a\\u0000b","note":"x\\ud800y","amount":3}';
    const res = await send(signed('main', body));
    expect(res.status, await res.clone().text()).toBe(202);
    const { runId } = (await res.json()) as { runId: string };
    expect((await runsOf(W.main)).find((r) => r.id === runId)?.input).toEqual({ amount: 3 });
    // `1e300` is six bytes in the body and 301 digits in PostgreSQL's `jsonb` text: the column's
    // size check refuses it, which is the same 413 as a body too large, and nothing is started.
    const before = await allRuns();
    const big = `{"note":"${'a'.repeat(65_400)}","amount":1e300}`;
    expect(Buffer.byteLength(big)).toBeLessThanOrEqual(65_536);
    expect((await send(signed('main', big))).status).toBe(413);
    expect(await allRuns()).toBe(before);
  });

  it('answers every refusal with the same 404, byte for byte, and starts nothing', async () => {
    const reference = await seen(
      await app.fetch(
        new Request(`https://${ws.host}/api/nothing-here`, {
          method: 'POST',
          headers: { 'x-request-id': REQUEST_ID },
        }),
      ),
    );
    expect(reference.status).toBe(404);
    const before = await allRuns();
    const body = '{"title":"refused"}';
    const main = hookOf('main');
    // The signed times are taken when each call is made, never once for the list: on a loaded
    // machine the calls before them take seconds, which would bring a time "301 seconds ahead"
    // back into the 300-second window (T08ES15). Whole seconds, as the header carries them: the
    // time ahead is 302 seconds past the start of this second, so it is more than 300 seconds
    // ahead of the server's clock even when that clock reaches the next second first.
    const second = () => Math.floor(Date.now() / 1000) * 1000;
    const tenantDomain = ws.host.slice(ws.host.indexOf('.') + 1);
    const causes: [string, () => Promise<Response>][] = [
      ['an unknown hook id', () => send({ ...signed('main', body), hookId: newId() })],
      ['a hook id that is no id', () => send({ ...signed('main', body), hookId: 'not-an-id' })],
      ['a removed hook', () => send(signed('removed', body))],
      ['a disabled workflow', () => send(signed('off', body))],
      ['a workflow without a webhook trigger', () => send(signed('button', body))],
      ['a workflow that is not published', () => send(signed('unpublished', body))],
      ['no signature', () => send({ ...signed('main', body), signature: null })],
      ['a junk signature', () => send({ ...signed('main', body), signature: 'v1=abc' })],
      ['another secret', () => send(signed('main', body, { secret: generateSigningSecret() }))],
      [
        'another hook’s secret',
        () => send(signed('main', body, { secret: hookOf('burst').secret })),
      ],
      ['a changed body', () => send({ ...signed('main', body), body: '{"title":"changed"}' })],
      [
        'a call 301 seconds old',
        () => send(signed('main', body, { at: new Date(second() - 301_000) })),
      ],
      [
        'a call 301 seconds ahead',
        () => send(signed('main', body, { at: new Date(second() + 302_000) })),
      ],
      ['a JSON array', () => send(signed('main', '[{"title":"x"}]'))],
      ['a JSON string', () => send(signed('main', '"title"'))],
      ['a body that is no JSON', () => send(signed('main', '{"title":'))],
      ['an empty body', () => send(signed('main', ''))],
      [
        'bytes that are not UTF-8',
        () =>
          send({
            hookId: main.id,
            body: new Uint8Array([0x7b, 0xff, 0x7d]),
            signature: signWebhookBody(main.secret, '{�}', new Date()),
          }),
      ],
      ['the app host', () => send({ ...signed('main', body), host: `app.erp.test` })],
      [
        'a host of no tenant',
        () => send({ ...signed('main', body), host: `nobody-${Date.now()}.${tenantDomain}` }),
      ],
    ];
    for (const [cause, call] of causes) {
      expect(await seen(await call()), cause).toEqual(reference);
    }
    // The keys of the feature: without `workflows.incoming`, the endpoint does not exist.
    await overrideFeatures(ws.tenantId, { 'workflows.incoming': false });
    setHookRuntime(runtimeReader());
    try {
      expect(await seen(await send(signed('main', body))), 'feature off').toEqual(reference);
    } finally {
      await overrideFeatures(ws.tenantId, { 'workflows.incoming': true });
      setHookRuntime(runtimeReader());
    }
    expect(await allRuns()).toBe(before);
    // A call that passes every check is still accepted: the refusals were the checks'.
    expect((await send(signed('main', body))).status).toBe(202);
  });

  it('a replay starts no second run, also with the header re-formatted', async () => {
    const call = signed('main', '{"title":"once"}');
    const first = await send(call);
    expect(first.status).toBe(202);
    const runs = (await runsOf(W.main)).length;
    const again = await seen(await send(call));
    expect(again.status).toBe(404);
    const [t, v1] = (call.signature as string).split(',') as [string, string];
    for (const signature of [
      `${v1},${t}`,
      ` ${t} , ${v1} `,
      `${t},${v1},x=1`,
      `${t},${v1},${v1}`,
    ]) {
      expect(await seen(await send({ ...call, signature })), signature).toEqual(again);
    }
    expect((await runsOf(W.main)).length).toBe(runs);
  });

  it('answers 429 at the 121st call of a minute', async () => {
    const calls = Array.from({ length: 120 }, (_, i) => signed('burst', JSON.stringify({ n: i })));
    const answers = await Promise.all(calls.map((c) => send(c)));
    expect(answers.map((a) => a.status)).toEqual(Array(120).fill(202));
    const runs = (await runsOf(W.burst)).length;
    expect(runs).toBe(120);
    const over = await send(signed('burst', '{"n":120}'));
    expect(over.status).toBe(429);
    expect((await runsOf(W.burst)).length).toBe(runs);
    // Another endpoint of the tenant has its own count.
    expect((await send(signed('main', '{"title":"other"}'))).status).toBe(202);
  }, 50_000);

  it('reads no session: a session cookie changes nothing', async () => {
    const cookie = ws.members.admin.session.cookie;
    const ok = await send({ ...signed('main', '{"title":"cookie"}'), cookie });
    expect(ok.status).toBe(202);
    expect(ok.headers.get('set-cookie')).toBeNull();
    const refusedWith = await seen(
      await send({ ...signed('main', '{"title":"x"}', { secret: 'whsec_no' }), cookie }),
    );
    const refusedWithout = await seen(
      await send(signed('main', '{"title":"x"}', { secret: 'whsec_no' })),
    );
    expect(refusedWith).toEqual(refusedWithout);
    expect(refusedWith.status).toBe(404);
    // The run is no person's.
    const { runId } = (await ok.json()) as { runId: string };
    expect((await runsOf(W.main)).find((r) => r.id === runId)?.started_by).toBeNull();
  });
});
