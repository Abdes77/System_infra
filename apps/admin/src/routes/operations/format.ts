// Times and ages on `/operations`, in the language of the screen (times as the staff pages show
// them: medium date and short time, UTC).
import { useTranslation } from '@erp/i18n';

export function useFormat() {
  const { t, i18n } = useTranslation('admin');
  const stamp = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'medium',
    timeZone: 'UTC',
  });
  return {
    /** An ISO time as text. */
    when: (iso: string): string => stamp.format(new Date(iso)),
    /** A number of seconds as "12 s", "5 min" or "3 h". */
    age: (seconds: number): string => {
      if (seconds < 60) return t('operations.ageSeconds', { value: seconds });
      if (seconds < 3600) return t('operations.ageMinutes', { value: Math.floor(seconds / 60) });
      return t('operations.ageHours', { value: Math.floor(seconds / 3600) });
    },
  };
}
