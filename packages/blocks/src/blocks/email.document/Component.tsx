// The e-mail of the record `page.id`, or of one chosen in a search when the page has none; a
// template without a record type shows its e-mail at once. On the builder's canvas, which has no
// e-mail runtime, the body slot stands under its name instead.
import { useTranslation } from '@erp/i18n';
import { useState } from 'react';
import type { BlockProps } from '../../contract.ts';
import { EmailPreview } from '../../document/EmailPreview.tsx';
import { RecordSearch } from '../../document/RecordSearch.tsx';
import { useEmailTemplates, usePageScope } from '../../hooks.ts';
import { resolveRecordId } from '../form/model.ts';
import type { EmailSettings } from './settings.ts';

export default function EmailDocumentBlock(props: BlockProps<EmailSettings>) {
  return useEmailTemplates() ? <EmailOfRecord {...props} /> : <Structure {...props} />;
}

function EmailOfRecord({ id, settings }: BlockProps<EmailSettings>) {
  const { t } = useTranslation('print');
  const { pageId, scope, recordTypes } = usePageScope();
  const [chosen, setChosen] = useState<string | null>(null);
  const { typeId } = settings;
  const given = typeId === undefined ? null : resolveRecordId({ var: 'page.id' }, scope);
  return (
    <div data-slot="email-document-block" data-block-id={id} className="flex flex-col gap-4">
      {typeId !== undefined && given === null ? (
        <RecordSearch
          typeId={typeId}
          recordTypes={recordTypes}
          value={chosen}
          onChange={setChosen}
          label={t('preview.record')}
        />
      ) : null}
      <EmailPreview
        pageId={pageId}
        recordId={given ?? chosen}
        withoutRecord={typeId === undefined}
      />
    </div>
  );
}

function Structure({ id, slots }: BlockProps<EmailSettings>) {
  const { t } = useTranslation('print');
  return (
    <section
      data-slot="email-document-slots"
      data-block-id={id}
      aria-label={t('preview.body')}
      className="flex flex-col gap-1"
    >
      <p className="text-xs text-muted-foreground">{t('preview.body')}</p>
      {slots?.body}
    </section>
  );
}
