// A list of items with add, remove and reorder. The editor of one item is the caller's.
import { useTranslation } from '@erp/i18n';
import { cn } from '@erp/ui';
import type { ReactNode } from 'react';
import { Group, SmallButton } from './parts.tsx';

export interface ListEditorProps<T> {
  label?: string | undefined;
  items: readonly T[];
  onChange(items: T[]): void;
  /** The item a new row starts with; `undefined` leaves the list as it is. */
  makeItem(): T | undefined;
  renderItem(item: T, index: number, onItem: (item: T) => void): ReactNode;
  min?: number;
  max?: number;
  errors?: readonly string[];
  /** The buttons go under an item that has too little room beside them (a phone). */
  wrap?: boolean;
}

export function ListEditor<T>({
  label,
  items,
  onChange,
  makeItem,
  renderItem,
  min = 0,
  max = Number.POSITIVE_INFINITY,
  errors = [],
  wrap = false,
}: ListEditorProps<T>) {
  const { t } = useTranslation('builder');
  const move = (from: number, to: number) => {
    const next = [...items];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item as T);
    onChange(next);
  };
  return (
    <Group label={label} errors={errors}>
      <ol data-slot="settings-list" className="flex flex-col gap-2">
        {items.map((item, i) => (
          // The position is the identity of an item: items have no id of their own.
          <li
            key={i}
            data-slot="settings-list-item"
            className={cn('flex items-start gap-2', wrap && 'flex-wrap')}
          >
            <div className="min-w-0 flex-1" style={wrap ? { flexBasis: '16rem' } : undefined}>
              {renderItem(item, i, (v) => onChange(items.map((x, j) => (j === i ? v : x))))}
            </div>
            <div className="flex shrink-0 gap-1">
              <SmallButton
                label={t('forms.moveUp', { n: i + 1 })}
                disabled={i === 0}
                onClick={() => move(i, i - 1)}
              >
                {t('forms.up')}
              </SmallButton>
              <SmallButton
                label={t('forms.moveDown', { n: i + 1 })}
                disabled={i === items.length - 1}
                onClick={() => move(i, i + 1)}
              >
                {t('forms.down')}
              </SmallButton>
              <SmallButton
                label={t('forms.remove', { n: i + 1 })}
                disabled={items.length <= min}
                onClick={() => onChange(items.filter((_, j) => j !== i))}
              >
                {t('forms.removeShort')}
              </SmallButton>
            </div>
          </li>
        ))}
      </ol>
      <div>
        <SmallButton
          label={t('forms.add')}
          disabled={items.length >= max}
          onClick={() => {
            const item = makeItem();
            if (item !== undefined) onChange([...items, item]);
          }}
        >
          {t('forms.add')}
        </SmallButton>
      </div>
    </Group>
  );
}
