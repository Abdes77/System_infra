// The files of one `attachment` field of a record (TUI23, QU23.17): each by name and size, with
// "Download" for a checked one and a sentence for one that cannot be had. The look is that of the
// files of a message (`inboxConversation/Attachments.tsx`). An empty field is `FieldValue`'s and
// never comes here. The addresses are asked for at the press and kept nowhere.
import { useTranslation } from '@erp/i18n';
import { Button, Skeleton } from '@erp/ui';
import { Component, type ReactNode, Suspense, useId, useRef, useState } from 'react';
import { BlockChunkError } from '../Boundary.tsx';
import { fileSize, heldKey, isFinal, LINK_REFUSALS } from '../files-model.ts';
import { useFocusLost } from '../focus-lost.ts';
import {
  type BlockDataError,
  type RecordFile,
  type RecordFilesAccess,
  useRecordFiles,
} from '../hooks.ts';
import { FileIcon } from '../icons.ts';
import { filesKey, filesText } from './format.ts';

export interface FilesProps {
  typeId: string;
  recordId: string;
  fieldId: string;
  /** The ids in the field, as the person sees it; never empty. */
  ids: readonly string[];
}
type ListProps = FilesProps & { access: RecordFilesAccess };

const CARD = 'rounded-[8px] border border-border bg-card px-2 py-1.5 text-card-foreground';
const ROOT = 'record-files';

const REFUSALS: Readonly<Record<string, string>> = {
  ...LINK_REFUSALS,
  // Said of a harmful file, a failed one and one whose bytes are deleted alike.
  file_blocked: 'files.refused',
  file_not_checkable: 'files.uncheckable',
};
const refusalKey = (error: BlockDataError): string =>
  REFUSALS[error.reason ?? error.code] ?? 'files.linkFailed';

const stateKey = (file: RecordFile): string | null =>
  file.status === 'failed' && file.uncheckable ? 'files.uncheckable' : heldKey(file.status);

/** The button goes: the keyboard stays at the files of the field. */
const focusFiles = (button: HTMLElement): void =>
  button.closest<HTMLElement>(`[data-slot="${ROOT}"]`)?.focus({ preventScroll: true });

function FileButton({
  text,
  describedBy,
  isBusy,
  onPress,
}: {
  text: string;
  describedBy?: string;
  isBusy?: boolean;
  onPress(): void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  useFocusLost(button, focusFiles);
  return (
    <Button
      ref={button}
      type="button"
      variant="outline"
      size="sm"
      aria-describedby={describedBy}
      aria-disabled={isBusy}
      className="shrink-0 aria-disabled:opacity-50 max-md:h-11"
      onClick={onPress}
    >
      {text}
    </Button>
  );
}

function FileRow({ file, onOpen }: { file: RecordFile; onOpen(): Promise<void> }) {
  const { t, i18n } = useTranslation('records');
  const name = useId();
  const [isBusy, setBusy] = useState(false);
  // A second press before the first one is drawn.
  const busy = useRef(false);
  /** The key of what the last press was told. */
  const [refused, setRefused] = useState<string | null>(null);
  const held = stateKey(file);

  const press = async () => {
    if (busy.current) return;
    busy.current = true;
    setBusy(true);
    setRefused(null);
    try {
      await onOpen();
    } catch (error) {
      setRefused(refusalKey(error as BlockDataError));
    }
    busy.current = false;
    setBusy(false);
  };
  return (
    <div data-slot="record-file" className={CARD}>
      <div className="flex min-w-0 items-center gap-2">
        <FileIcon aria-hidden="true" focusable="false" className="size-4 shrink-0" />
        <div className="min-w-0 flex-1">
          {/* Only as wide as the name, so that one of an RTL script stays beside the icon. */}
          <span
            id={name}
            dir="auto"
            title={file.name}
            className="block w-fit max-w-full truncate text-sm"
          >
            {file.name}
          </span>
          <span className="block text-xs text-muted-foreground">
            {fileSize(file.size, i18n.language)}
          </span>
        </div>
        {held === null && !(refused !== null && isFinal(refused)) ? (
          <FileButton
            text={t('files.download')}
            describedBy={name}
            isBusy={isBusy}
            onPress={() => void press()}
          />
        ) : null}
      </div>
      {held !== null ? <p className="text-xs text-muted-foreground">{t(held)}</p> : null}
      {held === null && refused !== null ? (
        <p role="alert" className="text-xs text-destructive">
          {t(refused)}
        </p>
      ) : null}
    </div>
  );
}

/** One sentence in place of the files, and another try where one can help. */
function NoFiles({ text, onRetry }: { text: string; onRetry?: () => void }) {
  const { t } = useTranslation('records');
  return (
    <div className={`${CARD} flex flex-col items-start gap-1 text-xs`}>
      <p role={onRetry ? 'alert' : undefined}>{t(text)}</p>
      {onRetry ? <FileButton text={t('files.tryAgain')} onPress={onRetry} /> : null}
    </div>
  );
}

function Loading() {
  const { t } = useTranslation('records');
  return (
    <>
      <span className="sr-only">{t('files.loading')}</span>
      <Skeleton className="h-12 w-60 max-w-full rounded-[8px]" />
    </>
  );
}

function FileList({ access, typeId, recordId, fieldId, ids }: ListProps) {
  const { files, status, error, refetch } = access.useFiles(typeId, recordId, fieldId, ids);
  if (status === 'pending') return <Loading />;
  if (status === 'error') {
    return error?.code === 'NOT_FOUND' ? (
      <NoFiles text="files.unavailable" />
    ) : (
      <NoFiles text="files.loadFailed" onRetry={refetch} />
    );
  }
  return (
    <ul className="flex min-w-0 flex-col gap-1.5">
      {[...new Set(ids)].map((id) => {
        const file = files.find((f) => f.id === id);
        return (
          <li key={id} className="min-w-0">
            {file ? (
              <FileRow file={file} onOpen={() => access.open(typeId, recordId, fieldId, id)} />
            ) : (
              <NoFiles text="files.gone" />
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The code behind the files could not be loaded: said here, so that the record stays readable. */
class CodeBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  override state = { error: null as unknown };
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  override render() {
    const { error } = this.state;
    if (error === null) return this.props.children;
    if (!(error instanceof BlockChunkError)) throw error;
    return <NoFiles text="files.loadFailed" onRetry={() => this.setState({ error: null })} />;
  }
}

export function Files(props: FilesProps) {
  const { t, i18n } = useTranslation('records');
  const access = useRecordFiles();
  if (!access) {
    const count = props.ids.length;
    return (
      <span data-slot="field-value" data-type="attachment">
        {filesText(t(filesKey(count)), count, i18n.language)}
      </span>
    );
  }
  return (
    <div data-slot={ROOT} tabIndex={-1} className="w-full min-w-0 max-w-md font-normal">
      <CodeBoundary>
        <Suspense fallback={<Loading />}>
          <FileList {...props} access={access} />
        </Suspense>
      </CodeBoundary>
    </div>
  );
}
