// How a block is named on screen: its catalog name and a short text from its settings.

import type { BlockNode } from '@erp/config';
import { type LocalizedText, text } from '@erp/i18n';

/** The first of `text`, `label`, `title` in the settings that is a language map, shortened. */
export function summaryOf(node: BlockNode, lang: string): string {
  for (const key of ['text', 'label', 'title']) {
    const value = node.settings[key];
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      const shown = text(value as LocalizedText, lang)
        .replace(/\s+/g, ' ')
        .trim();
      if (shown !== '') return shown.length > 40 ? `${shown.slice(0, 40)}…` : shown;
    }
  }
  return '';
}
