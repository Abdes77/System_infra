// The file names of sounds: for the provider's upload (`speech.ts`) and for a kept recording
// (`../voice/recordings.ts`).
import type { SoundType } from './speech.ts';

/** The file name extension of each kind of sound. */
export const SOUND_EXTENSIONS: Record<SoundType, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'mp4',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
};
