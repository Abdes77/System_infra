// Asks the real speech provider (TAS3S07, Q46.80, KAS13): what share of the words people said is
// heard wrong, per language. Run with `pnpm test:live speech`; it needs ERP_LIVE=1, which that
// command sets, and both AZURE_SPEECH_KEY and AZURE_SPEECH_REGION, else every case is skipped. It
// sends the recordings of `fixtures/speech/` (CC0, THIRD_PARTY.md) and no phrases, one after
// another. It prints figures and reasons only: never the key, what was heard or the provider's words.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SpeechUnavailableError, speechAdapter } from '../../src/adapters/speech.ts';
import { readSound } from '../../src/voice/sound.ts';
import { VOICES } from '../../src/voice/voices.ts';
import { wordErrors } from '../voice/word-errors.ts';

const TARGET_PERCENT = 12;
const LANGUAGES = ['en', 'sv', 'de', 'ar'];
const SENTENCES: Record<string, string> = {
  en: 'Your meeting starts in ten minutes.',
  sv: 'Ditt möte börjar om tio minuter.',
  de: 'Ihr Termin beginnt in zehn Minuten.',
  fr: 'Votre réunion commence dans dix minutes.',
  es: 'Su reunión empieza en diez minutos.',
  ar: 'يبدأ اجتماعك بعد عشر دقائق.',
};

interface Recording {
  file: string;
  lang: string;
  locale: string;
  sentence: string;
}

const FOLDER = join(import.meta.dirname, 'fixtures/speech');
const read = (path: string) => readFileSync(join(FOLDER, path));
const recordings: Recording[] = JSON.parse(read('manifest.json').toString('utf8'));
const browser: { file: string; from: string }[] = JSON.parse(
  read('browser/manifest.json').toString('utf8'),
);

const missing = [
  process.env.ERP_LIVE === '1' ? '' : 'ERP_LIVE=1 (set by pnpm test:live)',
  ...['AZURE_SPEECH_KEY', 'AZURE_SPEECH_REGION'].map((name) =>
    (process.env[name] ?? '').trim() === '' ? name : '',
  ),
].filter((name) => name !== '');
/** Straight to the terminal: the test runner may hide `console.log` of cases that pass or skip. */
const print = (line: string) => process.stdout.write(`${line}\n`);
if (missing.length > 0) print(`speech live: skipped, not set: ${missing.join(', ')}`);

/** A provider's failure fails the case with its reason and nothing else. */
async function reasonOnly<T>(call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (error) {
    if (error instanceof SpeechUnavailableError) {
      throw new Error(`speech live: unavailable (${error.reason})`);
    }
    throw new Error('speech live: the call failed');
  }
}

/** One recording heard, with its words counted against the sentence that was read. */
async function hear(path: string, said: Recording) {
  const audio = read(path);
  // Some of the data set's .mp3 files hold MP4: the kind is read from the bytes, as the app does.
  const { contentType } = await readSound(audio);
  const { text } = await reasonOnly(
    speechAdapter().transcribe({ audio, contentType, locales: [said.locale] }),
  );
  return { text, ...wordErrors(said.sentence, text, said.lang) };
}

describe.skipIf(missing.length > 0)('live speech', () => {
  it.each(LANGUAGES)(
    'hears at most 12 % of the words wrong (%s)',
    async (lang) => {
      const of = recordings.filter((r) => r.lang === lang);
      if (of.length === 0) {
        print(`KAS13 ${lang}: not measured`);
        return;
      }
      let words = 0;
      let wrong = 0;
      for (const recording of of) {
        const counted = await hear(recording.file, recording);
        words += counted.words;
        wrong += counted.wrong;
      }
      expect(words).toBeGreaterThan(0);
      const percent = (100 * wrong) / words;
      print(
        `KAS13 ${lang}: ${percent.toFixed(1)} % of ${words} words wrong (target ${TARGET_PERCENT})`,
      );
      expect(percent).toBeLessThanOrEqual(TARGET_PERCENT);
    },
    300_000,
  );

  it('measures at least one language', () => {
    expect(recordings.filter((r) => LANGUAGES.includes(r.lang)).length).toBeGreaterThan(0);
  });

  // The provider's page does not name MP4. These two count in no figure.
  it.each(browser)(
    'understands what browsers send ($file)',
    async ({ file, from }) => {
      const said = recordings.find((r) => r.file === from) as Recording;
      const { text, words, wrong } = await hear(`browser/${file}`, said);
      expect(text.length).toBeGreaterThan(0);
      // More than half of the sentence, so that noise heard as a word does not pass.
      expect(wrong).toBeLessThan(words / 2);
    },
    60_000,
  );

  it.each(VOICES)(
    'speaks an MP3 with the voice $voice',
    async ({ language, locale }) => {
      const spoken = await reasonOnly(
        speechAdapter().speak({ text: SENTENCES[language] ?? 'OK', locale }),
      );
      expect((await readSound(spoken.audio)).contentType).toBe('audio/mpeg');
    },
    60_000,
  );
});
