// No text becomes markup (TAS3S04, Q46.73). Each hostile text goes through the app and the real
// adapter; `fetch` is a stand-in that keeps the body Azure would get. That body must be well-formed,
// have one `speak` and one `voice` element with our attributes and nothing else, and hold the text as
// it was sent: without the characters XML 1.0 forbids and without outer spaces, nothing more changed.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setSpeechForTests } from '../../src/adapters/speech.ts';
import { testApp } from '../../src/testing.ts';
import { VOICES } from '../../src/voice/voices.ts';
import { setLimits } from '../email/tenant-support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { DAY_LIMIT, sendVoice } from './calls.ts';
import { parsedSsml } from './support.ts';

/** What it is, the text, and what is spoken of it when that is not the whole text. */
const HOSTILE: readonly (readonly [what: string, text: string, spoken?: string])[] = [
  ['the closing tags', '</voice></speak>'],
  ['the closing tags and a new document', '</voice></speak><speak><voice name="x">hi'],
  ['a second voice', '</voice><voice name="en-US-GuyNeural">other</voice><voice name="x">'],
  ['a voice inside the voice', '<voice name="en-US-GuyNeural">other</voice>'],
  ['a sound from an address', '<audio src="https://example.test/a.mp3"/>'],
  ['a sound in single quotes', "<audio src='http://169.254.169.254/latest'>x</audio>"],
  ['a pause', 'one<break time="10s"/>two'],
  ['a lexicon', '<lexicon uri="https://example.test/l.xml"/>'],
  ['the vendor’s own namespace', '<mstts:backgroundaudio src="https://example.test/b.mp3"/>'],
  ['an include', '<xi:include href="file:///etc/passwd" parse="text"/>'],
  ['a script', '<script>alert(1)</script>'],
  ['a tag cut off', 'a < b, <voice'],
  ['only brackets', '<<<>>>'],
  ['a quote that would end an attribute', '" xml:lang="ar-SA" x="'],
  ['a quote and a tag', '\'"/><voice name="x">'],
  ['entities already escaped', '&lt;break/&gt; &amp;lt; &amp;amp;'],
  ['numbered entities', '&#60;break/&#62; &#x3c;audio/&#x3E;'],
  ['an entity of a forbidden character', '&#0; &#x0; &#xD800; &#xFFFE;'],
  ['entities that do not exist or do not end', '&nbsp; &xxe; & &; &#; &#x; &lt'],
  ['the end of a CDATA section', ']]>'],
  ['a CDATA section', '<![CDATA[<break/>]]>'],
  ['a CDATA section inside another', '<![CDATA[ ]]]]><![CDATA[> <audio src="x"/> ]]>'],
  ['the end of a comment', '-->'],
  ['a comment', '<!-- </voice> --><break/>'],
  ['a processing instruction', '<?xml-stylesheet href="https://example.test/x.xsl"?>'],
  ['an XML declaration', '<?xml version="1.1" encoding="UTF-7"?>'],
  [
    'a doctype with an entity',
    '<!DOCTYPE speak [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><speak>&xxe;</speak>',
  ],
  [
    'entities that grow',
    '<!DOCTYPE s [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;&a;">]><s>&b;&b;&b;</s>',
  ],
  ['NUL inside a tag', '<\u0000break/>\u0000', '<break/>'],
  [
    'every control character below the space',
    `a${String.fromCharCode(...Array.from({ length: 32 }, (_, i) => i))}b`,
    'a\t\n\rb',
  ],
  ['control characters XML allows', 'a\u007f\u0080\u0085\u009fb'],
  ['line ends of every kind', 'one\r\ntwo\rthree\nfour\u2028five\u2029six'],
  ['lone surrogates', 'a\ud800b\udc00c\udfff\ud83d', 'abc'],
  ['a pair in the wrong order around a tag', '\ude00<break/>\ud83d', '<break/>'],
  ['a lone surrogate that hides a pair', '\ud83d\ud83d\ude00', '😀'],
  ['a tag whose bracket only a surrogate parts', '<\ud800/voice>', '</voice>'],
  ['characters that are none', '\ufffe<break/>\uffff', '<break/>'],
  ['the replacement character and private ones', '\ufffd \ue000 \u{10ffff}'],
  ['a byte order mark inside', 'a\ufeffb'],
  ['marks that turn the direction', '\u202e<break/>\u202c \u2066</voice>\u2069 \u200f\u200e\u061c'],
  ['characters without a width', '<\u200bbreak/>\u200d\u2060.'],
  ['brackets that only look like ours', '\uff1cbreak/\uff1e \u2039audio\u203a \ufe64voice\ufe65'],
  ['combining marks on a bracket', '<\u0338voice>\u0338'],
  ['emoji, also joined ones', '😀 👩‍👩‍👧‍👦 🏳️‍🌈 🇸🇪 👍🏽'],
  ['Arabic', 'مرحبا، لديك ٣ مهام <اليوم> & "غدًا"'],
  ['JSON and a header', '"}}\r\nOcp-Apim-Subscription-Key: x\r\n\r\n{"json":{"text":"'],
  ['spaces around a tag', ' \n <break/>\u00a0\t', '<break/>'],
  ['1,500 times &', '&'.repeat(1500)],
  ['1,500 times <', '<'.repeat(1500)],
  ['1,500 emoji', '😀'.repeat(1500)],
];

/** The whole body: nothing but text and the seven references we write between our own tags. */
const SHAPE =
  /^<speak version="1\.0" xmlns="http:\/\/www\.w3\.org\/2001\/10\/synthesis" xml:lang="[a-z]{2}-[A-Z]{2}"><voice name="[A-Za-z-]+">(?:[^<>&"'\t\n\r]|&(?:amp|lt|gt|quot|apos|#9|#10|#13);)*<\/voice><\/speak>$/u;
/** What XML 1.0 has no character for, written as a list of what it has. */
const NO_XML_CHARACTER = /[^\t\n\r\u{20}-\u{d7ff}\u{e000}-\u{fffd}\u{10000}-\u{10ffff}]/u;

let ws: Workspace;
let app: ReturnType<typeof testApp>;
const bodies: unknown[] = [];

beforeAll(async () => {
  ws = await crmWorkspace();
  await overrideFeatures(ws.tenantId, { 'assistant.voice': true });
  await setLimits(ws.tenantId, { [DAY_LIMIT]: 100_000 });
  setSpeechForTests(null);
  vi.stubEnv('AZURE_SPEECH_KEY', 'no-key');
  vi.stubEnv('AZURE_SPEECH_REGION', 'swedencentral');
  vi.stubGlobal('fetch', async (_url: unknown, init?: RequestInit) => {
    bodies.push(init?.body);
    return new Response(new Uint8Array([0xff, 0xf3, 0x64, 0xc4]));
  });
  app = testApp();
}, 120_000);
beforeEach(() => {
  bodies.length = 0;
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('the body Azure would get', () => {
  it('there are at least 30 different texts', () => {
    expect(new Set(HOSTILE.map(([, text]) => text)).size).toBeGreaterThanOrEqual(30);
  });

  it.each(HOSTILE.map((entry, i) => [entry[0], entry, VOICES[i % VOICES.length]] as const))(
    '%s',
    async (_what, [, text, spoken = text], voice) => {
      const lang = voice?.language;
      const res = await sendVoice('speak', ws, ws.members.sales, { text, lang }, { app });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(bodies).toHaveLength(1);
      const body = bodies[0] as string;
      expect(body).toMatch(SHAPE);
      expect(body).not.toMatch(NO_XML_CHARACTER);
      // The bytes on the wire say the same.
      expect(Buffer.from(body, 'utf8').toString('utf8')).toBe(body);

      const read = parsedSsml(body);
      expect(read.elements).toEqual([
        {
          name: 'speak',
          attributes: {
            version: '1.0',
            xmlns: 'http://www.w3.org/2001/10/synthesis',
            'xml:lang': voice?.locale,
          },
        },
        { name: 'voice', attributes: { name: voice?.voice } },
      ]);
      expect(read.text).toBe(spoken);
    },
  );

  it('a hostile language is refused, never written into the body', async () => {
    for (const lang of ['"><break/>', 'en"', '&#101;n', '<en']) {
      const res = await sendVoice('speak', ws, ws.members.sales, { text: 'Hello', lang }, { app });
      expect(res.status, lang).toBe(422);
    }
    // Only the base language of a named one is looked at; ours is what is written.
    const lang = 'en-"><break/>';
    const res = await sendVoice('speak', ws, ws.members.sales, { text: 'Hello', lang }, { app });
    expect(res.status).toBe(200);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatch(SHAPE);
    expect(bodies[0]).toContain('xml:lang="en-US"');
  });
});
