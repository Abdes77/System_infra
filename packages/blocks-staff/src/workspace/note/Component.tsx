// The team note in the page: its tone as a word, then its text as the text block draws Markdown
// (elements, never HTML). A note without text says so, so it can still be seen and picked in the
// builder.
import type { BlockProps } from '@erp/blocks';
import { MarkdownView } from '@erp/blocks/markdown';
import { useTranslation } from '@erp/i18n';
import { Badge } from '@erp/ui';
import { STAFF_WORKSPACE_MARKER } from '../marker.ts';
import type { NoteSettings } from './settings.ts';

const LOOK = {
  info: { badge: 'secondary', box: 'border-border' },
  warning: { badge: 'outline', box: 'border-2 border-foreground' },
} as const satisfies Record<NoteSettings['tone'], unknown>;

export default function TeamNoteBlock({ id, settings }: BlockProps<NoteSettings>) {
  const { t } = useTranslation('staffws');
  const look = LOOK[settings.tone];
  return (
    <div
      role="note"
      data-slot="staffws-note"
      data-block-id={id}
      data-tone={settings.tone}
      data-origin={STAFF_WORKSPACE_MARKER}
      className={`flex min-w-0 flex-col gap-2 break-words rounded-lg border p-4 ${look.box}`}
    >
      <Badge variant={look.badge}>{t(`note.tone.${settings.tone}`)}</Badge>
      {settings.markdown.trim() === '' ? (
        <p className="text-sm text-muted-foreground">{t('note.empty')}</p>
      ) : (
        <MarkdownView source={settings.markdown} />
      )}
    </div>
  );
}
