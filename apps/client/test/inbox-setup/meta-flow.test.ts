// The two calls that add a Meta channel (TUI18S06), counted: a half-finished attempt never leaves
// a second connection behind.
import { describe, expect, it } from 'vitest';
import {
  type MetaCalls,
  type MetaKind,
  type MetaValues,
  metaFlow,
  NO_VALUES,
  newKey,
} from '../../src/views/settings/inbox-setup/meta/meta-flow';

const TOKEN = 'fixture-token-value';
const coded = (code?: string, ...codes: string[]) =>
  Object.assign(new Error('refused'), {
    ...(code ? { code } : {}),
    data: { issues: codes.map((c) => ({ code: c })) },
  });

function world() {
  const calls: { name: string; input?: unknown }[] = [];
  const connections = new Map<string, { id: string; name: string; version: number }>();
  const channels: { kind: string; externalId: string; connectionId: string }[] = [];
  /** The next calls of a name that fail; `after` fails once the change is done. */
  const fail: Record<string, { error: Error; after?: boolean }[]> = {};
  const run = <T>(name: string, input: unknown, work: () => T): Promise<T> => {
    calls.push({ name, input });
    const failure = fail[name]?.shift();
    if (failure && !failure.after) return Promise.reject(failure.error);
    try {
      const result = work();
      return failure ? Promise.reject(failure.error) : Promise.resolve(result);
    } catch (error) {
      return Promise.reject(error);
    }
  };
  const api: MetaCalls = {
    create: (input) =>
      run('create', input, () => {
        if (connections.has(input.id)) throw coded('CONFLICT');
        connections.set(input.id, { id: input.id, name: input.name, version: 1 });
        return { version: 1 };
      }),
    update: (input) =>
      run('update', input, () => {
        const row = connections.get(input.id);
        if (!row) throw coded('NOT_FOUND');
        if (row.version !== input.expectedVersion) throw coded('CONFLICT');
        row.version += 1;
        return { version: row.version };
      }),
    remove: (input) => run('remove', input, () => connections.delete(input.id)),
    connections: () => run('list', undefined, () => ({ items: [...connections.values()] })),
    channels: () => run('channels', undefined, () => ({ items: channels })),
    addChannel: (input) => run('channel', input, () => channels.push(input)),
  };
  let ids = 0;
  const flow = metaFlow(api, () => `id-${++ids}`);
  return {
    flow,
    fail,
    connections,
    channels,
    names: () => calls.map((c) => c.name),
    inputs: (name: string) =>
      calls.filter((c) => c.name === name).map((c) => c.input as Record<string, unknown>),
  };
}

const values = (over: Partial<MetaValues> = {}): MetaValues => ({
  ...NO_VALUES,
  name: ' Shop ',
  phoneNumberId: '111',
  businessAccountId: '222',
  pageId: '333',
  instagramAccountId: '444',
  token: TOKEN,
  ...over,
});

describe('meta flow', () => {
  it('saves the connection, then the channel that names it', async () => {
    const w = world();
    await w.flow.submit('whatsapp', values());
    expect(w.names()).toEqual(['create', 'channel']);
    expect(w.inputs('create')[0]).toEqual({
      id: 'id-1',
      key: expect.stringMatching(/^whatsapp_[a-z0-9]{8}$/),
      name: 'Shop',
      connector: 'whatsapp_cloud',
      settings: { phoneNumberId: '111', businessAccountId: '222' },
      secrets: { accessToken: TOKEN },
    });
    expect(w.inputs('channel')[0]).toEqual({
      kind: 'whatsapp',
      name: 'Shop',
      externalId: '111',
      connectionId: 'id-1',
    });
    await expect(w.flow.cancel()).resolves.toEqual({ left: null });
    expect(w.names()).not.toContain('remove');
  });

  it('keeps nothing when the first call is refused', async () => {
    const w = world();
    w.fail.create = [{ error: coded('VALIDATION', 'connector_off') }];
    await expect(w.flow.submit('whatsapp', values())).rejects.toThrow();
    expect(w.flow.held()).toBeNull();
    await w.flow.cancel();
    expect(w.names()).toEqual(['create']);
  });

  it('replaces a taken key once, by itself', async () => {
    const w = world();
    w.fail.create = [{ error: coded('VALIDATION', 'key_taken') }];
    await w.flow.submit('messenger', values());
    const [first, second] = w.inputs('create');
    expect(w.names()).toEqual(['create', 'create', 'channel']);
    expect(second?.key).not.toBe(first?.key);
    const again = world();
    again.fail.create = [
      { error: coded('VALIDATION', 'key_taken') },
      { error: coded('VALIDATION', 'key_taken') },
    ];
    await expect(again.flow.submit('messenger', values())).rejects.toThrow();
    expect(again.names()).toEqual(['create', 'create']);
  });

  it('updates the one connection when the refused second call is tried again', async () => {
    const w = world();
    w.fail.channel = [{ error: coded('VALIDATION', 'inbox_account_unproven') }];
    await expect(w.flow.submit('whatsapp', values())).rejects.toThrow();
    expect(w.flow.held()).toEqual({ id: 'id-1', name: 'Shop', version: 1, made: true });
    // The token left as it was: none is sent again.
    await w.flow.submit('whatsapp', values({ phoneNumberId: '999', token: '' }));
    expect(w.names()).toEqual(['create', 'channel', 'update', 'channel']);
    expect(w.inputs('update')[0]).toEqual({
      id: 'id-1',
      expectedVersion: 1,
      name: 'Shop',
      settings: { phoneNumberId: '999', businessAccountId: '222' },
    });
    expect(w.connections.size).toBe(1);
    expect(w.channels).toHaveLength(1);
  });

  it('sends a token typed again, and names the version the last update gave', async () => {
    const w = world();
    const refused = { error: coded('VALIDATION', 'inbox_account_unproven') };
    w.fail.channel = [refused, refused];
    await expect(w.flow.submit('messenger', values())).rejects.toThrow();
    await expect(w.flow.submit('messenger', values({ token: 'other-fixture' }))).rejects.toThrow();
    await w.flow.submit('messenger', values());
    expect(w.inputs('update').map((u) => u.expectedVersion)).toEqual([1, 2]);
    expect(w.inputs('update')[0]?.secrets).toEqual({ pageAccessToken: 'other-fixture' });
  });

  it('removes the connection it made when cancelled, once', async () => {
    const w = world();
    w.fail.channel = [{ error: coded('VALIDATION', 'inbox_account_unproven') }];
    await expect(w.flow.submit('whatsapp', values())).rejects.toThrow();
    const both = await Promise.all([w.flow.cancel(), w.flow.cancel()]);
    expect(both).toEqual([{ left: null }, { left: null }]);
    expect(w.inputs('remove')).toEqual([{ id: 'id-1' }]);
    expect(w.connections.size).toBe(0);
  });

  it('waits for the first call on its way before it gives up, and then adds no channel', async () => {
    const w = world();
    const sending = w.flow.submit('whatsapp', values());
    const cancelled = w.flow.cancel();
    const late = w.flow.submit('whatsapp', values());
    await sending;
    await expect(cancelled).resolves.toEqual({ left: null });
    await late;
    expect(w.names()).toEqual(['create', 'remove']);
    expect(w.connections.size).toBe(0);
    expect(w.channels).toHaveLength(0);
  });

  // A call that ran into the gateway's time limit: the client names it by its HTTP status.
  it.each(['GATEWAY_TIMEOUT', 'BAD_GATEWAY', 'SERVICE_UNAVAILABLE', 'INTERNAL_SERVER_ERROR'])(
    'takes %s for a lost answer: no second connection, and none removed under its channel',
    async (code) => {
      const first = world();
      first.fail.create = [{ error: coded(code), after: true }];
      await first.flow.submit('whatsapp', values());
      expect(first.names()).toEqual(['create', 'list', 'channel']);
      expect(first.connections.size).toBe(1);
      const second = world();
      second.fail.channel = [{ error: coded(code), after: true }];
      await second.flow.submit('whatsapp', values());
      await second.flow.cancel();
      expect(second.names()).toEqual(['create', 'channel', 'channels']);
    },
  );

  it('takes any other answer of 500 and above for a lost one', async () => {
    const w = world();
    const error = Object.assign(coded('MALFORMED_ORPC_ERROR_RESPONSE'), { status: 524 });
    w.fail.create = [{ error, after: true }];
    await w.flow.submit('whatsapp', values());
    expect(w.names()).toEqual(['create', 'list', 'channel']);
  });

  it('makes no second connection when the lost first call is done after the list was read', async () => {
    const w = world();
    w.fail.create = [{ error: coded() }];
    await expect(w.flow.submit('whatsapp', values())).rejects.toThrow();
    w.connections.set('id-1', { id: 'id-1', name: 'Shop', version: 1 });
    await w.flow.submit('whatsapp', values({ phoneNumberId: '999' }));
    expect(w.names()).toEqual(['create', 'list', 'create', 'list', 'update', 'channel']);
    expect(w.inputs('create').map((c) => c.id)).toEqual(['id-1', 'id-1']);
    expect(w.inputs('update')[0]).toMatchObject({
      settings: { phoneNumberId: '999', businessAccountId: '222' },
    });
    expect(w.connections.size).toBe(1);
  });

  it('finds the channel of a lost second call on the next try, and adds no other', async () => {
    const w = world();
    w.fail.channel = [{ error: coded(), after: true }];
    w.fail.channels = [{ error: coded() }];
    await expect(w.flow.submit('whatsapp', values())).rejects.toThrow();
    await w.flow.submit('whatsapp', values());
    await w.flow.cancel();
    expect(w.names()).toEqual(['create', 'channel', 'channels', 'channels']);
    expect(w.channels).toHaveLength(1);
  });

  it('names the connection that is left when the removal is refused', async () => {
    const w = world();
    w.fail.channel = [{ error: coded('VALIDATION', 'inbox_account_unproven') }];
    w.fail.remove = [{ error: coded('SERVICE_UNAVAILABLE') }];
    await expect(w.flow.submit('whatsapp', values())).rejects.toThrow();
    await expect(w.flow.cancel()).resolves.toEqual({ left: 'Shop' });
  });

  it('makes a new connection when someone removed the one of the try before', async () => {
    const w = world();
    w.fail.channel = [{ error: coded('VALIDATION', 'inbox_account_unproven') }];
    await expect(w.flow.submit('whatsapp', values())).rejects.toThrow();
    w.connections.clear();
    await expect(w.flow.submit('whatsapp', values())).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(w.flow.held()).toBeNull();
    await w.flow.submit('whatsapp', values());
    expect(w.names()).toEqual(['create', 'channel', 'update', 'create', 'channel']);
    expect(w.connections.size).toBe(1);
  });

  it('names nothing as left when the connection was removed already', async () => {
    const w = world();
    w.fail.channel = [{ error: coded('VALIDATION', 'inbox_account_unproven') }];
    w.fail.remove = [{ error: coded('NOT_FOUND') }];
    await expect(w.flow.submit('whatsapp', values())).rejects.toThrow();
    await expect(w.flow.cancel()).resolves.toEqual({ left: null });
  });

  it('reads the list after a lost answer of the first call: no second connection', async () => {
    const w = world();
    w.fail.create = [{ error: coded(), after: true }];
    await w.flow.submit('whatsapp', values());
    expect(w.names()).toEqual(['create', 'list', 'channel']);
    expect(w.connections.size).toBe(1);
  });

  it('keeps nothing when the list shows that the lost call did nothing', async () => {
    const w = world();
    w.fail.create = [{ error: coded() }];
    await expect(w.flow.submit('whatsapp', values())).rejects.toThrow();
    expect(w.flow.held()).toBeNull();
    expect(w.names()).toEqual(['create', 'list']);
  });

  it('looks the connection up before it decides, when the list could not be read either', async () => {
    const w = world();
    w.fail.create = [{ error: coded(), after: true }];
    w.fail.list = [{ error: coded() }];
    await expect(w.flow.submit('whatsapp', values())).rejects.toThrow();
    expect(w.flow.held()?.version).toBeNull();
    await w.flow.submit('whatsapp', values());
    expect(w.names()).toEqual(['create', 'list', 'list', 'update', 'channel']);
    expect(w.connections.size).toBe(1);
  });

  it('removes a connection whose answer was lost, when cancelled', async () => {
    const w = world();
    w.fail.create = [{ error: coded(), after: true }];
    w.fail.list = [{ error: coded() }];
    await expect(w.flow.submit('whatsapp', values())).rejects.toThrow();
    await w.flow.cancel();
    expect(w.connections.size).toBe(0);
  });

  it('reads the channels after a lost answer of the second call', async () => {
    const w = world();
    w.fail.channel = [{ error: coded(), after: true }];
    await w.flow.submit('whatsapp', values());
    await w.flow.cancel();
    expect(w.names()).toEqual(['create', 'channel', 'channels']);
  });

  it('never removes a connection a channel may name', async () => {
    const w = world();
    w.fail.channel = [{ error: coded(), after: true }];
    w.fail.channels = [{ error: coded() }];
    await expect(w.flow.submit('whatsapp', values())).rejects.toThrow();
    await expect(w.flow.cancel()).resolves.toEqual({ left: null });
    expect(w.names()).not.toContain('remove');
  });

  it('never removes a chosen connection, and changes it for Instagram only', async () => {
    for (const kind of ['messenger', 'instagram'] as MetaKind[]) {
      const w = world();
      w.connections.set('old', { id: 'old', name: 'Page', version: 4 });
      const refused = { error: coded('VALIDATION', 'inbox_account_unproven') };
      w.fail.channel = [refused, refused];
      const row = { id: 'old', name: 'Page', version: 4 };
      const typed = values({ chosen: 'old', token: '' });
      await expect(w.flow.submit(kind, typed, row)).rejects.toThrow();
      await expect(w.flow.submit(kind, typed, row)).rejects.toThrow();
      await w.flow.cancel();
      expect(w.names()).not.toContain('remove');
      expect(w.names()).not.toContain('create');
      expect(w.inputs('update')).toEqual(
        kind === 'messenger'
          ? []
          : [4, 5].map((expectedVersion) => ({
              id: 'old',
              expectedVersion,
              settings: { pageId: '333', instagramAccountId: '444' },
            })),
      );
    }
  });

  it('makes a new connection when a chosen one is left for it, and changes not the chosen', async () => {
    const w = world();
    w.connections.set('old', { id: 'old', name: 'Page', version: 1 });
    w.fail.channel = [{ error: coded('VALIDATION', 'inbox_account_unproven') }];
    const row = { id: 'old', name: 'Page', version: 1 };
    await expect(w.flow.submit('messenger', values({ chosen: 'old' }), row)).rejects.toThrow();
    await w.flow.submit('messenger', values());
    expect(w.names()).toEqual(['channel', 'create', 'channel']);
  });

  it('reads the version again after someone else changed the connection', async () => {
    const w = world();
    w.fail.channel = [{ error: coded('VALIDATION', 'inbox_account_unproven') }];
    await expect(w.flow.submit('whatsapp', values())).rejects.toThrow();
    const row = w.connections.get('id-1');
    if (row) row.version = 7;
    await expect(w.flow.submit('whatsapp', values())).rejects.toThrow();
    await w.flow.submit('whatsapp', values());
    expect(w.inputs('update').map((u) => u.expectedVersion)).toEqual([1, 7]);
  });

  it('sends nothing for an id that is not digits or a missing token', async () => {
    const w = world();
    const typed = values({ phoneNumberId: '1a', businessAccountId: '1'.repeat(31), token: ' ' });
    await expect(w.flow.submit('whatsapp', typed)).rejects.toMatchObject({
      data: {
        issues: [
          { path: 'settings.phoneNumberId', code: 'invalid_setting' },
          { path: 'settings.businessAccountId', code: 'invalid_setting' },
          { path: 'secrets.accessToken', code: 'secret_required' },
        ],
      },
    });
    expect(w.names()).toEqual([]);
  });

  it('makes keys the server takes', () => {
    for (let i = 0; i < 50; i++) expect(newKey('instagram')).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
  });
});
