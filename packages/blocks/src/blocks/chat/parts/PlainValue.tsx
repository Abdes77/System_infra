// A value in words. No link: a record opens by its own button, and `url`, `email` and `phone`
// are text, so that nothing the model chose leads anywhere by itself.
import { useTranslation } from '@erp/i18n';
import type { FieldValue as StoredValue } from '@erp/records/model';
import { cn, Skeleton } from '@erp/ui';
import type { ReactNode } from 'react';
import type { WidgetField } from '../../../fields/format.ts';
import { useValueWords } from './value-words.ts';

export interface PlainValueProps {
  field: WidgetField;
  value: StoredValue | null | undefined;
  /** Draws the words, where they need more care than as they are. */
  children?: (text: string) => ReactNode;
}

export function PlainValue({ field, value, children }: PlainValueProps) {
  const { t } = useTranslation('records');
  const words = useValueWords(field, value);
  if (words.status === 'pending') return <Skeleton className="inline-block h-4 w-16" />;
  if (words.text === null) {
    return <span className="text-muted-foreground">{t('chat.parts.notAvailable')}</span>;
  }
  return (
    <span
      dir={field.type === 'phone' ? 'ltr' : 'auto'}
      className={cn(
        field.type === 'longText' && 'block max-w-xs whitespace-pre-wrap wrap-anywhere',
      )}
    >
      {children ? children(words.text) : words.text}
    </span>
  );
}
