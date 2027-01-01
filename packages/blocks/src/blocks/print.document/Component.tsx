// The document of the record `page.id`, or of one chosen in a search when the page has none. On the
// builder's canvas, which has no print runtime, the three slots stand under their names instead.
import { useTranslation } from '@erp/i18n';
import { useState } from 'react';
import type { BlockProps } from '../../contract.ts';
import { DocumentPreview } from '../../document/DocumentPreview.tsx';
import { RecordSearch } from '../../document/RecordSearch.tsx';
import { usePageScope, usePrint } from '../../hooks.ts';
import { resolveRecordId } from '../form/model.ts';
import type { DocumentSettings } from './settings.ts';

const SLOTS = ['header', 'body', 'footer'] as const;

export default function PrintDocumentBlock(props: BlockProps<DocumentSettings>) {
  return usePrint() ? <DocumentOfRecord {...props} /> : <Structure {...props} />;
}

function DocumentOfRecord({ id, settings }: BlockProps<DocumentSettings>) {
  const { t } = useTranslation('print');
  const { pageId, scope, recordTypes } = usePageScope();
  const [chosen, setChosen] = useState<string | null>(null);
  const given = resolveRecordId({ var: 'page.id' }, scope);
  return (
    <div data-slot="print-document-block" data-block-id={id} className="flex flex-col gap-4">
      {given === null ? (
        <RecordSearch
          typeId={settings.typeId}
          recordTypes={recordTypes}
          value={chosen}
          onChange={setChosen}
          label={t('preview.record')}
        />
      ) : null}
      <DocumentPreview
        pageId={pageId}
        typeId={settings.typeId}
        recordId={given ?? chosen}
        actions
      />
    </div>
  );
}

function Structure({ id, slots }: BlockProps<DocumentSettings>) {
  const { t } = useTranslation('print');
  return (
    <div data-slot="print-document-slots" data-block-id={id} className="flex flex-col gap-3">
      {SLOTS.map((name) => (
        <section key={name} aria-label={t(`preview.${name}`)} className="flex flex-col gap-1">
          <p className="text-xs text-muted-foreground">{t(`preview.${name}`)}</p>
          {slots?.[name]}
        </section>
      ))}
    </div>
  );
}
