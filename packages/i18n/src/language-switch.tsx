import { useTranslation } from 'react-i18next';
import { dirOf } from './text.ts';

/** The switch is for development and test environments only. */
export function showLanguageSwitch(appEnv: string | undefined): boolean {
  return appEnv !== 'production';
}

export const SWITCH_LANGUAGES = ['en', 'ar-XB'] as const;

export function LanguageSwitch({ appEnv }: { appEnv: string | undefined }) {
  const { i18n, t } = useTranslation('common');
  if (!showLanguageSwitch(appEnv)) return null;
  return (
    <select
      // Outside production only: on a narrow phone it gives way, so that the row it stands in fits.
      style={{ minWidth: 0 }}
      aria-label={t('language')}
      value={i18n.language}
      onChange={(e) => {
        const lang = e.target.value;
        void i18n.changeLanguage(lang).then(() => {
          if (typeof document !== 'undefined') {
            document.documentElement.lang = lang;
            document.documentElement.dir = dirOf(lang);
          }
        });
      }}
    >
      {SWITCH_LANGUAGES.map((l) => (
        <option key={l} value={l}>
          {l}
        </option>
      ))}
    </select>
  );
}
