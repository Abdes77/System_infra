// The head of a page that shows one record (TUI01S20): the record's name as the title, the way back
// above it and its status beside it; of any other page its own title. A chunk of its own, loaded with
// the blocks of a page that takes a parameter (`loadRecordHead`): the start of the app needs none of
// it.
import type { ResolvedPage, ResolvedRecordType } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import type { ScopeValue } from '@erp/records/expr';
import { Badge, PageHeader } from '@erp/ui';
import { useHeldRecord } from '../data/RuntimeDataProvider.tsx';
import { useRuntime } from './context.tsx';
import { pageHref } from './location.ts';
import { listPageOf, recordOfPage, statusFieldOf } from './record-head.ts';

export interface RecordHeadProps {
  page: ResolvedPage;
  params: Readonly<Record<string, ScopeValue>>;
  /** The page's own title, in the language of the reader. */
  title: string;
}

export default function RecordHead({ page, params, title }: RecordHeadProps) {
  const { recordTypes } = useRuntime('PageView').config;
  const record = recordOfPage(page, params);
  // A type this person has nothing of: the block says so, and the head stays the page's own.
  const type = record && recordTypes.find((x) => x.id === record.typeId);
  if (!type) return <PageHeader title={title} />;
  return <HeadOf type={type} recordId={record.id} pageTitle={title} />;
}

/**
 * The record is the one the page's block reads, so nothing more is asked. While there is no name to
 * show (it loads, the record is not there, the name is hidden from this person or empty) the page's
 * own title stands there and says no more than that.
 */
function HeadOf({
  type,
  recordId,
  pageTitle,
}: {
  type: ResolvedRecordType;
  recordId: string;
  pageTitle: string;
}) {
  const rt = useRuntime('PageView');
  const { t, i18n } = useTranslation('common');
  const { status, row } = useHeldRecord(type.id, recordId);
  const values = status === 'success' ? row?.values : undefined;
  const label = type.fields.find((f) => f.id === type.labelFieldId);
  const value = label && values?.[label.id];
  const name = typeof value === 'string' ? value.trim() : '';
  const field = statusFieldOf(type);
  const option = field?.options?.find((o) => o.id === values?.[field.id]);
  const back = listPageOf(rt, type.id);
  return (
    <PageHeader
      // The name has its own direction, whatever the language around it.
      title={name ? <bdi>{name}</bdi> : pageTitle}
      // Without a link and a name the trail would only say the title twice.
      trail={
        back !== undefined
          ? [{ label: pageTitle, href: pageHref(back) }]
          : name
            ? [{ label: pageTitle }]
            : undefined
      }
      trailLabel={t('breadcrumb')}
      badge={
        field && option ? (
          <>
            <span className="sr-only">{text(field.name, i18n.language)}</span>
            {/* As `FieldValue` draws a choice in a list; a long label may take two lines here. */}
            <Badge
              data-slot="field-value"
              data-type="choice"
              variant="secondary"
              className="max-w-full shrink whitespace-normal"
            >
              {text(option.label, i18n.language) || option.id}
            </Badge>
          </>
        ) : undefined
      }
    />
  );
}
