// The button block in the page: a click fires the `click` event.
import { text as pickText, useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import type { BlockProps } from '../../contract.ts';
import type { ButtonSettings } from './settings.ts';

const VARIANT = {
  primary: 'default',
  secondary: 'secondary',
  outline: 'outline',
  ghost: 'ghost',
  destructive: 'destructive',
} as const;

export default function ButtonBlock({ id, settings, emit }: BlockProps<ButtonSettings>) {
  const { i18n } = useTranslation('records');
  return (
    <Button
      type="button"
      data-slot="button-block"
      data-block-id={id}
      variant={VARIANT[settings.style]}
      onClick={() => emit('click')}
    >
      {pickText(settings.label, i18n.language)}
    </Button>
  );
}
