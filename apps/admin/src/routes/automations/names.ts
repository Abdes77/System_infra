// The name and purpose of an automation from `admin.automations.names`; a key without an entry
// stands for itself.
import { useTranslation } from '@erp/i18n';

export function useAutomationNames() {
  const { t } = useTranslation('admin');
  const entry = (key: string) => `automations.names.${key.replaceAll('.', '_')}`;
  return {
    name: (key: string): string => t(`${entry(key)}.name`, { defaultValue: key }),
    purpose: (key: string): string => t(`${entry(key)}.purpose`, { defaultValue: '' }),
  };
}
