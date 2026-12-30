import type { ChecklistDoc, ChecklistItem, ItemKind, LocalizedText } from '../src/index.ts';

export const en = (text: string): LocalizedText => ({ en: text });

export function item(
  kind: ItemKind,
  more: Partial<ChecklistItem> = {},
  key = `a_${kind}`,
): ChecklistItem {
  return {
    key,
    kind,
    label: en('Label'),
    help: null,
    required: true,
    ...(kind === 'choice'
      ? {
          options: [
            { key: 'red', label: en('Red') },
            { key: 'blue', label: en('Blue') },
          ],
        }
      : {}),
    ...(kind === 'number' ? { number: { min: null, max: null, decimals: 0, measure: null } } : {}),
    ...more,
  };
}

export function doc(...items: ChecklistItem[]): ChecklistDoc {
  return { format: 1, sections: [{ key: 's', label: en('Section'), items }] };
}
