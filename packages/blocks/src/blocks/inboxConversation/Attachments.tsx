// The files of one message: a picture as a picture, every other file by name and size with
// "Download". Only here and for a message that has files is anything asked for. Nothing that
// arrives later is read out by the log: the message was, and a reader goes to its files.
import { useTranslation } from '@erp/i18n';
import { Button, Skeleton } from '@erp/ui';
import { type ReactNode, useId, useRef, useState } from 'react';
import { FileIcon } from '../../icons.ts';
import { type InboxAccess, type InboxFile, type InboxRefusal, useInbox } from '../../inbox.ts';
import { AttachmentImage } from './AttachmentImage.tsx';
import { fileRefusalKey, fileSize, followIn, heldKey, isFinal, isPicture } from './files-model.ts';
import { focusLog, useFocusLost } from './reply-context.ts';

/** The inbox of a tenant that has `files.attachments`. */
export type FilesAccess = InboxAccess & Required<Pick<InboxAccess, 'useFiles' | 'fileLink'>>;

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

function FileList({ inbox, messageId }: { inbox: FilesAccess; messageId: string }) {
  const { t } = useTranslation('inbox');
  const { files, status, error, refetch } = inbox.useFiles(messageId);
  if (status === 'pending') {
    return (
      <>
        <span className="sr-only">{t('files.file')}</span>
        <Skeleton className="h-12 w-60 max-w-full rounded-[8px]" />
      </>
    );
  }
  if (status === 'error') return <NoFiles error={error} onRetry={refetch} />;
  // The message names files that are not there any more.
  if (files.length === 0) return <p className="italic">{t('files.gone')}</p>;
  return (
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
  );
}

interface AttachmentsProps {
  messageId: string;
  /** What stands for the files of a tenant without `files.attachments`. */
  fallback: ReactNode;
}

export function Attachments({ messageId, fallback }: AttachmentsProps) {
  const inbox = useInbox();
  if (!inbox?.files || !inbox.useFiles || !inbox.fileLink) return fallback;
  return (
    <div data-slot="inbox-attachments" aria-live="off" className="flex min-w-0 flex-col gap-1.5">
      <FileList inbox={inbox as FilesAccess} messageId={messageId} />
    </div>
  );
}
