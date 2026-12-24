// Text to markup (TAS3S08): more texts than those of `ssml-hostile.test.ts`, languages that are none,
// and names of record types with quotes, markup and line ends as phrases for the provider. The calls go
// through the app and the real adapter; `fetch` is a stand-in that keeps what Azure would get.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TenantContext } from '../../src/middleware/context.ts';
import { testApp } from '../../src/testing.ts';
import { UsageCounters } from '../../src/usage.ts';
import { transcribe } from '../../src/voice/transcribe.ts';
import { setLimits } from '../email/tenant-support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { DAY_LIMIT, issue, type Refusal, sendVoice } from './calls.ts';
import { base64, parsedSsml, wav } from './support.ts';

const HOSTILE: readonly (readonly [what: string, text: string, spoken?: string])[] = [
  ['bookmarks and marks', '<bookmark mark="x"/><mark name="x"/>'],
  ['a phoneme', '<phoneme alphabet="ipa" ph="x">y</phoneme>'],
  ['say-as', '<say-as interpret-as="telephone">+1 900 555 0100</say-as>'],
  ['a voice in single quotes', "'/><voice name='en-US-GuyNeural'>"],
  ['express-as of the vendor', '<mstts:express-as style="shouting">x</mstts:express-as>'],
  ['an embedded voice by address', '<mstts:ttsembedding speakerProfileId="x"/>'],
  ['a schema by address', '<speak xsi:schemaLocation="http://169.254.169.254/ x">'],
  ['a namespace declared again', '<voice xmlns="" xmlns:x="urn:x"><x:audio src="y"/></voice>'],
  ['a tag over two lines', '<audio\nsrc="x"\r\n/>'],
  ['a tag with a tab', '<\tbreak/>'],
  ['the closing tag with a space', '</voice ></speak >'],
  ['the closing tag in capitals', '</VOICE></SPEAK>'],
  ['double escaping', '&amp;lt;/voice&amp;gt;'],
  ['an entity in parts', '&', '&'],
  ['an entity without its end at the end', 'x &lt'],
  ['a parameter entity', '<!ENTITY % x SYSTEM "http://127.0.0.1/"> %x;'],
  ['bytes of UTF-7', '+ADw-break/+AD4-'],
  ['a script of a page', '<img src=x onerror=alert(1)>'],
  ['template marks', '{{7*7}} #{7*7} <%= 7 %>'],
  ['a boundary of a form', 'x\r\n--boundary\r\nContent-Disposition: form-data; name="x"'],
  ['the tag characters of Unicode', `a${String.fromCodePoint(0xe003c, 0xe0062, 0xe003e)}b`],
  ['forbidden characters inside an entity', '&\u0000l\u0001t;', '&lt;'],
  ['a text of 1,499 brackets and one letter', `${'>'.repeat(1499)}a`],
];

let ws: Workspace;
let app: ReturnType<typeof testApp>;
const sent: { url: string; body: unknown }[] = [];

beforeAll(async () => {
  ws = await crmWorkspace();
  await overrideFeatures(ws.tenantId, { 'assistant.voice': true });
  await setLimits(ws.tenantId, { [DAY_LIMIT]: 100_000 });
  vi.stubEnv('AZURE_SPEECH_KEY', 'no-key');
  vi.stubEnv('AZURE_SPEECH_REGION', 'swedencentral');
  vi.stubGlobal('fetch', async (url: unknown, init?: RequestInit) => {
    sent.push({ url: String(url), body: init?.body });
    if (!(init?.body instanceof FormData)) {
      return new Response(new Uint8Array([0xff, 0xf3, 0x64, 0xc4]));
    }
    const said = { text: 'Hello.', locale: 'en-US' };
    return Response.json({ durationMilliseconds: 900, combinedPhrases: [said], phrases: [said] });
  });
  app = testApp();
}, 120_000);
beforeEach(() => {
  sent.length = 0;
});
afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const speak = (input: object) => sendVoice<Refusal>('speak', ws, ws.members.sales, input, { app });

describe('a text to speak', () => {
  it('stays text, whatever it says', async () => {
    const answers = await Promise.all(HOSTILE.map(([, text]) => speak({ text, lang: 'en' })));
    expect(answers.map((r) => r.status)).toEqual(HOSTILE.map(() => 200));
    const read = sent.map((s) => parsedSsml(s.body as string));
    for (const { elements } of read) {
      expect(elements.map((e) => e.name)).toEqual(['speak', 'voice']);
    }
    const spoken = read.map((r) => r.text).sort();
    expect(spoken).toEqual(HOSTILE.map(([, text, said = text]) => said).sort());
  });
});

describe('a language', () => {
  const NONE = [
    '../../en',
    '/etc/passwd',
    '<break/>',
    '"/><voice name="x',
    '__proto__',
    'constructor',
    'toString',
    'en\u0000',
    'e\u006e\u0301',
    'zz-ZZ-'.padEnd(35, 'a'),
    'swedencentral.evil.example/x?y=#z&a',
    '\u202een',
    'en;q=0.9',
    'en,sv',
  ];

  it('that is none is refused before anything is sent, by both ways', async () => {
    const refused = { path: 'lang', code: 'voice_language' };
    const audio = base64(wav(1));
    const issues = await Promise.all(
      NONE.flatMap((lang) => {
        const input = { audio, contentType: 'audio/wav', lang };
        return [
          issue(speak({ text: 'Hello', lang })),
          issue(sendVoice<Refusal>('transcribe', ws, ws.members.sales, input, { app })),
        ];
      }),
    );
    expect(issues).toEqual(issues.map(() => refused));
    expect(sent).toEqual([]);
  });

  it('what stands behind a language we have never reaches the provider', async () => {
    for (const lang of ['en-../../x', 'EN-<break/>', ' en ', 'en_"onload="x', 'en-__proto__']) {
      expect((await speak({ text: 'Hello', lang })).status, lang).toBe(200);
    }
    const bodies = new Set(sent.map((s) => s.body));
    expect(bodies.size).toBe(1);
    expect([...bodies][0]).toContain('xml:lang="en-US"');
    expect(new Set(sent.map((s) => new URL(s.url).host))).toEqual(
      new Set(['swedencentral.tts.speech.microsoft.com']),
    );
  });
});

describe('the names to expect', () => {
  it('stay strings of the form’s JSON, whatever they contain', async () => {
    const names = [
      '"]}, "locales": ["xx"], "x": ["',
      "Bobby'); drop table deals;--",
      '</voice><audio src="x"/>',
      '\\u0022\\',
      '{"phraseList":{"phrases":[]}}',
      '__proto__',
      'name="audio"; filename="x"',
    ];
    const spaced: [string, string][] = [
      [
        'a\r\n--x\r\nContent-Disposition: form-data; name="y"',
        'a --x Content-Disposition: form-data; name="y"',
      ],
      ['tab\there\u2028there', 'tab here there'],
    ];
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const ctx = {
      tenant: { id: ws.tenantId, name: 'A & B "Ltd"\n' },
      user: { id: ws.members.sales.userId },
      limits: {},
      config: {
        recordTypes: [...names, ...spaced.map(([n]) => n)].map((en) => ({ name: { en } })),
      },
      usage: new UsageCounters(),
    } as unknown as TenantContext;
    try {
      await transcribe(ctx, { audio: base64(wav(1)), lang: 'en' });
    } finally {
      errors.mockRestore();
    }
    // Read back as a server reads the request.
    const form = await new Response(sent[0]?.body as FormData).formData();
    expect([...form.keys()]).toEqual(['audio', 'definition']);
    expect(JSON.parse(String(form.get('definition')))).toEqual({
      locales: ['en-US'],
      phraseList: { phrases: ['A & B "Ltd"', ...names, ...spaced.map(([, n]) => n)] },
    });
  });
});
