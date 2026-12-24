// The files of one message: a picture as a picture, every other file by name and size with
// "Download". Only here and for a message that has files is anything asked for. Nothing that
// arrives later is read out by the log: the message was, and a reader goes to its files.
import { useTranslation } from '@erp/i18n';
import { Button, Skeleton } from '@erp/ui';
import { useEffect, useId, useRef, useState } from 'react';
import { FileIcon } from '../../icons.ts';
import { type InboxAccess, type InboxFile, type InboxRefusal, useInbox } from '../../inbox.ts';
import { AttachmentImage } from './AttachmentImage.tsx';
import { fileRefusalKey, fileSize, followIn, heldKey, isFinal, isPicture } from './files-model.ts';
import { focusLog, useFocusLost } from './reply-context.ts';

/** The inbox of a tenant that has `files.attachments`. */
export type FilesAccess = InboxAccess & Required<Pick<InboxAccess, 'useFiles' | 'fileLink'>>;

interface AttachmentsProps {
  messageId: string;
  /** The ids in the message's field, as the member sees it; never empty. */
  ids: readonly string[];
}

const CARD = 'rounded-[8px] border border-border bg-card px-2 py-1.5 text-card-foreground';

/** "Open" or "Download": the tab is opened in the press, the link is asked for and followed. */
function LinkButton({
  inbox,
  messageId,
  file,
  isOpen,
  describedBy,
  onRefused,
}: {
  inbox: FilesAccess;
  messageId: string;
  file: InboxFile;
  isOpen: boolean;
  describedBy: string;
  onRefused(key: string | null): void;
}) {
  const { t } = useTranslation('inbox');
  const [isBusy, setBusy] = useState(false);
  // A second press before the first one is drawn.
  const busy = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  useFocusLost(button, focusLog);

  const press = async () => {
    if (busy.current) return;
    onRefused(null);
    // Now, while the browser still counts it as the member's doing.
    const tab = window.open('', '_blank');
    if (!tab) {
      onRefused('files.linkFailed');
      return;
    }
    tab.opener = null;
    busy.current = true;
    setBusy(true);
    try {
      const { url } = await inbox.fileLink(messageId, file.id, isOpen);
      followIn(tab, url);
    } catch (error) {
      tab.close();
      onRefused(fileRefusalKey(error as InboxRefusal));
    }
    busy.current = false;
    setBusy(false);
  };
  return (
    <Button
      ref={button}
      type="button"
      variant="outline"
      size="sm"
      aria-describedby={describedBy}
      aria-disabled={isBusy}
      className="shrink-0 aria-disabled:opacity-50 max-md:h-11"
      onClick={() => void press()}
    >
      {t(isOpen ? 'files.open' : 'files.download')}
    </Button>
  );
}

interface FileRowProps {
  inbox: FilesAccess;
  messageId: string;
  file: InboxFile;
  /** "Open" in place of "Download": for a picture that did not load. */
  isOpen?: boolean;
  /** The key of what was said when the file was asked for before. */
  refusal?: string | null;
}

function FileRow({ inbox, messageId, file, isOpen = false, refusal }: FileRowProps) {
  const { t, i18n } = useTranslation('inbox');
  const name = useId();
  /** What the last press was told; undefined: nothing was pressed yet. */
  const [pressed, setPressed] = useState<string | null>();
  const refused = pressed === undefined ? (refusal ?? null) : pressed;
  const held = heldKey(file.status);
  const hasButton = held === null && !(refused !== null && isFinal(refused));
  return (
    <div data-slot="inbox-file" className={CARD}>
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
        {hasButton ? (
          <LinkButton
            inbox={inbox}
            messageId={messageId}
            file={file}
            isOpen={isOpen}
            describedBy={name}
            onRefused={setPressed}
          />
        ) : null}
      </div>
      {held !== null ? <p className="text-xs text-muted-foreground">{t(held)}</p> : null}
      {held === null && refused !== null ? (
        // Why a picture was not shown is no news; what a press was told is.
        <p role={pressed === undefined ? undefined : 'alert'} className="text-xs text-destructive">
          {t(refused)}
        </p>
      ) : null}
    </div>
  );
}

/** The list was refused: the sentence, and another try where one can help. */
function NoFiles({ error, onRetry }: { error: InboxRefusal | null; onRetry(): void }) {
  const { t } = useTranslation('inbox');
  const button = useRef<HTMLButtonElement>(null);
  useFocusLost(button, focusLog);
  const key = error ? fileRefusalKey(error) : 'files.gone';
  // "Could not be opened" is said of one file; of the list it is that it could not be loaded.
  const isUnloaded = key === 'files.linkFailed';
  return (
    <div className={`${CARD} flex flex-col items-start gap-1 text-xs`}>
      <p>{t(isUnloaded ? 'loadFailed' : key)}</p>
      {isFinal(key) ? null : (
        <Button
          ref={button}
          type="button"
          variant="outline"
          size="sm"
          className="max-md:h-11"
          onClick={onRetry}
        >
          {t('tryAgain')}
        </Button>
      )}
    </div>
  );
}

/**
 * The files of the message as it is now. The list is read once and kept, also after leaving: one
 * read before the message changed still has a file that was taken out, which is left out here, and
 * lacks one that was added, for which it is read again, once for each value of the field.
 */
function useFilesNow(inbox: FilesAccess, messageId: string, ids: readonly string[]) {
  const { files, status, error, refetch } = inbox.useFiles(messageId);
  const wanted = ids.join();
  /** The value the list was read for; null: it was there before. */
  const readFor = useRef(status === 'pending' ? wanted : null);
  const lacksOne = ids.some((id) => !files.some((file) => file.id === id));
  useEffect(() => {
    if (status !== 'success' || readFor.current === wanted) return;
    readFor.current = wanted;
    if (lacksOne) refetch();
  }, [status, wanted, lacksOne, refetch]);
  const now = files.filter((file) => ids.includes(file.id));
  return { files: now, status, error, refetch, lacksOne };
}

function FileList({ inbox, messageId, ids }: { inbox: FilesAccess } & AttachmentsProps) {
  const { t } = useTranslation('inbox');
  const { files, status, error, refetch, lacksOne } = useFilesNow(inbox, messageId, ids);
  if (status === 'pending') {
    return (
      <>
        <span className="sr-only">{t('files.file')}</span>
        <Skeleton className="h-12 w-60 max-w-full rounded-[8px]" />
      </>
    );
  }
  if (status === 'error') return <NoFiles error={error} onRetry={refetch} />;
  // One was added and could not be read.
  const rest = lacksOne && error ? <NoFiles error={error} onRetry={refetch} /> : null;
  // The message names files that are not there any more.
  if (files.length === 0) return rest ?? <p className="italic">{t('files.gone')}</p>;
  return (
    <>
      <ul className="flex min-w-0 flex-col gap-1.5">
        {files.map((file) => (
          <li key={file.id} className="min-w-0">
            {heldKey(file.status) === null && isPicture(file.contentType) ? (
              <AttachmentImage
                inbox={inbox}
                messageId={messageId}
                file={file}
                fallback={(refusal) => <FileRow {...{ inbox, messageId, file, refusal }} isOpen />}
              />
            ) : (
              <FileRow inbox={inbox} messageId={messageId} file={file} />
            )}
          </li>
        ))}
      </ul>
      {rest}
    </>
  );
}

export function Attachments({ messageId, ids }: AttachmentsProps) {
  const { t } = useTranslation('inbox');
  const inbox = useInbox();
  // Without `files.attachments` nothing is asked for, but the member learns that there is a file.
  if (!inbox?.files || !inbox.useFiles || !inbox.fileLink) {
    return <p className="italic">{t('files.file')}</p>;
  }
  return (
    <div data-slot="inbox-attachments" aria-live="off" className="flex min-w-0 flex-col gap-1.5">
      <FileList inbox={inbox as FilesAccess} messageId={messageId} ids={ids} />
    </div>
  );
}
