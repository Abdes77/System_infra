// The voice of each language (TAS3S01): one per language, named as on the provider's list. A new
// language is one more line here.

export interface Voice {
  /** Base language, lower case. */
  language: string;
  locale: string;
  /** The provider's name of the voice. */
  voice: string;
}

export const VOICES: readonly Voice[] = [
  { language: 'en', locale: 'en-US', voice: 'en-US-JennyNeural' },
  { language: 'sv', locale: 'sv-SE', voice: 'sv-SE-SofieNeural' },
  { language: 'de', locale: 'de-DE', voice: 'de-DE-KatjaNeural' },
  { language: 'fr', locale: 'fr-FR', voice: 'fr-FR-DeniseNeural' },
  { language: 'es', locale: 'es-ES', voice: 'es-ES-ElviraNeural' },
  { language: 'ar', locale: 'ar-SA', voice: 'ar-SA-ZariyahNeural' },
];

/** The voice for a language or locale, by its base language (`ar-XB` is Arabic); null without one. */
export function voiceOf(langOrLocale: string): Voice | null {
  const language = langOrLocale.trim().split(/[-_]/, 1)[0]?.toLowerCase();
  return VOICES.find((v) => v.language === language) ?? null;
}
