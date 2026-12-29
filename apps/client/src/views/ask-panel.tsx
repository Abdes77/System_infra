// The panel of the "Ask" button: the registry's chat block in a drawer at the end side, over the
// page the user is on. The shell draws it from the first press on, so nothing of the chat is
// loaded before. The conversation is the state of the chat block, which therefore stays mounted
// while the panel is closed: it is drawn into an element of its own that the open drawer takes in.
import { BlockBoundary, type BlockRegistry, loadBlock } from '@erp/blocks';
import type { BlockNode } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@erp/ui';
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

const CHAT: BlockNode = { id: 'ask', type: 'chat', v: 1, settings: {} };

/** Brings the newest message to the top of the panel, as far as it goes: it is read from its start. */
function showNewest(home: HTMLElement): void {
  const newest = [...home.querySelectorAll('[data-role]')].at(-1);
  // A test's document cannot scroll.
  newest?.scrollIntoView?.({ block: 'start' });
}

export interface AskPanelProps {
  registry: BlockRegistry;
  open: boolean;
  onClose: () => void;
}

export function AskPanel({ registry, open, onClose }: AskPanelProps) {
  const { t } = useTranslation('shell');
  const [home] = useState(() => {
    const element = document.createElement('div');
    // The input stays in sight under a long conversation.
    element.className =
      'px-4 pb-4 [&_form]:sticky [&_form]:bottom-0 [&_form]:bg-card [&_form]:py-2';
    return element;
  });
  const [chat, setChat] = useState<BlockNode | null>(null);
  // The block is drawn once its code is there (a block drawn while it loads begins anew when it is
  // drawn again, which would lose the conversation). A failed load shows the block's own message;
  // the next opening tries again. A block that is there stays as it is, whatever it shows: a
  // conversation that takes no more questions has no input.
  useEffect(() => {
    const definition = registry.get(CHAT.type);
    if (!open || !definition || home.querySelector(`[data-block-id="${CHAT.id}"]`)) return;
    let current = true;
    void loadBlock(definition).then(() => {
      if (current) setChat({ ...CHAT });
    });
    return () => {
      current = false;
    };
  }, [open, registry, home]);
  /**
   * Puts the focus into the chat's input, or on the button that leads on (a new conversation,
   * another try) where the conversation takes no question; false while there is neither.
   */
  const focusChat = () => {
    const target = home.isConnected
      ? home.querySelector<HTMLElement>('form input, [data-slot="chat-way-on"] button')
      : null;
    target?.focus();
    return target !== null;
  };
  // Only when the chat has just been drawn.
  useEffect(() => void (chat && focusChat()), [chat]);
  // Under a long conversation a new message would arrive out of sight, below the input.
  useEffect(() => {
    let count = 0;
    const watch = new MutationObserver(() => {
      const now = home.querySelectorAll('[data-role]').length;
      if (now > count) showNewest(home);
      count = now;
    });
    watch.observe(home, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, [home]);
  // One function for as long as the panel lives: a new one at each drawing would take the chat out
  // and put it in again, and the input would lose the focus while somebody types.
  const holdChat = useCallback(
    (element: HTMLElement | null) => {
      if (!element) return;
      element.append(home);
      showNewest(home);
    },
    [home],
  );
  return (
    <>
      {chat ? createPortal(<BlockBoundary registry={registry} node={chat} />, home) : null}
      <Sheet
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
      >
        <SheetContent
          side="end"
          closeLabel={t('common:close')}
          aria-describedby={undefined}
          data-ask-panel=""
          className="w-full gap-0 sm:max-w-md"
          onOpenAutoFocus={(event) => {
            if (focusChat()) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            document.querySelector<HTMLElement>('[data-slot="ask-button"]')?.focus();
          }}
          // In React the chat stands beside the drawer, not in it: a press in it is no press outside.
          onPointerDownOutside={(event) => {
            if (home.contains(event.target as Node)) event.preventDefault();
          }}
        >
          <SheetHeader>
            <SheetTitle>{t('ask')}</SheetTitle>
          </SheetHeader>
          {chat ? null : (
            <p role="status" className="px-4 text-sm text-muted-foreground">
              {t('common:loading')}
            </p>
          )}
          {/* Only the chat scrolls: the title and the close button stay in sight. */}
          <div ref={holdChat} data-slot="ask-chat" className="min-h-0 flex-1 overflow-y-auto" />
        </SheetContent>
      </Sheet>
    </>
  );
}
