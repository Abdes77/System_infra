// The stand-in for the speech provider (TAS3S01): no network, no key. A sound it knows, by its
// SHA-256, answers with its own sentence; the sounds are the files of
// `packages/server/test/voice/fixtures` (made by us, tones only). Any other sound answers one fixed
// sentence with `seconds: 0`, which means "not measured". Every text is spoken as the same short tone.
import { createHash } from 'node:crypto';

export interface HeardFixture {
  text: string;
  locale: string;
  seconds: number;
}

const HEARD: ReadonlyMap<string, HeardFixture> = new Map([
  // beep.webm
  [
    'bb77c72b30acbf1ee96db520bba01e14f1d6e5680bfc93e444798456fb121bdd',
    { text: 'What is on my list today?', locale: 'en-US', seconds: 1.5 },
  ],
  // beep.mp4
  [
    '3432ad7d7d1ab46a5f464a81978e91bb2d87a9597e2d6089983f642ada88c934',
    { text: 'Show me the open tasks.', locale: 'en-US', seconds: 1.42 },
  ],
  // beep.ogg
  [
    'fde644f1cde5876ce65553280bf80fc9dab9a3452f624e08a74088b2f5f54848',
    { text: 'Vad har jag att göra i dag?', locale: 'sv-SE', seconds: 1.5 },
  ],
  // beep.mp3
  [
    'c0c974cdbcd4676dca7643d17dd0d1b4975e6d4fc4ad75643512dbf425b824ef',
    { text: 'Was steht heute an?', locale: 'de-DE', seconds: 1.5 },
  ],
  // beep.wav
  [
    'fb9dda774ccb9085f7ab8a844e4e0d738d4abd38de560c160eba846eaf7feb47',
    { text: 'ما هي مهامي اليوم؟', locale: 'ar-SA', seconds: 1.5 },
  ],
  // beep-aac.mp4
  [
    '1ce047660b87bc413a85dd674d154d6c07b6e9e3dfbf846c04a3b251beeb8262',
    { text: 'Create a new task for tomorrow.', locale: 'en-US', seconds: 1.536 },
  ],
]);

const OTHER: HeardFixture = {
  text: 'This is a sentence from the speech stand-in.',
  locale: 'en-US',
  seconds: 0,
};

/** What the stand-in hears in a sound. */
export function heardFixture(audio: Uint8Array): HeardFixture {
  return { ...(HEARD.get(createHash('sha256').update(audio).digest('hex')) ?? OTHER) };
}

/** A tone of 0.4 seconds: MP3, 24 kHz, 48 kbit/s, mono (the format the provider is asked for). */
const SPOKEN_MP3 =
  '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' +
  'Sl0xWMK5MBpCczDRRWswEYKnMEHAOzAHQAUwBYAwCACxljOwHjQaDG9dns9c3MoM0/+mR3ou9coWlNddP6tV5r023y3q' +
  '39ceyOZvtV6P//NkxN4ZsHYUANf4ZLeZvtvQvK9o+0pnbf70b/13qn3/jt6Lk396p5FgAA1GNaCwNoDdAYdB0YMAmIwI' +
  'MFwSigUAgw7CcSIVKswFAowzNM5DTIxlW83mCQwGCkEBIYWqCwpbNmDQUsmLg4XBjCwZHKWZ/wjIDT1szsLMXLy+yTQM' +
  'BY7vvf8mJzDAQWNzAAwI//NkxPoku7oIAV84ABBE1OlkLNVKu6/n+FBQMKAEDhBoCQ0DDdRgSxm5NsyH////02y/bOBI' +
  'DUMQ0ZFk+rOYBfmAsf/////3EruJH3HjLv5O/Whqal1XK7Gav///////9yWWqTlJjT2aftOEmhQ8w7/gQCAABgMLgQCH' +
  'WnmW//wg4aFz4WCBwIg6fZtXqQWc//NkxOo58kJlG53YALsWBIAQGg09VCQkRM0qFQRJaIkLMY5SyJFhIBEknkiiBQ0I' +
  'h50ShqDV+eLPkvcV/ni386V/v/rO/1Hk/rO/BWo8n/5WGvyyTEFNRTMuMTAwqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq' +
  'qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq//NkxIUSKJH0F8kwAKqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq' +
  'qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq' +
  'qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq';

/** The sound the stand-in answers for every text; a new copy each time. */
export const spokenFixture = (): Uint8Array => new Uint8Array(Buffer.from(SPOKEN_MP3, 'base64'));
