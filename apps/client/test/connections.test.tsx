// The pure helpers of the Connections page (step T08AS09): field kinds, the settings object of a
// form, the secrets of an update, the issues of a refusal and the display of a call row.
import { issuesOf } from '@erp/ui/problem';
import { MutationObserver, QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import {
  buildUpdate,
  callRow,
  connectionProblem,
  editTarget,
  emptyValues,
  formatWhen,
  formPaths,
  hasChanges,
  inputKind,
  SECRET_MUTATION,
  secretsForCreate,
  secretsForUpdate,
  settingsFromForm,
} from '../src/views/settings/connections.tsx';

const fields = [
  { name: 'baseUrl', type: 'url', labelKey: 'connectors:http.settings.baseUrl', required: true },
  { name: 'auth', type: 'choice', labelKey: 'x', options: ['none', 'bearer', 'header'] },
  {
    name: 'authHeader',
    type: 'text',
    labelKey: 'y',
    requiredWhen: { field: 'auth', equals: 'header' },
  },
  { name: 'retries', type: 'number', labelKey: 'z' },
  { name: 'strict', type: 'boolean', labelKey: 'w' },
  { name: 'extra', type: 'json', labelKey: 'v' },
] as never[];

const connection = { id: 'c1', version: 4, name: 'Shop', status: 'active' } as const;

describe('inputKind', () => {
  it('maps each field kind to an input kind', () => {
    expect(
      (['text', 'url', 'number', 'boolean', 'choice', 'json'] as const).map(inputKind),
    ).toEqual(['text', 'url', 'number', 'checkbox', 'select', 'textarea']);
  });
});

describe('settingsFromForm', () => {
  it('leaves out empty fields and converts numbers, booleans and JSON', () => {
    const values = {
      ...emptyValues(fields),
      baseUrl: ' https://api.example.com ',
      auth: 'bearer',
      retries: '3',
      strict: true,
      extra: '{"a":1}',
    };
    expect(settingsFromForm(fields, values)).toEqual({
      settings: {
        baseUrl: 'https://api.example.com',
        auth: 'bearer',
        retries: 3,
        strict: true,
        extra: { a: 1 },
      },
      errors: {},
    });
  });

  it('reports a missing required field, a conditional one, a bad number and bad JSON', () => {
    const values = { ...emptyValues(fields), auth: 'header', retries: 'many', extra: '{' };
    expect(settingsFromForm(fields, values).errors).toEqual({
      baseUrl: 'required',
      authHeader: 'required',
      retries: 'invalid',
      extra: 'invalid_json',
    });
  });

  it('does not require a conditional field when the other value differs', () => {
    const values = { ...emptyValues(fields), baseUrl: 'https://a.example', auth: 'none' };
    expect(settingsFromForm(fields, values).errors).toEqual({});
  });
});

describe('secrets of create and update', () => {
  it('leaves an untouched secret out, sends null for a cleared one and the value for a replaced one', () => {
    const edits = {
      token: { value: '', clear: false },
      username: { value: '', clear: true },
      password: { value: 's3cret', clear: false },
    };
    expect(secretsForUpdate(edits)).toEqual({ username: null, password: 's3cret' });
    expect(secretsForUpdate({ token: { value: '', clear: false } })).toBeUndefined();
  });

  it('sends only the filled secrets on create', () => {
    expect(
      secretsForCreate({
        token: { value: 'abc', clear: false },
        password: { value: '', clear: false },
      }),
    ).toEqual({ token: 'abc' });
    expect(secretsForCreate({})).toBeUndefined();
  });
});

describe('buildUpdate', () => {
  it('sends only what changed, with the expected version', () => {
    const input = buildUpdate(connection, {
      name: ' Shop ',
      status: 'active',
      secrets: { token: { value: '', clear: false } },
    });
    expect(input).toEqual({ id: 'c1', expectedVersion: 4 });
    expect(hasChanges(input)).toBe(false);
  });

  it('carries a new name, status, settings and secrets', () => {
    const input = buildUpdate(connection, {
      name: 'Web shop',
      status: 'disabled',
      settings: { baseUrl: 'https://b.example' },
      secrets: { token: { value: '', clear: true }, password: { value: 'p', clear: false } },
    });
    expect(input).toEqual({
      id: 'c1',
      expectedVersion: 4,
      name: 'Web shop',
      status: 'disabled',
      settings: { baseUrl: 'https://b.example' },
      secrets: { token: null, password: 'p' },
    });
    expect(hasChanges(input)).toBe(true);
  });
});

describe('issues and problems', () => {
  const refusal = {
    code: 'VALIDATION',
    data: { issues: [{ path: 'settings.baseUrl', code: 'host', message: 'private_ip' }] },
  };

  it('reads the issues of a VALIDATION answer only', () => {
    expect(issuesOf(refusal)).toEqual([
      { path: 'settings.baseUrl', code: 'host', message: 'private_ip' },
    ]);
    expect(issuesOf({ code: 'CONFLICT' })).toEqual([]);
    expect(issuesOf(null)).toEqual([]);
  });

  it('names the catalog key of a refusal', () => {
    expect(connectionProblem(refusal)).toBe('host');
    expect(connectionProblem({ code: 'CONFLICT' })).toBe('conflict');
    expect(connectionProblem({ code: 'NOT_FOUND' })).toBe('notFound');
    expect(connectionProblem({ code: 'FORBIDDEN' })).toBe('forbidden');
    expect(connectionProblem(new Error('x'))).toBe('generic');
  });

  it('lists the paths a form shows an issue at', () => {
    const type = {
      settings: [{ name: 'baseUrl' }],
      secrets: [{ name: 'token' }],
    } as never;
    expect([...formPaths(type)].sort()).toEqual([
      'connector',
      'key',
      'name',
      'secrets.token',
      'settings.baseUrl',
    ]);
  });
});

describe('callRow', () => {
  it('shows a dash for a missing status or code', () => {
    const row = callRow(
      {
        id: 'k1',
        at: '2026-01-02T03:04:05.000Z',
        source: 'test',
        method: 'GET',
        path: '/v1/{{secret:token}}',
        status: null,
        code: 'timeout',
        ms: 1500,
      },
      'en',
    );
    expect(row).toMatchObject({
      id: 'k1',
      source: 'test',
      method: 'GET',
      path: '/v1/{{secret:token}}',
      status: '–',
      code: 'timeout',
      ms: '1500',
    });
    expect(row.at).toBe(formatWhen('2026-01-02T03:04:05.000Z', 'en'));
    expect(
      callRow({
        ...{ id: 'k2', at: 'x', source: 'workflow', method: 'POST', path: '/', ms: 5 },
        status: 201,
        code: null,
      }).code,
    ).toBe('–');
  });

  it('keeps a time it cannot read', () => {
    expect(formatWhen('not a time', 'en')).toBe('not a time');
  });
});

describe('secret values after the save', () => {
  /** Runs one mutation with a secret in its input, then lets the form that sent it go. */
  async function saveAndClose(options: object) {
    const client = new QueryClient();
    const observer = new MutationObserver(client, {
      ...options,
      mutationFn: async (_input: { secrets: Record<string, string> }) => ({ version: 2 }),
    });
    const unsubscribe = observer.subscribe(() => {});
    await observer.mutate({ secrets: { token: 's3cret' } });
    unsubscribe();
    await new Promise((resolve) => setTimeout(resolve, 10));
    return client
      .getMutationCache()
      .getAll()
      .map((m) => m.state.variables);
  }

  it('keeps no mutation input once the form is gone', async () => {
    // Without the option the cache holds the secret for minutes: the check below means something.
    expect(await saveAndClose({})).toEqual([{ secrets: { token: 's3cret' } }]);
    expect(await saveAndClose(SECRET_MUTATION)).toEqual([]);
  });
});

describe('editTarget', () => {
  it('follows the current row of the list, so a save after a conflict sends the new version', () => {
    const before = [{ id: 'c1', version: 4 }];
    const after = [
      { id: 'c1', version: 5 },
      { id: 'c2', version: 1 },
    ];
    expect(editTarget(before, 'c1')?.version).toBe(4);
    expect(editTarget(after, 'c1')?.version).toBe(5);
    expect(editTarget(after, 'gone')).toBeUndefined();
    expect(editTarget(after, null)).toBeUndefined();
    expect(editTarget(undefined, 'c1')).toBeUndefined();
  });
});
