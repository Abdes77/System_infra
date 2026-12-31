// The text block in the page: Markdown of the user's language as elements, never as HTML. On a
// surface that only shows (`ShowOnlyContext`) links, italic and code are their plain words.
import { text as pickText, useTranslation } from '@erp/i18n';
import type { BlockProps } from '../../contract.ts';
import { MarkdownView } from './markdown-view.tsx';
import type { TextSettings } from './settings.ts';

export default function TextBlock({ id, settings, children }: BlockProps<TextSettings>) {
  const { i18n } = useTranslation('records');
  return (
    <section data-slot="text-block" data-block-id={id} className="flex flex-col gap-2">
      <MarkdownView source={pickText(settings.text, i18n.language)} />
      {children}
    </section>
  );
}
