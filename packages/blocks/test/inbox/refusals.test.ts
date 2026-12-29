// The codes of a refused call and of an unsent message, and the channels' names: each code has its
// own sentence in the catalog, an unknown one the general sentence.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { channelName, channelNameKey } from '../../src/inbox/channels.tsx';
import { notSentKey } from '../../src/inbox/not-sent.ts';
import { type RefusalContext, refusalKey } from '../../src/inbox/refusals.ts';
import { meetingRefusalKey } from '../../src/meetings/refusals.ts';

const catalog = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as Record<
  string,
  unknown
>;

function text(ns: string, key: string): string {
  let at: unknown = catalog[ns];
  for (const part of key.split('.')) at = (at as Record<string, unknown> | undefined)?.[part];
  if (typeof at !== 'string') throw new Error(`no text ${ns}:${key}`);
  return at;
}

const OWN = [
  'inbox_not_bound',
  'inbox_binding_stale',
  'inbox_no_channel',
  'required',
  'too_long',
  'inbox_send_limit',
  'key_reused',
  'inbox_window_closed',
  'inbox_window_closed_chat',
  'inbox_template_not_approved',
  'inbox_template_params',
  'inbox_template_channel',
  'inbox_template_unbound',
  'inbox_text_with_template',
  'inbox_not_failed',
  'inbox_not_draft',
  'member_required',
  'draft',
  'version',
  'FORBIDDEN',
  'NOT_FOUND',
  'general',
  'no_answer',
  'RATE_LIMITED',
  'QUOTA_EXCEEDED',
  'TENANT_READ_ONLY',
  'SIGNIN_REQUIRED',
  'TENANT_LOCKED',
  'NETWORK_NOT_ALLOWED',
  'REFRESH_REQUIRED',
  'RECORD_TYPE_MOVING',
  'rule_failed',
];
const UNSURE = ['TENANT_BUSY', 'SERVICE_UNAVAILABLE', 'TENANT_MOVING', 'QUERY_LIMIT'];

describe('refusalKey', () => {
  it('gives every code its own sentence', () => {
    const keys = [
      ...OWN.map((code) => [code, refusalKey(code)]),
      ...UNSURE.flatMap((code) => [
        [`${code}.read`, refusalKey(code, { write: false })],
        [`${code}.write`, refusalKey(code)],
      ]),
    ];
    for (const [code, key] of keys) expect(key).toBe(`error.${code}`);
    const texts = keys.map(([, key]) => text('inbox', key as string));
    expect(new Set(texts).size).toBe(texts.length);
  });

  it('reads the refusal of the data layer, and says when nothing is known', () => {
    expect(refusalKey({ refusal: 'too_long', code: 'VALIDATION' })).toBe('error.too_long');
    expect(refusalKey({ code: 'FORBIDDEN' })).toBe('error.FORBIDDEN');
    expect(refusalKey({ refusal: 'CONFLICT', code: 'CONFLICT' })).toBe('error.version');
    expect(refusalKey('UNAUTHENTICATED')).toBe('error.SIGNIN_REQUIRED');
    expect(refusalKey('brand_new_code')).toBe('error.general');
    expect(refusalKey('')).toBe('error.general');
    expect(refusalKey({ code: 'INTERNAL', noAnswer: true })).toBe('error.no_answer');
    expect(refusalKey({ code: 'INTERNAL', noAnswer: true }, { write: false })).toBe(
      'error.general',
    );
  });

  it('knows every code of the API that these calls can answer', () => {
    const source = readFileSync('packages/api-contract/src/errors.ts', 'utf8');
    const list = /ERROR_CODES = \[([\s\S]*?)\] as const/.exec(source)?.[1] ?? '';
    const codes = [...list.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1] as string);
    expect(codes.length).toBeGreaterThanOrEqual(19);
    // Only of invitations and of questions to the AI; `VALIDATION` is told by its issue.
    const others = ['SEAT_LIMIT', 'AI_DECLINED', 'AI_UNAVAILABLE', 'VALIDATION'];
    for (const code of codes.filter((c) => !others.includes(c))) {
      for (const [ns, key] of [
        ['inbox', refusalKey(code)],
        ['meetings', meetingRefusalKey(code)],
      ] as const) {
        expect(key, code).not.toBe('error.general');
        expect(text(ns, key)).not.toBe('');
      }
    }
  });

  it('tells a rule of the workspace from what is wrong with the text', () => {
    const FIELD = '0190a2c4-0000-7000-8000-0000000000c1';
    const refused = (path: string, code: string) => ({
      refusal: code,
      code: 'VALIDATION',
      issues: [{ path, code }],
    });
    expect(refusalKey(refused('text', 'required'))).toBe('error.required');
    // An assignee that may not be empty: nobody forgot to write something.
    expect(refusalKey(refused(FIELD, 'required'))).toBe('error.rule_failed');
    expect(refusalKey(refused('', 'rule_failed'))).toBe('error.rule_failed');
    expect(refusalKey(refused(FIELD, 'not_unique'))).toBe('error.rule_failed');
    expect(meetingRefusalKey(refused('customer.name', 'required'))).toBe('error.required');
    expect(meetingRefusalKey(refused(FIELD, 'required'))).toBe('error.rule_failed');
  });

  it.each<[RefusalContext, string]>([
    [{}, 'error.inbox_window_closed'],
    [{ channel: 'whatsapp' }, 'error.inbox_window_closed'],
    [{ channel: 'messenger' }, 'error.inbox_window_closed_chat'],
    [{ channel: 'instagram' }, 'error.inbox_window_closed_chat'],
  ])('words a closed window for %j', (context, key) => {
    expect(refusalKey('inbox_window_closed', context)).toBe(key);
  });
});

describe('notSentKey', () => {
  const source = readFileSync('packages/server/src/inbox/send/failures.ts', 'utf8');
  const list = /SEND_ERROR_CODES = \[([\s\S]*?)\] as const/.exec(source)?.[1] ?? '';
  const sendCodes = [...list.matchAll(/^\s*'([a-z_]+)',/gm)].map((m) => m[1] as string);

  it('has a sentence for every code of the send job and of a skipped message', () => {
    expect(sendCodes.length).toBeGreaterThanOrEqual(14);
    const codes = [...new Set([...sendCodes, 'takeover', 'opted_out', 'channel_disabled'])];
    for (const code of codes) expect(notSentKey(code)).toBe(`notSent.${code}`);
    const texts = [...codes, 'general'].map((code) => text('inbox', `notSent.${code}`));
    expect(new Set(texts).size).toBe(texts.length);
  });

  it('says that a message may have arrived where the channel’s answer was lost', () => {
    for (const code of [
      ...['timeout', 'connect_failed', 'response_too_large', 'too_many_redirects'],
      ...['no_message_id', 'send_error', 'meta_http_503', 'meta_http_408'],
      ...['smtp_timeout', 'smtp_connect_failed', 'smtp_server_error'],
    ]) {
      expect(notSentKey(code), code).toBe('notSent.send_failed');
    }
    expect(text('inbox', 'notSent.send_failed')).toContain('may have arrived');
    // An answer that refused it leaves no doubt.
    for (const code of ['meta_http_400', 'meta_131026', 'smtp_451', 'recipient_refused']) {
      expect(notSentKey(code), code).toBe('notSent.general');
    }
  });

  it('gives the general sentence to a channel’s own code and to none', () => {
    for (const code of ['smtp_550', 'auth_failed', 'constructor', '', null, undefined]) {
      expect(notSentKey(code)).toBe('notSent.general');
    }
  });
});

describe('channel names', () => {
  it('names every known kind', () => {
    const t = (key: string) => text('inbox', key);
    expect(
      ['email', 'whatsapp', 'messenger', 'instagram', 'widget', 'test'].map((k) =>
        channelName(t, k),
      ),
    ).toEqual(['Email', 'WhatsApp', 'Messenger', 'Instagram', 'Website chat', 'Test channel']);
  });

  it('shows an unknown kind by its key, also an Arabic one', () => {
    const t = () => 'unused';
    for (const kind of ['telegram', 'constructor', 'قناة']) {
      expect(channelNameKey(kind)).toBeNull();
      expect(channelName(t, kind)).toBe(kind);
    }
    expect(channelName(t, null)).toBe('');
  });
});

describe('the sentences of both namespaces', () => {
  it('are at most two sentences each', () => {
    const long: string[] = [];
    const walk = (value: unknown, path: string) => {
      if (typeof value !== 'string') {
        for (const [k, v] of Object.entries(value as object)) walk(v, `${path}.${k}`);
      } else if ((value.match(/[.?!](\s|$)/g) ?? []).length > 2) long.push(path);
    };
    walk(catalog.inbox, 'inbox');
    walk(catalog.meetings, 'meetings');
    expect(long).toEqual([]);
  });
});
