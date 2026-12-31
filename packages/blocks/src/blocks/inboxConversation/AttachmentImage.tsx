// A picture a message carries, in a frame of one size, so that nothing jumps when it arrives. Its
// link lives for a minute, so it is asked for when the frame comes into view. What cannot be drawn
// (also a picture the page's content policy refuses) is shown as a file with "Open".
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import type { InboxFile, InboxRefusal } from '../../inbox.ts';
import type { FilesAccess } from './Attachments.tsx';
import { fileRefusalKey, hasRunOut } from './files-model.ts';

/** True from the first time the element is on screen; at once where no browser can tell. */
function useSeen(element: RefObject<HTMLElement | null>): boolean {
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (seen || !element.current) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setSeen(true);
    });
    observer.observe(element.current);
    return () => observer.disconnect();
  }, [seen, element]);
  return seen;
}

export function AttachmentImage({
  inbox,
  messageId,
  file,
  fallback,
}: {
  inbox: FilesAccess;
  messageId: string;
  file: InboxFile;
  /** The file's row when the picture cannot be shown; `refusal`: the key of why no link came. */
  fallback(refusal: string | null): ReactNode;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const seen = useSeen(frame);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ refusal: string | null } | null>(null);
  /** When the link was asked for; 0: not yet. */
  const askedAt = useRef(0);
  const askedAgain = useRef(false);

  const ask = async () => {
    askedAt.current = Date.now();
    try {
      setUrl((await inbox.fileLink(messageId, file.id, true)).url);
    } catch (error) {
      setFailed({ refusal: fileRefusalKey(error as InboxRefusal) });
    }
  };
  useEffect(() => {
    if (seen && askedAt.current === 0) void ask();
  });

  const onError = () => {
    if (askedAgain.current || !hasRunOut(askedAt.current, Date.now())) {
      setFailed({ refusal: null });
      return;
    }
    askedAgain.current = true;
    setUrl(null);
    void ask();
  };

  if (failed) return fallback(failed.refusal);
  return (
    <div
      ref={frame}
      data-slot="inbox-picture"
      // On a phone as wide as the bubble gets: the width of the screen, held by `max-w-full`.
      className="aspect-[4/3] w-[240px] max-w-full overflow-hidden rounded-[8px] border border-border bg-muted max-md:w-screen"
    >
      {url === null ? (
        <span className="sr-only">{file.name}</span>
      ) : (
        <img
          src={url}
          alt={file.name}
          referrerPolicy="no-referrer"
          className="size-full object-contain"
          onError={onError}
        />
      )}
    </div>
  );
}
