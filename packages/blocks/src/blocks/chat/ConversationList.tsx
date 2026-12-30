// The list of one's kept conversations: at the start side of a wide block, behind a button in a
// narrow one (the block's own width decides, by its container). It starts a new conversation, opens
// an old one and deletes one after a question; which of them there are is the server's word.
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Skeleton,
} from '@erp/ui';
import { useEffect, useId, useRef, useState } from 'react';
import { formatDateTime } from '../../fields/format.ts';
import type { ConversationItem } from '../../hooks.ts';
import { focusIsLost } from './focus.ts';
import type { ConversationView } from './useConversation.ts';
import { useConversations } from './useConversations.ts';

export interface ConversationListProps {
  view: ConversationView;
  /** Empties the view and puts the focus into the question. */
  onNew(): void;
  /** Whether a Confirm or Dismiss of the conversation is on its way: it is not deleted before. */
  waitsIn(conversationId: string): boolean;
}

export function ConversationList({ view, onNew, waitsIn }: ConversationListProps) {
  const { t, i18n } = useTranslation('records');
  const list = useConversations(view);
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState<ConversationItem | null>(null);
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState(false);
  const [landed, setLanded] = useState<{ id: string | undefined } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const metaId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const newButton = useRef<HTMLButtonElement>(null);
  const entries = useRef(new Map<string, HTMLButtonElement>());
  const opener = useRef<HTMLButtonElement | null>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const deleted = useRef(false);
  const openNow = useRef(view.id);
  openNow.current = view.id;

  // The last "Load more" takes its button with it: the focus goes to the first entry it brought,
  // or to "New conversation" when it brought none.
  useEffect(() => {
    if (landed === null || !focusIsLost(root.current)) return;
    const entry = landed.id === undefined ? undefined : entries.current.get(landed.id);
    (entry ?? newButton.current)?.focus();
  }, [landed]);

  // Both buttons were disabled while it ran, and the one in focus lost it.
  useEffect(() => {
    if (failed) deleteButton.current?.focus();
  }, [failed]);

  // Another place (the panel of "Ask", `/chat`, another tab) may have added to what the server
  // keeps: a list that is opened reads its first page again, and so does one left open once
  // somebody comes back to the chat.
  const { readAgain } = list;
  useEffect(() => {
    if (!open) return;
    readAgain();
    const chat = root.current?.closest('[data-slot="chat-block"]');
    const comes = (event: Event) => {
      const from = (event as FocusEvent).relatedTarget;
      if (!(from instanceof Node && chat?.contains(from))) readAgain();
    };
    chat?.addEventListener('focusin', comes);
    return () => chat?.removeEventListener('focusin', comes);
  }, [open, readAgain]);

  // Escape closes the open list and nothing around it. A drawer or window that holds the chat
  // listens on the document while the event goes down, so it is stopped one step earlier, on the
  // window; in one, Escape from anywhere in it is the list's first.
  useEffect(() => {
    if (!open) return;
    const stop = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return;
      const around = root.current?.closest('[role="dialog"]') ?? root.current;
      if (!(event.target instanceof Node && around?.contains(event.target))) return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      toggle.current?.focus();
    };
    window.addEventListener('keydown', stop, true);
    return () => window.removeEventListener('keydown', stop, true);
  }, [open]);

  /** Closes the panel of a narrow block; true when it was open. */
  const closePanel = () => {
    setOpen(false);
    return open;
  };
  const startNew = () => {
    closePanel();
    onNew();
  };
  const choose = (item: ConversationItem) => {
    // The one on screen is only read again, so that a question on its way stays.
    if (item.id === view.id && view.status !== 'error') view.reread().catch(() => {});
    else view.open(item.id);
    if (closePanel()) toggle.current?.focus();
  };
  const loadMore = async () => {
    const added = await list.loadMore();
    setLanded({ id: added[0]?.id });
  };
  const retry = () => {
    list.retry();
    newButton.current?.focus();
  };

  // The server finishes what was pressed, also when the conversation goes meanwhile; the person would
  // take the change for cancelled, and no card would be left to say otherwise.
  const waits = asked !== null && waitsIn(asked.id);

  const ask = (item: ConversationItem, button: HTMLButtonElement) => {
    opener.current = button;
    deleted.current = false;
    setFailed(false);
    setAsked(item);
    setAsking(true);
  };
  const remove = async () => {
    if (!asked || deleting || waits) return;
    setDeleting(true);
    setFailed(false);
    const result = await list.remove(asked.id);
    setDeleting(false);
    if (result === 'failed') return setFailed(true);
    if (result === 'done') {
      deleted.current = true;
      if (openNow.current === asked.id) view.startNew();
    }
    setAsking(false);
  };

  return (
    <div ref={root} data-slot="conversation-list" className="min-w-0 @3xl:w-64 @3xl:shrink-0">
      <div className="flex flex-col gap-2">
        <Button
          ref={toggle}
          variant="outline"
          className="self-start @3xl:hidden"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen(!open)}
        >
          {t('chat.list.title')}
        </Button>
        <nav
          id={panelId}
          aria-label={t('chat.list.title')}
          className={`${open ? 'flex' : 'hidden'} min-w-0 flex-col gap-2 @3xl:flex`}
        >
          <Button ref={newButton} variant="outline" onClick={startNew}>
            {t('chat.history.new')}
          </Button>
          {list.status === 'loading' ? (
            <div className="flex flex-col gap-2" aria-busy="true">
              <span className="sr-only">{t('chat.list.loading')}</span>
              <Skeleton className="h-11" />
              <Skeleton className="h-11" />
              <Skeleton className="h-11" />
            </div>
          ) : null}
          {list.status === 'error' ? (
            <div className="flex flex-col items-start gap-2">
              <p role="alert" className="text-destructive text-sm">
                {t('chat.list.failed')}
              </p>
              <Button variant="outline" size="sm" onClick={retry}>
                {t('chat.history.retry')}
              </Button>
            </div>
          ) : null}
          {list.status === 'ready' ? (
            <div className="flex max-h-80 flex-col gap-2 overflow-y-auto p-1 @3xl:max-h-128">
              {list.items.length === 0 && list.nextCursor === null ? (
                <p className="text-muted-foreground text-sm">{t('chat.list.none')}</p>
              ) : null}
              {list.items.length > 0 ? (
                <ul className="flex flex-col gap-1">
                  {list.items.map((item, index) => (
                    <li key={item.id} className="flex min-w-0 items-center gap-1">
                      {/* The button holds the title only, so that is its name; it covers the entry. */}
                      <div
                        className={`hover:bg-accent relative flex min-w-0 flex-1 flex-col gap-0.5 rounded-md px-2.5 py-1.5 ${item.id === view.id ? 'bg-secondary' : ''}`}
                      >
                        <Button
                          ref={(el) => {
                            if (el) entries.current.set(item.id, el);
                            else entries.current.delete(item.id);
                          }}
                          variant="ghost"
                          className="focus-visible:after:ring-ring/50 h-auto w-full min-w-0 justify-start p-0 after:absolute after:inset-0 after:rounded-md hover:bg-transparent focus-visible:ring-0 focus-visible:after:ring-[3px]"
                          aria-describedby={`${metaId}-${index}`}
                          aria-current={item.id === view.id ? 'true' : undefined}
                          title={item.title}
                          onClick={() => choose(item)}
                        >
                          <bdi className="min-w-0 truncate">{item.title}</bdi>
                        </Button>
                        <span
                          id={`${metaId}-${index}`}
                          className="text-muted-foreground flex flex-wrap gap-x-2 text-xs"
                        >
                          <span>{formatDateTime(item.updatedAt, i18n.language)}</span>
                          {item.closed ? <span>{t('chat.list.closed')}</span> : null}
                        </span>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t('chat.list.delete', { title: item.title })}
                        onClick={(e) => ask(item, e.currentTarget)}
                      >
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M18 6 6 18M6 6l12 12" />
                        </svg>
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {list.moreFailed ? (
                <p role="alert" className="text-destructive text-sm">
                  {t('chat.list.moreFailed')}
                </p>
              ) : null}
              {list.nextCursor === null ? null : (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-disabled={list.loadingMore}
                  onClick={loadMore}
                >
                  {t('chat.list.more')}
                </Button>
              )}
            </div>
          ) : null}
        </nav>
      </div>
      <Dialog
        open={asking}
        onOpenChange={(next) => {
          if (!next && !deleting) setAsking(false);
        }}
      >
        <DialogContent
          showCloseButton={false}
          data-slot="conversation-delete-dialog"
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            (deleted.current ? newButton.current : opener.current)?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('chat.list.deleteTitle')}</DialogTitle>
            <DialogDescription asChild>
              <div className="flex min-w-0 flex-col gap-2">
                <p className="text-foreground font-medium wrap-anywhere">
                  <bdi>{asked?.title}</bdi>
                </p>
                <p>{t('chat.list.deleteText')}</p>
              </div>
            </DialogDescription>
          </DialogHeader>
          <p role="status" className="text-sm empty:hidden">
            {waits ? t('chat.proposal.state.sent') : null}
          </p>
          {failed ? (
            <p role="alert" className="text-destructive text-sm">
              {t('chat.list.deleteFailed')}
            </p>
          ) : null}
          <DialogFooter>
            <Button variant="outline" disabled={deleting} onClick={() => setAsking(false)}>
              {t('chat.list.cancel')}
            </Button>
            <Button
              ref={deleteButton}
              variant="destructive"
              disabled={deleting || waits}
              onClick={remove}
            >
              {t('chat.list.remove')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
