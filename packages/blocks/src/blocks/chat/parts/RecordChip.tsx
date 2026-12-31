// A record named in an answer: its label and type. Where a page shows the type it is a link that
// opens the record beside the conversation. Nothing names a record or a type the person may not
// read: the type comes from the person's record types, the label from the server.
import type { ResolvedRecordType } from '@erp/config';
import { text as pickText, useTranslation } from '@erp/i18n';
import { inAppHref, Skeleton } from '@erp/ui';
import { useLabels, useRecordOpener, useRecordTypes } from '../../../hooks.ts';

export interface RecordChipProps {
  typeId: string;
  id: string;
  /** How the record's label is written, where it needs more care than as it is. */
  show?: (label: string) => string;
}

const CHIP = 'inline-flex max-w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm';

export function RecordChip({ typeId, id, show }: RecordChipProps) {
  const type = useRecordTypes().find((t) => t.id === typeId);
  return type ? <KnownChip type={type} id={id} show={show} /> : <Missing />;
}

function Missing() {
  const { t } = useTranslation('records');
  return (
    <span data-slot="record-chip" className={`${CHIP} text-muted-foreground`}>
      {t('chat.parts.notAvailable')}
    </span>
  );
}

function KnownChip({
  type,
  id,
  show,
}: {
  type: ResolvedRecordType;
  id: string;
  show: RecordChipProps['show'];
}) {
  const { i18n } = useTranslation('records');
  const opener = useRecordOpener();
  const { status, labels } = useLabels(type.id, [id]);
  const label = labels[id];
  if (!label) {
    return status === 'pending' ? <Skeleton className="h-8 w-40" /> : <Missing />;
  }
  const typeName = pickText(type.name, i18n.language);
  const content = (
    <>
      <RecordIcon />
      <span dir="auto" className="min-w-0 font-medium wrap-anywhere">
        {show ? show(label) : label}
      </span>
      {/* The space parts the two words in the chip's name, which is what it shows. */}{' '}
      <span className="text-muted-foreground text-xs">{typeName}</span>
    </>
  );
  const href = opener?.hrefOf(type.id, id) ?? null;
  if (!opener || href === null) {
    return (
      <span data-slot="record-chip" className={CHIP}>
        {content}
      </span>
    );
  }
  return (
    <a
      data-slot="record-chip"
      href={href}
      className={`${CHIP} hover:bg-muted/50`}
      onClick={(event) => {
        // A plain click opens the record here; a ctrl-, shift- or middle click is the browser's.
        if (inAppHref(event) === null) return;
        event.preventDefault();
        opener.open(type.id, id);
      }}
    >
      {content}
    </a>
  );
}

function RecordIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="text-muted-foreground size-4 shrink-0"
    >
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
      <path d="M14 3v6h6M8 13h8M8 17h5" />
    </svg>
  );
}
